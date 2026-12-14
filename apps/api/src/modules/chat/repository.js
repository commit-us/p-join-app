import { runSerializable } from "../../db/serializable.js";
import { ApiError } from "../../errors.js";
import { comparePosition } from "./service.js";
import { lifecycleRepository } from "./lifecycle-repository.js";

const position = (row) => row && ({ ...row, createdAt: row.createdAt.toISOString() });
const beforeWhere = (p) => p ? { OR: [
  { createdAt: { lt: new Date(p.createdAt) } },
  { createdAt: new Date(p.createdAt), id: { lt: p.id } },
] } : {};
const afterWhere = (p) => p ? { OR: [
  { createdAt: { gt: new Date(p.createdAt) } },
  { createdAt: new Date(p.createdAt), id: { gt: p.id } },
] } : {};
const orderBy = [{ createdAt: "desc" }, { id: "desc" }];
const participants = (actor) => ({ OR: [{ applicantId: actor }, { ownerParticipantId: actor }] });

function rawSerializationConflict(error) {
  if (error?.code !== "P2010") return false;
  const meta = error.meta;
  return [meta?.code, meta?.driverAdapterError?.cause?.originalCode,
    error.cause?.originalCode].includes("40001");
}

// No memory fallback and no private event table. appendEvent may be supplied only
// by a common transactional Outbox adapter; absent adapter means DB-only chat.
export function createChatRepository(prisma, { avatarUrl = () => null, appendEvent } = {}) {
  return {
    transaction(callback, { applicationId, inquiryChatId, projectId } = {}) {
      if (typeof prisma?.$transaction !== "function") {
        throw ApiError.fromCode("SERVICE_UNAVAILABLE", "Prisma 트랜잭션 연결이 없습니다.");
      }
      const transactions = {
        async $transaction(operation, options) {
          try {
            return await prisma.$transaction(operation, {
              ...options, isolationLevel: applicationId || inquiryChatId ? "ReadCommitted" : options.isolationLevel,
            });
          } catch (error) {
            const sqlState = error?.meta?.code ?? error?.meta?.driverAdapterError?.cause?.originalCode;
            if (error?.code === "P2021" || (error?.code === "P2010" && sqlState === "42P01")) {
              throw ApiError.fromCode("SERVICE_UNAVAILABLE", "채팅 DB 테이블이 준비되지 않았습니다. 마이그레이션과 Prisma Client를 확인해 주세요.");
            }
            // The real transaction has rolled back before the common helper
            // retries. Only the confirmed raw-query serialization SQLSTATE is
            // normalized; other P2010 failures keep their original meaning.
            if (rawSerializationConflict(error)) {
              throw Object.assign(new Error("Chat serialization conflict", { cause: error }), { code: "P2034" });
            }
            throw error;
          }
        },
      };
      return runSerializable(transactions, async (db) => {
        if (!db.application || !db.applicationMessage || !db.applicationChatRead) {
          throw ApiError.fromCode("SERVICE_UNAVAILABLE", "채팅 Prisma 모델이 없습니다. 스키마와 Client 생성을 확인해 주세요.");
        }
        // Writes queue before any permission/retry/read-pointer snapshots. Under
        // Read Committed, commands after a lock wait see the preceding commit.
        // Lock project first (shared) to keep lifecycle stable and match parent
        // deletion order, then lock this application exclusively through commit.
        if (applicationId) {
          await db.$queryRaw`SELECT p.id FROM projects p JOIN applications a ON a.project_id = p.id
            WHERE a.id = ${applicationId}::uuid FOR SHARE OF p`;
          await db.$queryRaw`SELECT id FROM applications WHERE id = ${applicationId}::uuid FOR UPDATE`;
        }
        if (inquiryChatId) {
          await db.$queryRaw`SELECT p.id FROM projects p JOIN project_inquiry_chats c ON c.project_id = p.id
            WHERE c.id = ${inquiryChatId}::uuid FOR SHARE OF p`;
          await db.$queryRaw`SELECT id FROM project_inquiry_chats WHERE id = ${inquiryChatId}::uuid FOR UPDATE`;
        }
        if (projectId) {
          await db.$queryRaw`SELECT id FROM projects WHERE id = ${projectId}::uuid FOR UPDATE`;
        }
        const users = new Map();
        let attachmentReady;
        const attachmentsAvailable = async () => {
          if (!db.chatAttachment) return false;
          attachmentReady ??= db.$queryRaw`SELECT to_regclass('public.chat_attachments')::text AS table_name`
            .then((rows) => Boolean(rows[0]?.table_name));
          return attachmentReady;
        };
        const requireAttachments = async () => {
          if (!await attachmentsAvailable()) throw new ApiError(503, "SERVICE_UNAVAILABLE", "첨부 Prisma Client 생성과 마이그레이션 적용이 필요합니다. 기존 대화는 계속 확인할 수 있습니다.");
        };
        const requireWriteScope = (app) => {
          if (!applicationId || app !== applicationId) throw new TypeError("Chat write requires its application transaction scope");
        };
        const countUnread = async (app, actor) => {
          const pointer = await db.applicationChatRead.findUnique({
            where: { applicationId_userId: { applicationId: app, userId: actor } },
            include: { message: { select: { id: true, createdAt: true } } },
          });
          return db.applicationMessage.count({ where: { applicationId: app, senderId: { not: actor },
            ...afterWhere(pointer?.message) } });
        };
        const countInquiryUnread = async (chatId, actor) => {
          const pointer = await db.projectInquiryChatRead.findUnique({
            where: { inquiryChatId_userId: { inquiryChatId: chatId, userId: actor } },
            include: { message: { select: { id: true, createdAt: true } } },
          });
          return db.projectInquiryMessage.count({ where: { inquiryChatId: chatId, senderId: { not: actor },
            ...afterWhere(pointer?.message) } });
        };
        const adapter = {
          ...lifecycleRepository(db),
          attachmentsAvailable,
          async messageAttachments(kind, ids) {
            if (!ids.length || !await attachmentsAvailable()) return [];
            return db.chatAttachment.findMany({ where: {
              [kind === "inquiry" ? "inquiryMessageId" : "applicationMessageId"]: { in: ids },
            }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
          },
          async getAttachments(ids) {
            await requireAttachments();
            return db.chatAttachment.findMany({ where: { id: { in: ids } } });
          },
          async countPendingAttachments(scope, actor) {
            await requireAttachments();
            return db.chatAttachment.count({ where: { ...scope, uploaderId: actor, applicationMessageId: null, inquiryMessageId: null } });
          },
          async pendingAttachments(scope, actor) {
            if (!await attachmentsAvailable()) return [];
            return db.chatAttachment.findMany({ where: { ...scope, uploaderId: actor, applicationMessageId: null, inquiryMessageId: null },
              orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 5 });
          },
          async insertAttachment(data) {
            await requireAttachments();
            return db.chatAttachment.create({ data });
          },
          async bindAttachments(ids, kind, messageId) {
            if (!ids.length) return;
            await db.chatAttachment.updateMany({ where: { id: { in: ids } },
              data: { [kind === "inquiry" ? "inquiryMessageId" : "applicationMessageId"]: messageId } });
          },
          async deleteAttachment(attachmentId) { return db.chatAttachment.delete({ where: { id: attachmentId } }); },
          async getReadPosition(app, actor) {
            const read = await db.applicationChatRead.findUnique({
              where: { applicationId_userId: { applicationId: app, userId: actor } },
              include: { message: { select: { id: true, createdAt: true } } },
            });
            return position(read?.message);
          },
          async getInquiryReadPosition(chatId, actor) {
            const read = await db.projectInquiryChatRead.findUnique({
              where: { inquiryChatId_userId: { inquiryChatId: chatId, userId: actor } },
              include: { message: { select: { id: true, createdAt: true } } },
            });
            return position(read?.message);
          },
          async getConversation(app) {
            const row = await db.application.findUnique({ where: { id: app },
              select: { id: true, applicantId: true, ownerParticipantId: true, projectId: true, status: true, createdAt: true,
                project: { select: { title: true, lifecycleStatus: true } } } });
            return row && { id: row.id, applicantId: row.applicantId, ownerParticipantId: row.ownerParticipantId,
              projectId: row.projectId, projectTitle: row.project.title, applicationStatus: row.status,
              projectStatus: row.project.lifecycleStatus, createdAt: row.createdAt.toISOString() };
          },
          async getInquiryConversation(chatId) {
            const row = await db.projectInquiryChat.findUnique({ where: { id: chatId },
              select: { id: true, projectId: true, requesterId: true, participantId: true, createdAt: true,
                project: { select: { title: true, lifecycleStatus: true } } } });
            return row && { id: row.id, projectId: row.projectId, requesterId: row.requesterId,
              participantId: row.participantId, projectTitle: row.project.title,
              projectStatus: row.project.lifecycleStatus, createdAt: row.createdAt.toISOString() };
          },
          async openProjectInquiryChat({ id, projectId, requesterId, participantId, createdAt }) {
            const project = await db.project.findUnique({ where: { id: projectId },
              select: { id: true, title: true, ownerId: true, lifecycleStatus: true } });
            if (!project) throw ApiError.fromCode("PROJECT_NOT_FOUND");
            if (project.lifecycleStatus !== "active") {
              throw new ApiError(409, "CHAT_READ_ONLY", "종료된 프로젝트에는 새 문의를 시작할 수 없습니다.");
            }
            const isOwner = project.ownerId === participantId;
            const member = isOwner || (requesterId === project.ownerId && Boolean(await db.projectMember.findUnique({
              where: { projectId_userId: { projectId, userId: participantId } }, select: { userId: true },
            })));
            const peer = member ? await db.user.findUnique({ where: { id: participantId }, select: { status: true } }) : null;
            if (!member || peer?.status !== "ACTIVE") {
              throw ApiError.fromCode("FORBIDDEN", "프로젝트 참여자에게만 문의할 수 있습니다.");
            }
            const chat = await db.projectInquiryChat.upsert({
              where: { projectId_requesterId_participantId: { projectId, requesterId, participantId } },
              create: { id, projectId, requesterId, participantId, createdAt: new Date(createdAt) },
              update: {},
              select: { id: true, projectId: true, requesterId: true, participantId: true,
                createdAt: true, project: { select: { title: true } } },
            });
            return { id: chat.id, projectId: chat.projectId, projectTitle: chat.project.title,
              requesterId: chat.requesterId, participantId: chat.participantId,
              createdAt: chat.createdAt.toISOString() };
          },
          async getUser(actor) {
            if (!users.has(actor)) users.set(actor, db.user.findUnique({ where: { id: actor },
              select: { id: true, status: true, nickname: true, profileImageKey: true } }));
            const user = await users.get(actor);
            return user && { id: user.id, status: user.status, nickname: user.nickname,
              avatarUrl: user.status === "ACTIVE" && user.profileImageKey ? avatarUrl(user.profileImageKey) : null };
          },
          async getMessage(id) { return position(await db.applicationMessage.findUnique({ where: { id } })); },
          async getInquiryMessage(id) { return position(await db.projectInquiryMessage.findUnique({ where: { id } })); },
          async findRetry(app, actor, clientMessageId) {
            return position(await db.applicationMessage.findUnique({ where: {
              applicationId_senderId_clientMessageId: { applicationId: app, senderId: actor, clientMessageId },
            } }));
          },
          async findInquiryRetry(chatId, actor, clientMessageId) {
            return position(await db.projectInquiryMessage.findUnique({ where: {
              inquiryChatId_senderId_clientMessageId: { inquiryChatId: chatId, senderId: actor, clientMessageId },
            } }));
          },
          async listConversations(actor, { before, take }) {
            return (await db.application.findMany({ where: { AND: [participants(actor), beforeWhere(before)] }, orderBy, take })).map(position);
          },
          async listChatSummaries(actor, { before, take }) {
            const rows = await db.$queryRaw`
              SELECT a.id, a.created_at, a.project_id, p.title,
                cl.closed_at, cl.closed_by_id, cp.pinned_at,
                u.id AS peer_id, CASE WHEN u.status::text = 'withdrawn' THEN '(알 수 없음)' ELSE u.nickname END AS peer_name,
                CASE WHEN u.status::text = 'withdrawn' THEN NULL ELSE u.profile_image_key END AS peer_avatar,
                m.id AS message_id, m.sender_id, m.client_message_id, m.body, m.created_at AS message_at,
                CASE WHEN s.status::text = 'withdrawn' THEN '(알 수 없음)' ELSE s.nickname END AS sender_name,
                CASE WHEN s.status::text = 'withdrawn' THEN NULL ELSE s.profile_image_key END AS sender_avatar,
                (SELECT count(*)::int FROM application_messages n WHERE n.application_id = a.id
                  AND n.sender_id <> ${actor}::uuid AND (r.last_read_message_id IS NULL
                    OR (n.created_at, n.id) > (rm.created_at, rm.id))) AS unread_count
              FROM applications a JOIN projects p ON p.id = a.project_id
              LEFT JOIN chat_lifecycles cl ON cl.application_id = a.id
              LEFT JOIN chat_preferences cp ON cp.lifecycle_id = cl.id AND cp.user_id = ${actor}::uuid
              JOIN users u ON u.id = CASE WHEN a.applicant_id = ${actor}::uuid THEN a.owner_participant_id ELSE a.applicant_id END
              LEFT JOIN application_chat_reads r ON r.application_id = a.id AND r.user_id = ${actor}::uuid
              LEFT JOIN application_messages rm ON rm.application_id = a.id AND rm.id = r.last_read_message_id
              LEFT JOIN LATERAL (SELECT id, sender_id, client_message_id, body, created_at FROM application_messages
                WHERE application_id = a.id ORDER BY created_at DESC, id DESC LIMIT 1) m ON true
              LEFT JOIN users s ON s.id = m.sender_id
              WHERE (a.applicant_id = ${actor}::uuid OR a.owner_participant_id = ${actor}::uuid)
                AND cp.left_at IS NULL
                AND (EXISTS (SELECT 1 FROM application_messages old WHERE old.application_id = a.id)
                  OR NOT EXISTS (SELECT 1 FROM project_inquiry_chats prior WHERE prior.project_id = a.project_id
                    AND ((prior.requester_id = a.applicant_id AND prior.participant_id = a.owner_participant_id)
                      OR (prior.requester_id = a.owner_participant_id AND prior.participant_id = a.applicant_id))))
                AND (${before?.createdAt ?? null}::timestamp IS NULL OR (COALESCE(cp.pinned_at, '-infinity'::timestamp), a.created_at, a.id) <
                  (COALESCE(${before?.pinnedAt ?? null}::timestamp, '-infinity'::timestamp), ${before?.createdAt ?? null}::timestamp, ${before?.id ?? null}::uuid))
              ORDER BY cp.pinned_at DESC NULLS LAST, a.created_at DESC, a.id DESC LIMIT ${take}`;
            const applications = rows.map((row) => ({ id: row.id, createdAt: row.created_at.toISOString(),
              pinnedAt: row.pinned_at?.toISOString() ?? null, closedAt: row.closed_at?.toISOString() ?? null, closedById: row.closed_by_id ?? null,
              kind: "application", applicationId: row.id, project: { id: row.project_id, title: row.title },
              participant: { id: row.peer_id, nickname: row.peer_name, avatarUrl: row.peer_avatar ? avatarUrl(row.peer_avatar) : null },
              unreadCount: row.unread_count,
              lastMessage: row.message_id ? { id: row.message_id, applicationId: row.id, senderId: row.sender_id,
                clientMessageId: row.client_message_id, body: row.body, createdAt: row.message_at.toISOString(),
                sender: { id: row.sender_id, nickname: row.sender_name, avatarUrl: row.sender_avatar ? avatarUrl(row.sender_avatar) : null } } : null,
            }));
            const inquiries = await db.$queryRaw`
              SELECT c.id, c.created_at, c.project_id, p.title,
                cl.closed_at, cl.closed_by_id, cp.pinned_at,
                u.id AS peer_id, CASE WHEN u.status::text = 'withdrawn' THEN '(알 수 없음)' ELSE u.nickname END AS peer_name,
                CASE WHEN u.status::text = 'withdrawn' THEN NULL ELSE u.profile_image_key END AS peer_avatar,
                m.id AS message_id, m.sender_id, m.client_message_id, m.body, m.created_at AS message_at,
                CASE WHEN s.status::text = 'withdrawn' THEN '(알 수 없음)' ELSE s.nickname END AS sender_name,
                CASE WHEN s.status::text = 'withdrawn' THEN NULL ELSE s.profile_image_key END AS sender_avatar,
                (SELECT count(*)::int FROM project_inquiry_messages n WHERE n.inquiry_chat_id = c.id
                  AND n.sender_id <> ${actor}::uuid AND (r.last_read_message_id IS NULL
                    OR (n.created_at, n.id) > (rm.created_at, rm.id))) AS unread_count
              FROM project_inquiry_chats c JOIN projects p ON p.id = c.project_id
              LEFT JOIN chat_lifecycles cl ON cl.inquiry_chat_id = c.id
              LEFT JOIN chat_preferences cp ON cp.lifecycle_id = cl.id AND cp.user_id = ${actor}::uuid
              JOIN users u ON u.id = CASE WHEN c.requester_id = ${actor}::uuid THEN c.participant_id ELSE c.requester_id END
              LEFT JOIN project_inquiry_chat_reads r ON r.inquiry_chat_id = c.id AND r.user_id = ${actor}::uuid
              LEFT JOIN project_inquiry_messages rm ON rm.inquiry_chat_id = c.id AND rm.id = r.last_read_message_id
              LEFT JOIN LATERAL (SELECT id, sender_id, client_message_id, body, created_at FROM project_inquiry_messages
                WHERE inquiry_chat_id = c.id ORDER BY created_at DESC, id DESC LIMIT 1) m ON true
              LEFT JOIN users s ON s.id = m.sender_id
              WHERE (c.requester_id = ${actor}::uuid OR c.participant_id = ${actor}::uuid)
                AND cp.left_at IS NULL
                AND (${before?.createdAt ?? null}::timestamp IS NULL OR (COALESCE(cp.pinned_at, '-infinity'::timestamp), c.created_at, c.id) <
                  (COALESCE(${before?.pinnedAt ?? null}::timestamp, '-infinity'::timestamp), ${before?.createdAt ?? null}::timestamp, ${before?.id ?? null}::uuid))
              ORDER BY cp.pinned_at DESC NULLS LAST, c.created_at DESC, c.id DESC LIMIT ${take}`;
            const inquiryChats = inquiries.map((row) => ({ id: row.id, createdAt: row.created_at.toISOString(),
              pinnedAt: row.pinned_at?.toISOString() ?? null, closedAt: row.closed_at?.toISOString() ?? null, closedById: row.closed_by_id ?? null,
              kind: "inquiry", inquiryChatId: row.id, project: { id: row.project_id, title: row.title },
              participant: { id: row.peer_id, nickname: row.peer_name,
                avatarUrl: row.peer_avatar ? avatarUrl(row.peer_avatar) : null },
              unreadCount: row.unread_count,
              lastMessage: row.message_id ? { id: row.message_id, conversationType: "inquiry",
                inquiryChatId: row.id, senderId: row.sender_id, clientMessageId: row.client_message_id,
                body: row.body, createdAt: row.message_at.toISOString(),
                sender: { id: row.sender_id, nickname: row.sender_name,
                  avatarUrl: row.sender_avatar ? avatarUrl(row.sender_avatar) : null } } : null,
            }));
            return [...applications, ...inquiryChats]
              .sort((a, b) => (b.pinnedAt ?? "").localeCompare(a.pinnedAt ?? "") || comparePosition(b, a)).slice(0, take);
          },
          async listMessages(app, { before, take }) {
            const rows = before ? await db.$queryRaw`
              SELECT id, application_id AS "applicationId", sender_id AS "senderId",
                client_message_id AS "clientMessageId", body, created_at AS "createdAt"
              FROM application_messages
              WHERE application_id = ${app}::uuid
                AND (created_at, id) < (${new Date(before.createdAt)}::timestamp, ${before.id}::uuid)
              ORDER BY created_at DESC, id DESC LIMIT ${take}` : await db.$queryRaw`
              SELECT id, application_id AS "applicationId", sender_id AS "senderId",
                client_message_id AS "clientMessageId", body, created_at AS "createdAt"
              FROM application_messages WHERE application_id = ${app}::uuid
              ORDER BY created_at DESC, id DESC LIMIT ${take}`;
            return rows.map(position);
          },
          async listInquiryMessages(chatId, { before, take }) {
            const rows = before ? await db.$queryRaw`
              SELECT id, inquiry_chat_id AS "inquiryChatId", sender_id AS "senderId",
                client_message_id AS "clientMessageId", body, created_at AS "createdAt"
              FROM project_inquiry_messages WHERE inquiry_chat_id = ${chatId}::uuid
                AND (created_at, id) < (${new Date(before.createdAt)}::timestamp, ${before.id}::uuid)
              ORDER BY created_at DESC, id DESC LIMIT ${take}` : await db.$queryRaw`
              SELECT id, inquiry_chat_id AS "inquiryChatId", sender_id AS "senderId",
                client_message_id AS "clientMessageId", body, created_at AS "createdAt"
              FROM project_inquiry_messages WHERE inquiry_chat_id = ${chatId}::uuid
              ORDER BY created_at DESC, id DESC LIMIT ${take}`;
            return rows.map(position);
          },
          async insertMessage(message) {
            requireWriteScope(message.applicationId);
            const latest = await db.applicationMessage.findFirst({ where: { applicationId: message.applicationId }, orderBy });
            const createdAt = new Date(Math.max(Date.parse(message.createdAt), latest ? latest.createdAt.getTime() + 1 : 0));
            return position(await db.applicationMessage.create({ data: { ...message, createdAt } }));
          },
          async insertInquiryMessage(message) {
            if (!inquiryChatId || message.inquiryChatId !== inquiryChatId) {
              throw new TypeError("Project inquiry write requires its inquiry transaction scope");
            }
            const latest = await db.projectInquiryMessage.findFirst({
              where: { inquiryChatId: message.inquiryChatId }, orderBy,
            });
            const createdAt = new Date(Math.max(Date.parse(message.createdAt), latest ? latest.createdAt.getTime() + 1 : 0));
            return position(await db.projectInquiryMessage.create({ data: { ...message, createdAt } }));
          },
          async advanceRead(app, actor, target, readAt) {
            requireWriteScope(app);
            const where = { applicationId_userId: { applicationId: app, userId: actor } };
            let pointer = await db.applicationChatRead.findUnique({ where,
              include: { message: { select: { id: true, createdAt: true } } } });
            if (!pointer || comparePosition(target, position(pointer.message)) > 0) {
              const data = { lastReadMessageId: target.id, readAt: new Date(readAt) };
              pointer = await db.applicationChatRead.upsert({ where,
                create: { applicationId: app, userId: actor, ...data }, update: data });
            }
            return { lastReadMessageId: pointer.lastReadMessageId, readAt: pointer.readAt.toISOString() };
          },
          countUnread,
          countInquiryUnread,
          async advanceInquiryRead(chatId, actor, target, readAt) {
            if (!inquiryChatId || inquiryChatId !== chatId) {
              throw new TypeError("Project inquiry read requires its inquiry transaction scope");
            }
            const where = { inquiryChatId_userId: { inquiryChatId: chatId, userId: actor } };
            let pointer = await db.projectInquiryChatRead.findUnique({ where,
              include: { message: { select: { id: true, createdAt: true } } } });
            if (!pointer || comparePosition(target, position(pointer.message)) > 0) {
              const data = { lastReadMessageId: target.id, readAt: new Date(readAt) };
              pointer = await db.projectInquiryChatRead.upsert({ where,
                create: { inquiryChatId: chatId, userId: actor, ...data }, update: data });
            }
            return { lastReadMessageId: pointer.lastReadMessageId, readAt: pointer.readAt.toISOString() };
          },
          async countAllUnread(actor, projectId = null) {
            const [applicationRow] = await db.$queryRaw`
              SELECT count(*)::int AS unread_count FROM application_messages m
              JOIN applications a ON a.id = m.application_id
              LEFT JOIN chat_lifecycles cl ON cl.application_id = a.id
              LEFT JOIN chat_preferences cp ON cp.lifecycle_id = cl.id AND cp.user_id = ${actor}::uuid
              LEFT JOIN application_chat_reads r ON r.application_id = a.id AND r.user_id = ${actor}::uuid
              LEFT JOIN application_messages rm ON rm.application_id = a.id AND rm.id = r.last_read_message_id
              WHERE (a.applicant_id = ${actor}::uuid OR a.owner_participant_id = ${actor}::uuid)
                  AND (${projectId}::uuid IS NULL OR a.project_id = ${projectId}::uuid)
                AND cp.left_at IS NULL
                AND m.sender_id <> ${actor}::uuid
                AND (r.last_read_message_id IS NULL OR (m.created_at, m.id) > (rm.created_at, rm.id))`;
            const [inquiryRow] = await db.$queryRaw`
              SELECT count(*)::int AS unread_count FROM project_inquiry_messages m
              JOIN project_inquiry_chats c ON c.id = m.inquiry_chat_id
              LEFT JOIN chat_lifecycles cl ON cl.inquiry_chat_id = c.id
              LEFT JOIN chat_preferences cp ON cp.lifecycle_id = cl.id AND cp.user_id = ${actor}::uuid
              LEFT JOIN project_inquiry_chat_reads r ON r.inquiry_chat_id = c.id AND r.user_id = ${actor}::uuid
              LEFT JOIN project_inquiry_messages rm ON rm.inquiry_chat_id = c.id AND rm.id = r.last_read_message_id
              WHERE (c.requester_id = ${actor}::uuid OR c.participant_id = ${actor}::uuid)
                  AND (${projectId}::uuid IS NULL OR c.project_id = ${projectId}::uuid)
                AND cp.left_at IS NULL
                AND m.sender_id <> ${actor}::uuid
                AND (r.last_read_message_id IS NULL OR (m.created_at, m.id) > (rm.created_at, rm.id))`;
            return applicationRow.unread_count + inquiryRow.unread_count;
          },
        };
        if (appendEvent) adapter.appendEvent = (event) => appendEvent(db, event);
        return callback(adapter);
      });
    },
  };
}
