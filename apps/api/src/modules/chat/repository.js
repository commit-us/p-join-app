import { runSerializable } from "../../db/serializable.js";
import { ApiError } from "../../errors.js";
import { comparePosition } from "./service.js";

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
    transaction(callback, { applicationId } = {}) {
      if (typeof prisma?.$transaction !== "function") {
        throw ApiError.fromCode("SERVICE_UNAVAILABLE", "Prisma 트랜잭션 연결이 없습니다.");
      }
      const transactions = {
        async $transaction(operation, options) {
          try {
            return await prisma.$transaction(operation, {
              ...options, isolationLevel: applicationId ? "ReadCommitted" : options.isolationLevel,
            });
          } catch (error) {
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
        const users = new Map();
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
        const adapter = {
          async getConversation(app) {
            const row = await db.application.findUnique({ where: { id: app },
              select: { id: true, applicantId: true, ownerParticipantId: true, projectId: true, status: true, createdAt: true,
                project: { select: { title: true, lifecycleStatus: true } } } });
            return row && { id: row.id, applicantId: row.applicantId, ownerParticipantId: row.ownerParticipantId,
              projectId: row.projectId, projectTitle: row.project.title, applicationStatus: row.status,
              projectStatus: row.project.lifecycleStatus, createdAt: row.createdAt.toISOString() };
          },
          async getUser(actor) {
            if (!users.has(actor)) users.set(actor, db.user.findUnique({ where: { id: actor },
              select: { id: true, status: true, nickname: true, profileImageKey: true } }));
            const user = await users.get(actor);
            return user && { id: user.id, status: user.status, nickname: user.nickname,
              avatarUrl: user.status === "ACTIVE" && user.profileImageKey ? avatarUrl(user.profileImageKey) : null };
          },
          async getMessage(id) { return position(await db.applicationMessage.findUnique({ where: { id } })); },
          async findRetry(app, actor, clientMessageId) {
            return position(await db.applicationMessage.findUnique({ where: {
              applicationId_senderId_clientMessageId: { applicationId: app, senderId: actor, clientMessageId },
            } }));
          },
          async listConversations(actor, { before, take }) {
            return (await db.application.findMany({ where: { AND: [participants(actor), beforeWhere(before)] }, orderBy, take })).map(position);
          },
          async listChatSummaries(actor, { before, take }) {
            const rows = await db.$queryRaw`
              SELECT a.id, a.created_at, a.project_id, p.title,
                u.id AS peer_id, CASE WHEN u.status::text = 'withdrawn' THEN '(알 수 없음)' ELSE u.nickname END AS peer_name,
                CASE WHEN u.status::text = 'withdrawn' THEN NULL ELSE u.profile_image_key END AS peer_avatar,
                m.id AS message_id, m.sender_id, m.client_message_id, m.body, m.created_at AS message_at,
                CASE WHEN s.status::text = 'withdrawn' THEN '(알 수 없음)' ELSE s.nickname END AS sender_name,
                CASE WHEN s.status::text = 'withdrawn' THEN NULL ELSE s.profile_image_key END AS sender_avatar,
                (SELECT count(*)::int FROM application_messages n WHERE n.application_id = a.id
                  AND n.sender_id <> ${actor}::uuid AND (r.last_read_message_id IS NULL
                    OR (n.created_at, n.id) > (rm.created_at, rm.id))) AS unread_count
              FROM applications a JOIN projects p ON p.id = a.project_id
              JOIN users u ON u.id = CASE WHEN a.applicant_id = ${actor}::uuid THEN a.owner_participant_id ELSE a.applicant_id END
              LEFT JOIN application_chat_reads r ON r.application_id = a.id AND r.user_id = ${actor}::uuid
              LEFT JOIN application_messages rm ON rm.application_id = a.id AND rm.id = r.last_read_message_id
              LEFT JOIN LATERAL (SELECT id, sender_id, client_message_id, body, created_at FROM application_messages
                WHERE application_id = a.id ORDER BY created_at DESC, id DESC LIMIT 1) m ON true
              LEFT JOIN users s ON s.id = m.sender_id
              WHERE (a.applicant_id = ${actor}::uuid OR a.owner_participant_id = ${actor}::uuid)
                AND (${before?.createdAt ?? null}::timestamp IS NULL OR (a.created_at, a.id) <
                  (${before?.createdAt ?? null}::timestamp, ${before?.id ?? null}::uuid))
              ORDER BY a.created_at DESC, a.id DESC LIMIT ${take}`;
            return rows.map((row) => ({ id: row.id, createdAt: row.created_at.toISOString(), applicationId: row.id,
              project: { id: row.project_id, title: row.title },
              participant: { id: row.peer_id, nickname: row.peer_name, avatarUrl: row.peer_avatar ? avatarUrl(row.peer_avatar) : null },
              unreadCount: row.unread_count,
              lastMessage: row.message_id ? { id: row.message_id, applicationId: row.id, senderId: row.sender_id,
                clientMessageId: row.client_message_id, body: row.body, createdAt: row.message_at.toISOString(),
                sender: { id: row.sender_id, nickname: row.sender_name, avatarUrl: row.sender_avatar ? avatarUrl(row.sender_avatar) : null } } : null,
            }));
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
          async insertMessage(message) {
            requireWriteScope(message.applicationId);
            const latest = await db.applicationMessage.findFirst({ where: { applicationId: message.applicationId }, orderBy });
            const createdAt = new Date(Math.max(Date.parse(message.createdAt), latest ? latest.createdAt.getTime() + 1 : 0));
            return position(await db.applicationMessage.create({ data: { ...message, createdAt } }));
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
          async countAllUnread(actor) {
            const [row] = await db.$queryRaw`
              SELECT count(*)::int AS unread_count FROM application_messages m
              JOIN applications a ON a.id = m.application_id
              LEFT JOIN application_chat_reads r ON r.application_id = a.id AND r.user_id = ${actor}::uuid
              LEFT JOIN application_messages rm ON rm.application_id = a.id AND rm.id = r.last_read_message_id
              WHERE (a.applicant_id = ${actor}::uuid OR a.owner_participant_id = ${actor}::uuid)
                AND m.sender_id <> ${actor}::uuid
                AND (r.last_read_message_id IS NULL OR (m.created_at, m.id) > (rm.created_at, rm.id))`;
            return row.unread_count;
          },
        };
        if (appendEvent) adapter.appendEvent = (event) => appendEvent(db, event);
        return callback(adapter);
      });
    },
  };
}
