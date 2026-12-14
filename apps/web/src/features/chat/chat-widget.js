"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { chatClient } from "./client.js";
import { OPEN_SUPPORT_CHAT, resolveSupportChat } from "./open-chat.js";
import { fetchMessageUpdates } from "./message-sync.js";

import ChatComposer from "./chat-composer.jsx";
import MessageStatus from "./message-status.jsx";
import ChatAvatar from "./chat-avatar.jsx";
import ChatIcon from "./ChatIcon.jsx";
import MessageBody from "./message-body.jsx";
import MessageAttachments from "./message-attachments.jsx";
import styles from "./chat-widget.module.css";

function merge(previous, incoming) {
  const known = new Map(previous.map((item) => [item.id, item]));
  for (const item of incoming) {
    const old = known.get(item.id);
    known.set(item.id, { ...item, ...(old?.readByMe ? { readByMe: true } : {}),
      ...(old?.deliveryState === "read" ? { deliveryState: "read", unreadCount: 0 } : {}) });
  }
  return [...known.values()]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}
const chatId = (chat) => chat?.kind === "inquiry" ? chat.inquiryChatId : chat?.applicationId;
const chatKey = (chat) => `${chat?.kind === "inquiry" ? "inquiry" : "application"}:${chatId(chat)}`;
function errorText(error) {
  if (error.code === "NOT_FOUND") return "채팅 연결을 준비 중입니다. 잠시 후 다시 시도해 주세요.";
  if (error.code === "CHAT_READ_ONLY") return "현재 대화는 읽기 전용입니다. 기존 메시지를 확인할 수 있습니다.";
  if (error.status === 401) return "로그인 후 채팅을 이용해 주세요.";
  return error.message || "채팅을 불러오지 못했습니다.";
}

// Injection point for isolated development/test previews. Production uses HTTP only.
export default function ChatWidget({ client = chatClient, renderMessage, renderComposerTools, renderMessageStatus }) {
  const ComposerTools = renderComposerTools;
  const [open, setOpen] = useState(false), [user, setUser] = useState(null);
  const [chats, setChats] = useState([]), [chatCursor, setChatCursor] = useState(null);
  const [selected, setSelected] = useState(null), [messages, setMessages] = useState([]);
  const [cursor, setCursor] = useState(null), [unread, setUnread] = useState(null);
  const [loading, setLoading] = useState(false), [error, setError] = useState("");
  const [draft, setDraft] = useState(""), [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(null), [readOnly, setReadOnly] = useState(false);
  const [files, setFiles] = useState([]), [uploading, setUploading] = useState(false);
  const [menu, setMenu] = useState(null), [leaveTarget, setLeaveTarget] = useState(null);
  const [changingChat, setChangingChat] = useState(false), [closed, setClosed] = useState(null);
  const menuRef = useRef(null), menuReturn = useRef(null), confirmRef = useRef(null);
  const fileDrafts = useRef({}), uploadingFile = useRef(false);
  const userId = user?.id;
  const button = useRef(null), panel = useRef(null), scroller = useRef(null);
  const drafts = useRef({}), alive = useRef(true), active = useRef(null), busy = useRef(false);
  const lastRead = useRef({}), readBusy = useRef(false);
  const sessionUser = useRef(null), pending = useRef({});
  const viewing = useRef(null);
  const opening = useRef(0), returnFocus = useRef(null);
  const messageSync = useRef(null);
  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector("button")?.focus();
    const dismiss = (event) => {
      if (!menuRef.current?.contains(event.target) && !menuReturn.current?.contains(event.target)) setMenu(null);
    };
    const key = (event) => {
      if (event.key === "Escape") {
        event.preventDefault(); event.stopPropagation(); setMenu(null); menuReturn.current?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", key, true); };
  }, [menu]);
  useEffect(() => { if (leaveTarget) confirmRef.current?.querySelector("button")?.focus(); }, [leaveTarget]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    viewing.current = selected ? chatKey(selected) : null;
    active.current = open ? selected : null;
  }, [open, selected]);
  const refreshUnread = useCallback(async () => {
    const result = await client.unread();
    if (alive.current) setUnread(result.unreadCount);
  }, [client]);
  useEffect(() => {
    if (!userId || open) return;
    return client.subscribe?.(() => { void refreshUnread().catch(() => {}); });
  }, [client, userId, open, refreshUnread]);
  useEffect(() => {
    let cancelled = false;
    async function check() {
      try {
        const current = await client.currentUser();
        if (cancelled) return;
        if (sessionUser.current !== current.id) {
          setMenu(null); setLeaveTarget(null);
          setChats([]); setMessages([]); setSelected(null); setDraft(""); setFailed(null);
          drafts.current = {}; pending.current = {}; lastRead.current = {}; fileDrafts.current = {}; setFiles([]);
          setLoading(true);
        }
        sessionUser.current = current.id;
        setUser(current);
        const result = await client.unread();
        if (!cancelled) setUnread(result.unreadCount);
      } catch (e) {
        if (cancelled) return;
        if (e.status === 401) {
          setMenu(null); setLeaveTarget(null);
          setError("");
          setUser(null); setChats([]); setMessages([]); setSelected(null); setUnread(null);
          drafts.current = {}; lastRead.current = {}; setDraft(""); setFailed(null);
          sessionUser.current = null; pending.current = {}; fileDrafts.current = {}; setFiles([]);
        } else setUnread(null);
      }
    }
    void check();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void check(); }, 15000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [client]);
  useEffect(() => {
    if (!open) return;
    if (selected) {
      const key = chatKey(selected);
      setDraft(drafts.current[key] ?? "");
      setFailed(pending.current[key] ?? null);
      setFiles(fileDrafts.current[key] ?? []);
    }
    panel.current?.focus();
    function viewport() {
      const vp = window.visualViewport;
      panel.current?.style.setProperty("--chat-height", `${vp?.height ?? window.innerHeight}px`);
      panel.current?.style.setProperty("--chat-bottom", `${vp ? Math.max(0, window.innerHeight - vp.height - vp.offsetTop) : 0}px`);
    }
    viewport();
    window.visualViewport?.addEventListener("resize", viewport);
    window.visualViewport?.addEventListener("scroll", viewport);
    window.addEventListener("resize", viewport);
    return () => {
      window.visualViewport?.removeEventListener("resize", viewport);
      window.visualViewport?.removeEventListener("scroll", viewport);
      window.removeEventListener("resize", viewport);
    };
  }, [open, selected]);
  useEffect(() => {
    if (!open || !userId) return;
    let cancelled = false;
    if (!selected) {
      const loadList = () => client.listChats().then((result) => {
        if (!cancelled) { setChats(result.items); setChatCursor(result.nextCursor); }
      }).catch((e) => { if (!cancelled) setError(errorText(e)); })
        .finally(() => { if (!cancelled) setLoading(false); });
      void loadList();
      const unsubscribe = client.subscribe?.(() => {
        if (document.visibilityState === "visible") {
          void loadList();
          void refreshUnread().catch(() => {});
        }
      });
      return () => { cancelled = true; unsubscribe?.(); };
    }
    const chat = selected;
    let fetching = false;
    let queued = false;
    let anchorId = null;
    const sync = {};
    async function load(initial = false) {
      if (fetching) { queued = true; return; }
      fetching = true;
      messageSync.current = sync;
      try {
        const result = initial ? await client.listMessages(chat)
          : await fetchMessageUpdates(client, chat, { anchorId, isCancelled: () => cancelled });
        if (cancelled || !result) return;
        if (result.closedAt) {
          setClosed({ at: result.closedAt, by: result.closedById }); setReadOnly(true);
        }
        anchorId = initial ? result.items.at(-1)?.id ?? null : result.newestId;
        setMessages((old) => initial ? result.items : merge(old, result.items));
        if (initial && client.pendingAttachments && fileDrafts.current[chatKey(chat)] === undefined) {
          void client.pendingAttachments(chat).then(({ items }) => {
            if (!cancelled && !uploadingFile.current && fileDrafts.current[chatKey(chat)] === undefined) {
              fileDrafts.current[chatKey(chat)] = items;
              setFiles(items);
            }
          }).catch((e) => { if (!cancelled) setError(`미전송 첨부 목록: ${errorText(e)}`); });
        }
        if (initial) setCursor(result.nextCursor);
        else if (result.exhausted) setCursor(null);
        if (initial) requestAnimationFrame(() => {
          if (!cancelled && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
        });
      } catch (e) {
        if (!cancelled) {
          setError(errorText(e));
          if (e.code === "CHAT_LEFT") setSelected(null);
        }
      }
      finally {
        fetching = false;
        if (messageSync.current === sync) messageSync.current = null;
        if (!cancelled) setLoading(false);
        if (queued && !cancelled) { queued = false; void load(); }
      }
    }
    void load(true);
    const unsubscribe = client.subscribe?.(() => {
      if (document.visibilityState === "visible") {
        void load();
        void refreshUnread().catch(() => {});
      }
    });
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load(); }, client.subscribe ? 30000 : 5000);
    const resume = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", resume);
    return () => {
      cancelled = true; clearInterval(timer); unsubscribe?.();
      document.removeEventListener("visibilitychange", resume);
      if (messageSync.current === sync) messageSync.current = null;
    };
  }, [client, open, userId, selected, refreshUnread]);
  const markVisible = useCallback(async () => {
    const el = scroller.current, app = active.current, latest = messages.at(-1);
    if (!app || !latest || loading || messageSync.current || readBusy.current || document.visibilityState !== "visible" ||
        !document.hasFocus() || !el || el.scrollHeight - el.scrollTop - el.clientHeight > 8 ||
        lastRead.current[chatKey(app)] === latest.id) return;
    readBusy.current = true;
    const actor = sessionUser.current;
    try {
      const receipt = await client.read(app, latest.id);
      if (typeof receipt?.lastReadMessageId !== "string") throw new Error("읽음 저장 응답을 확인할 수 없습니다.");
      if (!alive.current || sessionUser.current !== actor) return;
      lastRead.current[chatKey(app)] = latest.id;
      if (chatKey(active.current) === chatKey(app)) setMessages((old) => old.map((message) =>
        message.senderId !== actor && (message.createdAt.localeCompare(latest.createdAt) || message.id.localeCompare(latest.id)) <= 0
          ? { ...message, readByMe: true } : message));
      await refreshUnread();
    } catch (e) { if (alive.current && sessionUser.current === actor && chatKey(active.current) === chatKey(app)) setError(`읽음 저장 실패: ${errorText(e)}`); }
    finally { readBusy.current = false; }
  }, [client, loading, messages, refreshUnread]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => void markVisible());
    window.addEventListener("focus", markVisible);
    document.addEventListener("visibilitychange", markVisible);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("focus", markVisible); document.removeEventListener("visibilitychange", markVisible); };
  }, [markVisible]);
  const choose = useCallback((chat) => {
    opening.current += 1;
    const key = chatKey(chat);
    setSelected(chat); setMessages([]); setDraft(drafts.current[key] ?? "");
    setFailed(pending.current[key] ?? null); setReadOnly(Boolean(chat.closedAt)); setError(""); setLoading(true);
    setClosed(chat.closedAt ? { at: chat.closedAt, by: chat.closedById } : null); setMenu(null);
    setFiles(fileDrafts.current[key] ?? []);
  }, []);
  useEffect(() => {
    let cancelled = false;
    async function handleOpen(event) {
      const target = event.detail;
      if (!target || (!target.applicationId && !target.inquiryChatId && (!target.projectId || !target.participantId))) return;
      const request = ++opening.current;
      returnFocus.current = document.activeElement;
      try {
        const current = await client.currentUser();
        if (cancelled || request !== opening.current) return;
        if (sessionUser.current !== current.id) {
          setMenu(null); setLeaveTarget(null);
          drafts.current = {}; pending.current = {}; lastRead.current = {}; fileDrafts.current = {}; setFiles([]);
          setChats([]); setMessages([]); setDraft(""); setFailed(null);
        }
        sessionUser.current = current.id;
        setUser(current); setSelected(null); setError(""); setOpen(true); setLoading(true);
        const chat = await resolveSupportChat(client, target);
        if (cancelled || request !== opening.current || sessionUser.current !== current.id) return;
        if (chat) choose(chat);
        else { setLoading(false); setError("문의 대화를 열지 못했습니다. 다시 시도해 주세요."); }
      } catch (e) {
        if (cancelled || request !== opening.current) return;
        setOpen(true); setLoading(false); setError(errorText(e));
        if (e.status === 401) {
          setError("");
          sessionUser.current = null; setUser(null); setSelected(null); setChats([]); setMessages([]); setUnread(null);
          drafts.current = {}; pending.current = {}; lastRead.current = {}; fileDrafts.current = {}; setFiles([]); setDraft(""); setFailed(null);
        }
      }
    }
    window.addEventListener(OPEN_SUPPORT_CHAT, handleOpen);
    return () => { cancelled = true; window.removeEventListener(OPEN_SUPPORT_CHAT, handleOpen); };
  }, [client, choose]);
  function close() {
    opening.current += 1;
    setOpen(false);
    setMenu(null); setLeaveTarget(null);
    (returnFocus.current?.isConnected ? returnFocus.current : button.current)?.focus();
    returnFocus.current = null;
  }
  function toggleOpen() {
    if (open) close();
    else { setError(""); setLoading(Boolean(user)); setOpen(true); }
  }
  function changeDraft(value) {
    const key = chatKey(selected);
    setDraft(value); drafts.current[key] = value;
  }
  async function uploadFiles(selectedFiles) {
    if (uploadingFile.current || !selected || readOnly || failed || sending || !client.uploadAttachment) return;
    const chat = selected, key = chatKey(chat), actor = sessionUser.current;
    if ((fileDrafts.current[key]?.length ?? 0) + selectedFiles.length > 5 || selectedFiles.some((file) => file.size === 0 || file.size > 50 * 1024 * 1024)) {
      setError("파일당 0바이트 초과 50MB 이하, 메시지당 최대 5개를 선택해 주세요."); return;
    }
    uploadingFile.current = true; setUploading(true); setError("");
    try {
      for (const file of selectedFiles) {
        const saved = await client.uploadAttachment(chat, file);
        if (!alive.current || actor !== sessionUser.current) return;
        fileDrafts.current[key] = [...(fileDrafts.current[key] ?? []), saved];
        if (viewing.current === key) setFiles(fileDrafts.current[key]);
      }
    } catch (e) { if (alive.current && viewing.current === key) setError(errorText(e)); }
    finally { uploadingFile.current = false; if (alive.current) setUploading(false); }
  }
  async function removeFile(id) {
    const chat = selected, key = chatKey(chat), actor = sessionUser.current;
    try {
      await client.removeAttachment(chat, id);
      if (!alive.current || actor !== sessionUser.current) return;
      fileDrafts.current[key] = (fileDrafts.current[key] ?? []).filter((file) => file.id !== id);
      if (viewing.current === key) setFiles(fileDrafts.current[key]);
    } catch (e) { if (alive.current && viewing.current === key) setError(errorText(e)); }
  }
  async function older() {
    const chat = selected, key = chatKey(selected), el = scroller.current, height = el?.scrollHeight ?? 0;
    setLoading(true);
    try {
      const result = await client.listMessages(chat, cursor);
      if (chatKey(active.current) !== key) return;
      setMessages((old) => merge(old, result.items)); setCursor(result.nextCursor);
      requestAnimationFrame(() => { if (chatKey(active.current) === key && el) el.scrollTop += el.scrollHeight - height; });
    } catch (e) { if (chatKey(active.current) === key) setError(errorText(e)); }
    finally { if (alive.current && chatKey(active.current) === key) setLoading(false); }
  }
  async function send(event, retry = false) {
    event?.preventDefault();
    if (busy.current || uploadingFile.current || loading || readOnly || !selected || (!retry && !draft.trim() && !files.length)) return;
    const chat = selected, key = chatKey(selected);
    const sendingUser = sessionUser.current;
    const payload = retry ? failed : { clientMessageId: crypto.randomUUID(), body: draft,
      ...(files.length ? { attachmentIds: files.map((file) => file.id) } : {}) };
    if (!payload) return;
    pending.current[key] = payload;
    busy.current = true; setSending(true); setError("");
    try {
      const message = await client.send(chat, payload);
      if (sessionUser.current !== sendingUser) return;
      delete pending.current[key];
      drafts.current[key] = "";
      fileDrafts.current[key] = [];
      if (alive.current && viewing.current === key && sessionUser.current === sendingUser) {
        setMessages((old) => merge(old, [message])); setDraft(""); setFailed(null); setFiles([]);
        requestAnimationFrame(() => { if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight; });
      }
    } catch (e) {
      if (alive.current && viewing.current === key && sessionUser.current === sendingUser) {
        setFailed(payload); setError(errorText(e)); if (e.code === "CHAT_READ_ONLY") setReadOnly(true);
      }
    } finally { busy.current = false; if (alive.current) setSending(false); }
  }
  async function moreChats() {
    setLoading(true);
    try {
      const result = await client.listChats(chatCursor);
      if (!alive.current) return;
      setChats((old) => [...new Map([...old, ...result.items].map((c) => [chatKey(c), c])).values()]);
      setChatCursor(result.nextCursor);
    } catch (e) { if (alive.current) setError(errorText(e)); }
    finally { if (alive.current) setLoading(false); }
  }
  function showMenu(event, chat, context = false) {
    event.preventDefault();
    menuReturn.current = event.currentTarget;
    const rect = event.currentTarget.getBoundingClientRect();
    setMenu({ chat, x: context && event.clientX ? event.clientX : rect.right - 180,
      y: context && event.clientY ? event.clientY : rect.bottom });
  }
  async function changeChat(chat, leave) {
    if (changingChat) return;
    const actor = sessionUser.current;
    setChangingChat(true); setError("");
    try {
      if (leave) await client.leaveChat(chat);
      else await client.pinChat(chat, !chat.pinnedAt);
      if (!alive.current || sessionUser.current !== actor) return;
      setMenu(null); setLeaveTarget(null);
      if (leave) {
        const key = chatKey(chat);
        delete drafts.current[key]; delete pending.current[key]; delete fileDrafts.current[key];
        setChats((old) => old.filter((item) => chatKey(item) !== key));
        if (viewing.current === key) { setSelected(null); setMessages([]); setFailed(null); setDraft(""); setFiles([]); }
        panel.current?.focus();
      }
      const result = await client.listChats();
      if (!alive.current || sessionUser.current !== actor) return;
      setChats(result.items); setChatCursor(result.nextCursor);
      await refreshUnread();
      if (!leave) menuReturn.current?.focus();
    } catch (e) { if (alive.current && sessionUser.current === actor) setError(errorText(e)); }
    finally { if (alive.current) setChangingChat(false); }
  }
  return <aside className={styles.widget} data-open={open} aria-label="PJOIN 채팅">
    {open && <section id="pjoin-chat" ref={panel} tabIndex={-1} role="dialog" aria-label="채팅" className={styles.panel}
      onKeyDown={(e) => { if (e.key === "Escape" && !leaveTarget) close(); }}>
      <header className={styles.header}>
        {selected && <button type="button" aria-label="대화 목록으로" onClick={() => { setSelected(null); setError(""); setLoading(true); }}>←</button>}
        {selected && <ChatAvatar user={selected.participant} />}
        <div><strong>{selected ? selected.participant.nickname : "메시지"}</strong><p>{selected ? selected.project.title : "PJOIN · 지원 및 프로젝트 문의"}</p></div>
        {selected && <button type="button" aria-label="채팅방 메뉴" aria-haspopup="menu" aria-expanded={Boolean(menu)}
          disabled={changingChat || sending || uploading} onClick={(event) => menu ? setMenu(null) : showMenu(event, selected)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>
        </button>}
        <button type="button" aria-label="채팅 닫기" onClick={close}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>
        </button>
      </header>
      {error && !leaveTarget && <p className={styles.error} role="alert">{error}</p>}
      {!user ? <div className={styles.empty}>로그인 후 채팅을 이용해 주세요.<button onClick={async () => {
        try {
          const current = await client.currentUser();
          if (sessionUser.current !== current.id) {
            setSelected(null); setChats([]); setMessages([]); setDraft(""); setFailed(null);
            drafts.current = {}; pending.current = {}; lastRead.current = {}; fileDrafts.current = {}; setFiles([]);
          }
          sessionUser.current = current.id; setLoading(true); setUser(current); setError("");
        } catch (e) { setError(e.status === 401 ? "" : errorText(e)); }
      }}>로그인 상태 다시 확인</button></div> : selected ? <>
        {closed && <p className={styles.closedNotice} role="status">{closed.by === user.id ? "종료된 채팅방입니다." : "상대방이 채팅을 종료했습니다."} 이전 기록은 확인할 수 있습니다.</p>}
        <div ref={scroller} className={styles.messages} onScroll={() => void markVisible()} aria-label="메시지 목록" aria-busy={loading}>
          {cursor && <button className={styles.more} onClick={older} disabled={loading}>이전 메시지 보기</button>}
          {!loading && !messages.length && <p className={styles.empty}>아직 메시지가 없습니다. 첫 인사를 건네보세요.</p>}
          {messages.map((m) => <article key={m.id} className={`${styles.message} ${m.senderId === user.id ? styles.mine : ""}`}>
            {m.senderId !== user.id && <span className={styles.senderIdentity}><ChatAvatar user={m.sender} small />{m.sender.nickname}</span>}<div className={styles.bubble}>
              {renderMessage ? renderMessage(m) : <MessageBody body={m.body} />}
              <MessageAttachments files={m.attachments} chat={selected} client={client} />
            </div>
            <div className={styles.meta}>
              {m.senderId === user.id
                ? renderMessageStatus ? renderMessageStatus(m) : <MessageStatus state={m.deliveryState ?? "sent"} unreadCount={m.unreadCount} recipientCount={m.recipientCount} />
                : <MessageStatus incoming state={m.readByMe === undefined ? "unknown" : m.readByMe ? "read" : "sent"} />}
              <time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}</time>
            </div>
          </article>)}
        </div>
        {failed && <div className={styles.retry}>전송하지 못한 메시지가 있습니다.<button disabled={sending || readOnly} onClick={() => send(null, true)}>같은 메시지 재시도</button></div>}
        <ChatComposer draft={draft} onChange={changeDraft} onSend={send} sending={sending} readOnly={readOnly}
          disabled={sending || uploading || readOnly || Boolean(failed)}
          sendDisabled={loading || sending || uploading || readOnly || Boolean(failed) || (!draft.trim() && !files.length)}
          onFiles={client.uploadAttachment ? uploadFiles : undefined} files={files} onRemoveFile={removeFile} uploading={uploading}
          ComposerTools={ComposerTools} applicationId={selected.applicationId} />
      </> : <div className={styles.list} aria-busy={loading}>
        {!loading && !chats.length && <p className={styles.empty}>{error ? "대화 목록을 불러오지 못했습니다." : "아직 대화가 없습니다."}</p>}
        {chats.map((chat) => <div className={styles.chatRow} key={chatKey(chat)}>
          <button className={styles.chat} onClick={() => choose(chat)} onContextMenu={(event) => showMenu(event, chat, true)}
            onKeyDown={(event) => { if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) showMenu(event, chat); }}>
          <ChatAvatar user={chat.participant} />
          <span><strong>{chat.participant.nickname}</strong>{chat.pinnedAt && <span className={styles.pin} aria-label="상단 고정됨">📌</span>}<small>{chat.project.title}</small><p>{chat.closedAt ? "종료된 채팅방" : chat.lastMessage?.body ?? "대화를 시작해 보세요"}</p></span>
          {chat.unreadCount > 0 && <span className={styles.badge} aria-label={`안 읽은 메시지 ${chat.unreadCount}개`}>{chat.unreadCount > 99 ? "99+" : chat.unreadCount}</span>}
          </button>
          <button className={styles.rowMenu} type="button" aria-label={`${chat.participant.nickname} 대화 메뉴`} aria-haspopup="menu"
            onClick={(event) => showMenu(event, chat)}>⋮</button>
        </div>)}
        {chatCursor && <button className={styles.more} disabled={loading} onClick={moreChats}>대화 더 보기</button>}
        {error && <button className={styles.more} onClick={() => { setOpen(false); requestAnimationFrame(() => setOpen(true)); }}>다시 시도</button>}
      </div>}
      {menu && <div ref={menuRef} role="menu" aria-label="채팅방 작업" className={styles.contextMenu}
        style={{ left: `clamp(8px, ${menu.x}px, calc(100vw - 196px))`, top: `clamp(8px, ${menu.y}px, calc(100dvh - 110px))` }}
        onKeyDown={(event) => {
          const buttons = [...menuRef.current.querySelectorAll("button")];
          const index = buttons.indexOf(document.activeElement);
          if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
            event.preventDefault();
            buttons[event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : (index + (event.key === "ArrowUp" ? -1 : 1) + buttons.length) % buttons.length]?.focus();
          }
          if (event.key === "Tab") setMenu(null);
        }}>
        {!selected && <button role="menuitem" disabled={changingChat} onClick={() => changeChat(menu.chat, false)}>{menu.chat.pinnedAt ? "상단 고정 해제" : "상단 고정"}</button>}
        <button role="menuitem" disabled={changingChat} onClick={() => { setLeaveTarget(menu.chat); setMenu(null); }}>채팅방 나가기</button>
      </div>}
      {leaveTarget && <div className={styles.confirmBackdrop}>
        <div ref={confirmRef} role="alertdialog" aria-modal="true" aria-labelledby="chat-leave-title" aria-describedby="chat-leave-description" className={styles.confirm}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !changingChat) { event.stopPropagation(); setLeaveTarget(null); menuReturn.current?.focus(); }
            if (event.key === "Tab") {
              const buttons = [...confirmRef.current.querySelectorAll("button:not(:disabled)")];
              event.preventDefault();
              const index = buttons.indexOf(document.activeElement);
              buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
            }
          }}>
          <h3 id="chat-leave-title">채팅방에서 나갈까요?</h3>
          <p id="chat-leave-description">내 목록에서 사라지며 다시 열 수 없습니다. 대화가 종료되어 상대방도 새 메시지를 보낼 수 없지만 이전 기록은 확인할 수 있습니다.</p>
          {error && <p role="alert">{error}</p>}
          <button disabled={changingChat} onClick={() => { setLeaveTarget(null); menuReturn.current?.focus(); }}>취소</button>
          <button disabled={changingChat} onClick={() => changeChat(leaveTarget, true)}>{changingChat ? "처리 중…" : "나가기"}</button>
        </div>
      </div>}
      {loading && <p className={styles.status} role="status">불러오는 중…</p>}
    </section>}
    <button ref={button} className={styles.launcher} aria-label={open ? "채팅 접기" : "채팅 열기"} aria-expanded={open} aria-controls={open ? "pjoin-chat" : undefined} onClick={toggleOpen}>
      <ChatIcon size={26} />
      {unread > 0 && <span className={styles.badge} aria-label={`안 읽은 메시지 ${unread}개`}>{unread > 99 ? "99+" : unread}</span>}
    </button>
  </aside>;
}
