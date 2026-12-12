"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { chatClient } from "./client.js";
import { OPEN_SUPPORT_CHAT, resolveSupportChat } from "./open-chat.js";
import { fetchMessageUpdates } from "./message-sync.js";

import ChatComposer from "./chat-composer.jsx";
import MessageStatus from "./message-status.jsx";
import ChatAvatar from "./chat-avatar.jsx";
import MessageBody from "./message-body.jsx";
import MessageAttachments from "./message-attachments.jsx";
import styles from "./chat-widget.module.css";

function merge(previous, incoming) {
  return [...new Map([...previous, ...incoming].map((item) => [item.id, item])).values()]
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
  const fileDrafts = useRef({}), uploadingFile = useRef(false);
  const userId = user?.id;
  const button = useRef(null), panel = useRef(null), scroller = useRef(null);
  const drafts = useRef({}), alive = useRef(true), active = useRef(null), busy = useRef(false);
  const lastRead = useRef({}), readBusy = useRef(false);
  const sessionUser = useRef(null), pending = useRef({});
  const viewing = useRef(null);
  const opening = useRef(0), returnFocus = useRef(null);
  const messageSync = useRef(null);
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
    let cancelled = false;
    async function check() {
      try {
        const current = await client.currentUser();
        if (cancelled) return;
        if (sessionUser.current !== current.id) {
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
      client.listChats().then((result) => {
        if (!cancelled) { setChats(result.items); setChatCursor(result.nextCursor); }
      }).catch((e) => { if (!cancelled) setError(errorText(e)); })
        .finally(() => { if (!cancelled) setLoading(false); });
      return () => { cancelled = true; };
    }
    const chat = selected;
    let fetching = false;
    let anchorId = null;
    const sync = {};
    async function load(initial = false) {
      if (fetching) return;
      fetching = true;
      messageSync.current = sync;
      try {
        const result = initial ? await client.listMessages(chat)
          : await fetchMessageUpdates(client, chat, { anchorId, isCancelled: () => cancelled });
        if (cancelled || !result) return;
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
      } catch (e) { if (!cancelled) setError(errorText(e)); }
      finally {
        fetching = false;
        if (messageSync.current === sync) messageSync.current = null;
        if (!cancelled) setLoading(false);
      }
    }
    void load(true);
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 5000);
    return () => {
      cancelled = true; clearInterval(timer);
      if (messageSync.current === sync) messageSync.current = null;
    };
  }, [client, open, userId, selected]);
  const markVisible = useCallback(async () => {
    const el = scroller.current, app = active.current, latest = messages.at(-1);
    if (!app || !latest || loading || messageSync.current || readBusy.current || document.visibilityState !== "visible" ||
        !document.hasFocus() || !el || el.scrollHeight - el.scrollTop - el.clientHeight > 8 ||
        lastRead.current[chatKey(app)] === latest.id) return;
    readBusy.current = true;
    try {
      await client.read(app, latest.id);
      lastRead.current[chatKey(app)] = latest.id;
      await refreshUnread();
    } catch (e) { if (alive.current && chatKey(active.current) === chatKey(app)) setError(`읽음 저장 실패: ${errorText(e)}`); }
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
    setFailed(pending.current[key] ?? null); setReadOnly(false); setError(""); setLoading(true);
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
  return <aside className={styles.widget} data-open={open} aria-label="PJOIN 채팅">
    {open && <section id="pjoin-chat" ref={panel} tabIndex={-1} role="dialog" aria-label="채팅" className={styles.panel}
      onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
      <header className={styles.header}>
        {selected && <button type="button" aria-label="대화 목록으로" onClick={() => { setSelected(null); setError(""); setLoading(true); }}>←</button>}
        {selected && <ChatAvatar user={selected.participant} />}
        <div><strong>{selected ? selected.participant.nickname : "메시지"}</strong><p>{selected ? selected.project.title : "PJOIN · 지원 및 프로젝트 문의"}</p></div>
        <button type="button" aria-label="채팅 닫기" onClick={close}>×</button>
      </header>
      {error && <p className={styles.error} role="alert">{error}</p>}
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
        <p className={styles.application}>{selected.kind === "inquiry" ? "프로젝트 문의" : `지원 ID · ${selected.applicationId}`}</p>
        <div ref={scroller} className={styles.messages} onScroll={() => void markVisible()} aria-label="메시지 목록" aria-busy={loading}>
          {cursor && <button className={styles.more} onClick={older} disabled={loading}>이전 메시지 보기</button>}
          {!loading && !messages.length && <p className={styles.empty}>아직 메시지가 없습니다. 첫 인사를 건네보세요.</p>}
          {messages.map((m) => <article key={m.id} className={`${styles.message} ${m.senderId === user.id ? styles.mine : ""}`}>
            <span className={styles.senderIdentity}><ChatAvatar user={m.sender} small />{m.sender.nickname}</span><div className={styles.bubble}>
              {renderMessage ? renderMessage(m) : <MessageBody body={m.body} />}
              <MessageAttachments files={m.attachments} chat={selected} client={client} />
            </div>
            <div className={styles.meta}>
              <time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}</time>
              {m.senderId === user.id && (renderMessageStatus ? renderMessageStatus(m) : <MessageStatus state={m.deliveryState ?? "sent"} unreadCount={m.unreadCount} recipientCount={m.recipientCount} />)}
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
        {chats.map((chat) => <button key={chatKey(chat)} className={styles.chat} onClick={() => choose(chat)}>
          <ChatAvatar user={chat.participant} />
          <span><strong>{chat.participant.nickname}</strong><small>{chat.project.title}</small><p>{chat.lastMessage?.body ?? "대화를 시작해 보세요"}</p></span>
          {chat.unreadCount > 0 && <span className={styles.badge} aria-label={`안 읽은 메시지 ${chat.unreadCount}개`}>{chat.unreadCount > 99 ? "99+" : chat.unreadCount}</span>}
        </button>)}
        {chatCursor && <button className={styles.more} disabled={loading} onClick={moreChats}>대화 더 보기</button>}
        {error && <button className={styles.more} onClick={() => { setOpen(false); requestAnimationFrame(() => setOpen(true)); }}>다시 시도</button>}
      </div>}
      {loading && <p className={styles.status} role="status">불러오는 중…</p>}
    </section>}
    <button ref={button} className={styles.launcher} aria-label={open ? "채팅 접기" : "채팅 열기"} aria-expanded={open} aria-controls={open ? "pjoin-chat" : undefined} onClick={toggleOpen}>
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 11a8 8 0 0 1-8 8H5l-4 3V11a10 10 0 0 1 19 0Z" stroke="currentColor" strokeWidth="1.8"/><path d="M7 10h8M7 14h5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/></svg>
      {unread > 0 && <span className={styles.badge} aria-label={`안 읽은 메시지 ${unread}개`}>{unread > 99 ? "99+" : unread}</span>}
    </button>
  </aside>;
}
