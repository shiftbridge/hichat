"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Pusher, { type PresenceChannel } from "pusher-js";
import { encodeImage } from "@/lib/encode-image";
import { createImageReceiver, type ImageChunk } from "@/lib/image-transfer";
import type { Message } from "@/types/chat";
import { MessageBubble } from "@/components/message-bubble";
import { GifPicker } from "@/components/gif-picker";
import type { ChatGif } from "@/lib/gifs";
import { EmojiPicker } from "@/components/emoji-picker";
import { BrandMark } from "@/components/brand-mark";
import { ChatIcon } from "@/components/chat-icon";
import { GroupCallStage } from "@/components/group-call-stage";
import { useGroupCall } from "@/lib/use-group-call";
import { clientId, connectLocalRoom } from "@/lib/room-client";
import { useVoiceCall } from "@/lib/use-voice-call";
import type { IncomingCallSignal } from "@/lib/local-chat";
import { SettingsMenu } from "@/components/settings-menu";
import {
  appendHistory,
  appendMessages,
  rememberRoom,
  useBrowserState,
} from "@/lib/browser-storage";

type Members = { each: (callback: (member: { id: string }) => void) => void };
const emptyMessages: Message[] = [];
const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function RoomView({ roomId, username, pusherConfig, openCall }: {
  roomId: string;
  username: string;
  pusherConfig: { key: string; cluster: string } | null;
  openCall: boolean;
}) {
  const pusherKey = pusherConfig?.key;
  const pusherCluster = pusherConfig?.cluster;
  const usePusher = Boolean(pusherConfig);
  const router = useRouter();
  const { histories, preferences, warning } = useBrowserState();
  const messages = Object.hasOwn(histories, roomId)
    ? histories[roomId]
    : emptyMessages;
  const [input, setInput] = useState("");
  const [gif, setGif] = useState<ChatGif | null>(null);
  const [attachment, setAttachment] = useState<{
    file: File;
    id: string;
    data: string;
  } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const messageInput = useRef<HTMLTextAreaElement>(null);
  const [preparing, setPreparing] = useState(false);
  const preparation = useRef(0);
  const [connectionState, setConnectionState] = useState<
    "connecting" | "online" | "offline"
  >("connecting");
  const connected = connectionState === "online";
  const [members, setMembers] = useState<string[]>([]);
  const [typing, setTyping] = useState<string[]>([]);
  const membersDialog = useRef<HTMLDialogElement>(null);
  const roomsDialog = useRef<HTMLDialogElement>(null);
  const shell = useRef<HTMLElement>(null);
  const inviteDialog = useRef<HTMLDialogElement>(null);
  const searchDialog = useRef<HTMLDialogElement>(null);
  const [inviteUrl, setInviteUrl] = useState("");
  const [inviteStatus, setInviteStatus] = useState("");
  const [callInvite, setCallInvite] = useState(false);
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLowerCase();
  const matches = normalizedQuery ? messages.filter((message) =>
    [message.text, message.user, message.image?.name, message.gif?.title]
      .some((value) => value?.toLowerCase().includes(normalizedQuery)),
  ).slice().reverse() : [];
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const channel = useRef<PresenceChannel | null>(null);
  const typingAt = useRef(0);
  const scroll = useRef<HTMLDivElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [showLatest, setShowLatest] = useState(false);
  const sendingRef = useRef(false);
  const local = useRef<ReturnType<typeof connectLocalRoom> | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const groupCall = useGroupCall(roomId, username, pusherConfig);
  const [callPanelOpen, setCallPanelOpen] = useState(openCall);
  const [callAnnouncement, setCallAnnouncement] = useState("");
  const callButton = useRef<HTMLButtonElement>(null);
  const callPanelVisible = usePusher && callPanelOpen;

  function openCallPanel() {
    setCallAnnouncement("");
    setCallPanelOpen(true);
    membersDialog.current?.close();
  }

  function returnToChat() {
    setCallPanelOpen(false);
    requestAnimationFrame(() => callButton.current?.focus());
  }
  const voice = useVoiceCall(audio, async (to, signal) => {
    if (!local.current) throw new Error("Voice chat is unavailable");
    await local.current.signal(to, signal);
  });
  const onVoiceUpdate = useEffectEvent((roster: string[], signals: IncomingCallSignal[]) => {
    voice.checkPresence(roster);
    signals.forEach(voice.receive);
  });
  const takenUrl = `/?error=taken&room=${encodeURIComponent(roomId)}${openCall ? "&call=1" : ""}`;

  useEffect(() => {
    if (usePusher) return;
    const session = connectLocalRoom(roomId, username, {
      onState: (state) => {
        setConnectionState(state);
        if (state === "online") rememberRoom(username, roomId);
        else setTyping([]);
      },
      onUpdate: (data) => {
        setMembers(data.members);
        setTyping(data.typing);
        appendMessages(roomId, data.messages);
        onVoiceUpdate(data.members, data.signals);
      },
      onTaken: () => router.replace(takenUrl),
    });
    local.current = session;
    return () => {
      session.close();
      local.current = null;
    };
  }, [roomId, username, usePusher, router, takenUrl]);

  useEffect(() => {
    if (!pusherKey || !pusherCluster) return;
    const receiver = createImageReceiver();
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    let announcementTimer: ReturnType<typeof setTimeout> | undefined;
    const client = new Pusher(pusherKey, {
      cluster: pusherCluster,
      forceTLS: true,
      channelAuthorization: {
        endpoint: "/api/pusher/auth",
        transport: "ajax",
        params: { username },
      },
    });
    const room = client.subscribe(`presence-room-${roomId}`) as PresenceChannel;
    channel.current = room;
    client.connection.bind(
      "state_change",
      ({ current }: { current: string }) => {
        if (current !== "connected") {
          setConnectionState(current === "connecting" ? "connecting" : "offline");
          setTyping([]);
        } else {
          setConnectionState("connecting");
        }
      },
    );
    room.bind("pusher:subscription_succeeded", (roster: Members) => {
      const names: string[] = [];
      roster.each((member) => names.push(member.id));
      rememberRoom(username, roomId);
      setMembers(names);
      setConnectionState("online");
      setError("");
    });
    room.bind("pusher:subscription_error", ({ status }: { status: number }) => {
      setConnectionState("offline");
      if (status === 403) router.replace(takenUrl);
      else
        setError(
          "Unable to join this room. Check your connection and try reloading.",
        );
    });
    room.bind("pusher:member_added", ({ id }: { id: string }) =>
      setMembers((prev) => (prev.includes(id) ? prev : [...prev, id])),
    );
    room.bind("pusher:member_removed", ({ id }: { id: string }) => {
      setMembers((prev) => prev.filter((name) => name !== id));
      setTyping((prev) => prev.filter((name) => name !== id));
    });
    room.bind("image-message-chunk", (chunk: ImageChunk) => {
      const message = receiver.receive(chunk);
      if (!message) return;
      if (message.room !== roomId) return;
      appendHistory(message);
      setTyping((prev) => prev.filter((name) => name !== message.user));
    });
    room.bind("new-message", (message: Message) => {
      if (message?.room !== roomId) return;
      appendHistory(message);
      setTyping((prev) => prev.filter((name) => name !== message.user));
    });
    room.bind("room-call-started", (data: { name?: string }) => {
      if (typeof data?.name !== "string" || !data.name.trim() || data.name.length > 15 || data.name === username) return;
      setCallAnnouncement(data.name);
      clearTimeout(announcementTimer);
      announcementTimer = setTimeout(() => setCallAnnouncement(""), 45_000);
    });
    room.bind("client-typing", (data: { user?: string }) => {
      const name = data.user;
      if (!name || name === username) return;
      setTyping((prev) => (prev.includes(name) ? prev : [...prev, name]));
      clearTimeout(timers.get(name));
      timers.set(
        name,
        setTimeout(() => {
          setTyping((prev) => prev.filter((n) => n !== name));
          timers.delete(name);
        }, 2500),
      );
    });
    return () => {
      receiver.clear();
      timers.forEach(clearTimeout);
      clearTimeout(announcementTimer);
      channel.current = null;
      room.unbind_all();
      client.unsubscribe(room.name);
      client.disconnect();
    };
  }, [roomId, username, router, takenUrl, pusherKey, pusherCluster]);

  useLayoutEffect(() => {
    const viewport = scroll.current;
    const content = feed.current;
    if (!viewport || !content) return;
    const keepAtBottom = () => {
      if (follow.current) viewport.scrollTop = viewport.scrollHeight;
    };
    keepAtBottom();
    const observer = new ResizeObserver(keepAtBottom);
    observer.observe(viewport);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const field = messageInput.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
  }, [input]);
  useEffect(() => {
    const viewport = window.visualViewport;
    const mobile = window.matchMedia(
      "(max-width: 760px), (max-width: 1024px) and (max-height: 500px) and (pointer: coarse)",
    );
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (mobile.matches && viewport && viewport.scale === 1) {
          shell.current?.style.setProperty(
            "--chat-height",
            `${viewport.height}px`,
          );
          shell.current?.style.setProperty(
            "--chat-top",
            `${viewport.offsetTop}px`,
          );
          if (follow.current && scroll.current)
            scroll.current.scrollTop = scroll.current.scrollHeight;
        } else {
          shell.current?.style.removeProperty("--chat-height");
          shell.current?.style.removeProperty("--chat-top");
        }
      });
    };
    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  async function selectImage(file?: File) {
    if (!file) return;
    if (
      !["image/png", "image/jpeg", "image/gif", "image/webp"].includes(
        file.type,
      )
    ) {
      setError("Choose a PNG, JPEG, GIF or WebP image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024 || !file.size) {
      setError("Choose an image smaller than 5 MB.");
      return;
    }
    const attempt = ++preparation.current;
    setPreparing(true);
    setError("");
    try {
      const data = await encodeImage(file);
      if (attempt === preparation.current) {
        setAttachment({
          file,
          id: `${clientId()}.${data.startsWith("data:image/gif") ? "gif" : "webp"}`,
          data,
        });
        setGif(null);
      }
    } catch (error) {
      if (attempt === preparation.current)
        setError(
          error instanceof Error
            ? error.message
            : "Unable to prepare this image.",
        );
    } finally {
      if (attempt === preparation.current) setPreparing(false);
    }
  }

  async function send(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (document.activeElement?.closest("dialog")) return;
    const draft = input;
    const text = draft.trim();
    const draftAttachment = attachment;
    const draftGif = gif;
    if (
      (!text && !draftAttachment && !draftGif) ||
      !connected ||
      preparing ||
      sendingRef.current
    )
      return;
    sendingRef.current = true;
    setSending(true);
    setError("");
    try {
      const image = draftAttachment
        ? {
            id: draftAttachment.id,
            name: draftAttachment.file.name.slice(0, 120),
            data: draftAttachment.data,
          }
        : undefined;
      const response = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          room: roomId,
          user: username,
          token: local.current?.token,
          text,
          image,
          ...(draftGif ? { gif: draftGif } : {}),
        }),
        signal: AbortSignal.timeout(60000),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(result?.error || "Unable to send your message.");
      setInput((current) => (current === draft ? "" : current));
      setAttachment((current) =>
        current === draftAttachment ? null : current,
      );
      setGif((current) => (current === draftGif ? null : current));
      follow.current = true;
      setShowLatest(false);
      if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
      if (typeof result?.id === "string" && typeof result.timestamp === "string") {
        appendHistory({
          id: result.id,
          timestamp: result.timestamp,
          room: roomId,
          user: username,
          text,
          ...(image ? { image } : {}),
          ...(draftGif ? { gif: draftGif } : {}),
        });
      }
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name === "TimeoutError"
          ? "Sending timed out. Check your connection and try again."
          : cause instanceof Error
          ? cause.message
          : "Unable to send. Please try again.",
      );
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  const rooms = [...new Set([roomId, ...preferences.rooms])];
  const status = connected
    ? `${members.length} online`
    : connectionState === "connecting"
      ? "Connecting…"
      : "Offline";

  function showInvite(forCall = false) {
    const url = new URL(`/room/${encodeURIComponent(roomId)}`, location.origin);
    if (forCall) url.searchParams.set("call", "1");
    setCallInvite(forCall);
    setInviteUrl(url.href);
    setInviteStatus("");
    inviteDialog.current?.showModal();
  }

  function renderRoomList() {
    return (
      <nav className="room-list" aria-label="Rooms">
        {rooms.map((name) => {
          const recent = histories[name]?.at(-1);
          const preview = recent?.text.trim() || (recent?.gif ? "GIF" : recent?.image ? "Image" : "");
          return (
            <Link
              className="room-list-item"
              key={name}
              href={`/room/${encodeURIComponent(name)}?username=${encodeURIComponent(username)}`}
              aria-current={name === roomId ? "page" : undefined}
              onClick={() => roomsDialog.current?.close()}
            >
              <span className="room-tile" aria-hidden="true">#</span>
              <span className="room-list-label">
                <strong>{name}</strong>
                {preview && <small>{preview}</small>}
              </span>
            </Link>
          );
        })}
      </nav>
    );
  }

  return (
    <main className="chat-shell" ref={shell}>
      <aside className="room-sidebar">
        <div className="sidebar-brand">
          <Link className="brand-icon" href="/" aria-label="HiChat home">
            <BrandMark />
          </Link>
          <span>HiChat</span>
        </div>
        <div className="room-list-heading">
          <h2>Conversations</h2>
          <Link href="/" className="icon-button" aria-label="Join or create a room" title="Join or create a room">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </Link>
        </div>
        {renderRoomList()}
        <div className="sidebar-profile">
          <span className="avatar" aria-hidden="true">{username.charAt(0).toUpperCase()}</span>
          <div><strong>{username}</strong><small>Your profile</small></div>
        </div>
      </aside>
      <section className="chat-main" data-call-expanded={callPanelVisible} aria-label={`Room ${roomId}`}>
        <header className="chat-header">
          <button
            type="button"
            className="icon-button mobile-rooms"
            onClick={() => roomsDialog.current?.showModal()}
            aria-label="View rooms"
            aria-haspopup="dialog"
            aria-controls="chat-rooms"
            title="Rooms"
          >
            <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="M9 5v14M5.75 9h.5m-.5 3h.5m-.5 3h.5" />
            </svg>
          </button>
          <span className="room-tile header-room-tile" aria-hidden="true">#</span>
          <div className="room-title">
            <h1>{roomId}</h1>
            <span className="connection-status" role="status">
              <i className={`status-dot ${connectionState}`} />
              {status}
            </span>
          </div>
          <div className="header-actions">
            {usePusher && (
              <button
                ref={callButton} type="button" className="icon-button room-call-toggle"
                aria-label="Room call" title="Room call" aria-controls="room-call-stage"
                aria-pressed={callPanelVisible} onClick={callPanelVisible ? returnToChat : openCallPanel}
              >
                <ChatIcon name="video" />
              </button>
            )}
            <button type="button" className="icon-button" title="Search messages" aria-label="Search messages" aria-haspopup="dialog" onClick={() => searchDialog.current?.showModal()}>
              <ChatIcon name="search" />
            </button>
            <button
              type="button"
              className="icon-button member-toggle"
              onClick={() => membersDialog.current?.showModal()}
              aria-haspopup="dialog"
              aria-label="View room members"
              aria-controls="room-members"
              title="Members"
            >
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M17 4.13a4 4 0 0 1 0 7.75" />
                <circle cx="9" cy="8" r="4" />
              </svg>
            </button>
            <button type="button" className="invite-button" onClick={() => showInvite()} aria-label="Invite to room" title="Invite to room" aria-haspopup="dialog">
              <ChatIcon name="invite" size={19} />
              <span>Invite</span>
            </button>
            <SettingsMenu />
          </div>
        </header>
        {usePusher && (
          <GroupCallStage
            call={groupCall} room={roomId} name={username} visible={callPanelVisible} online={connected}
            onChat={returnToChat} onOpen={openCallPanel} onInvite={() => showInvite(true)}
          />
        )}
        {callAnnouncement && !callPanelVisible && !groupCall.view && (
          <div className="call-strip active-call-strip">
            <span className="call-icon"><ChatIcon name="video" size={18} /></span>
            <div className="call-description" role="status"><strong>{callAnnouncement} started a room call</strong></div>
            <button type="button" className="subtle" onClick={openCallPanel}>Open call</button>
            <button type="button" className="icon-button" aria-label="Dismiss room call announcement" onClick={() => setCallAnnouncement("")}><ChatIcon name="close" size={16} /></button>
          </div>
        )}
        <audio ref={audio} autoPlay aria-hidden="true" hidden />
        {voice.call && (
          <div className="call-strip" data-call-phase={voice.call.phase}>
            <span className="call-icon"><ChatIcon name="phone" size={18} /></span>
            <div className="call-description" role="status">
              <strong>{voice.call.name}</strong>
              <span>{{
                incoming: "Incoming voice call",
                dialing: "Calling…",
                connecting: "Connecting audio…",
                active: voice.call.muted ? "Microphone muted" : "Voice call in progress",
              }[voice.call.phase]}</span>
            </div>
            {voice.needsPlayback && <button type="button" className="subtle" onClick={() => void voice.playAudio()}>Play audio</button>}
            {voice.call.phase === "incoming" && <button type="button" className="primary" onClick={voice.accept}>Accept</button>}
            {voice.call.phase === "active" && <button type="button" className="subtle" onClick={voice.mute}>{voice.call.muted ? "Unmute" : "Mute"}</button>}
            <button type="button" className="call-end" onClick={voice.hangUp}>{voice.call.phase === "incoming" ? "Decline" : "End call"}</button>
          </div>
        )}
        {voice.notice && (
          <div className="call-strip call-notice">
            <span role="status">{voice.notice}</span>
            <button type="button" className="icon-button" aria-label="Dismiss call notice" onClick={voice.dismiss}><ChatIcon name="close" size={16} /></button>
          </div>
        )}
        <div
          className="message-scroll"
          ref={scroll}
          onScroll={(event) => {
            const view = event.currentTarget;
            follow.current = view.scrollHeight - view.scrollTop - view.clientHeight < 80;
            setShowLatest(!follow.current);
          }}
        >
          <div className="message-feed" ref={feed}>
            {messages.length === 0 ? (
              <div className="room-empty">
                <span className="empty-icon"><ChatIcon name="chat" size={28} /></span>
                <h2>Start the conversation</h2>
                <p>Send the first message in <strong>#{roomId}</strong> or invite someone to join.</p>
                <button type="button" className="subtle empty-invite" onClick={() => showInvite()}><ChatIcon name="invite" size={17} /> Invite to room</button>
              </div>
            ) : (
              <div className="message-list">
                {messages.map((message, index) => {
                  const previous = messages[index - 1];
                  const date = new Date(message.timestamp);
                  const validDate = !Number.isNaN(date.getTime());
                  const previousDate = previous ? new Date(previous.timestamp) : null;
                  const sameDay =
                    validDate && date.toDateString() === previousDate?.toDateString();
                  const gap = previousDate
                    ? date.getTime() - previousDate.getTime()
                    : Infinity;
                  const grouped =
                    sameDay && previous?.user === message.user && gap >= 0 && gap < 300_000;
                  const mine = message.user === username;
                  return (
                    <div className={`message-entry${grouped ? " grouped" : ""}`} key={message.id}>
                      {validDate && !sameDay && (
                        <div className="message-day">{dateFormat.format(date)}</div>
                      )}
                      <article id={`message-${message.id}`} tabIndex={-1} className={`message${mine ? " mine" : ""}`}>
                        {!mine && !grouped && (
                          <span className="avatar message-avatar" aria-hidden="true">
                            {message.user.charAt(0).toUpperCase()}
                          </span>
                        )}
                        <div className="message-content">
                          <div className={grouped ? "sr-only" : "message-meta"}>
                            <span className={mine ? "sr-only" : undefined}>
                              {mine ? "You" : message.user}
                            </span>
                            <time dateTime={validDate ? date.toISOString() : undefined}>
                              {validDate ? timeFormat.format(date) : message.timestamp}
                            </time>
                          </div>
                          <MessageBubble message={message} />
                        </div>
                      </article>
                    </div>
                  );
                })}
              </div>
            )}
            {typing.length > 0 && (
              <div className="typing" role="status">
                <span className="typing-dots" aria-hidden="true"><i /><i /><i /></span>{" "}
                {typing.join(", ")} {typing.length === 1 ? "is" : "are"} typing…
              </div>
            )}
          </div>
        </div>
        <div className="composer-wrap">
          {showLatest && (
            <button
              type="button"
              className="subtle jump-latest"
              onClick={() => {
                follow.current = true;
                setShowLatest(false);
                if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
              }}
            >
              Jump to latest <span aria-hidden="true">↓</span>
            </button>
          )}
          {connectionState === "offline" && !error && (
            <p className="offline-notice" role="status">Connection lost. Reconnecting…</p>
          )}
          {(error || warning) && (
            <div className="alert" role="alert">
              {error || warning}
            </div>
          )}
          {gif && (
            <div className="attachment-preview">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={gif.preview} alt={gif.title} />
              <div>
                <strong>{gif.title}</strong>
                <small>GIF · {gif.provider.toUpperCase()}</small>
              </div>
              <button
                type="button"
                className="subtle"
                disabled={sending}
                aria-label="Remove GIF"
                onClick={() => setGif(null)}
              >
                ×
              </button>
            </div>
          )}
          {attachment && (
            <div className="attachment-preview">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={attachment.data} alt="Selected attachment preview" />
              <div>
                <strong>{attachment.file.name}</strong>
                <small>
                  {sending
                    ? "Sending image…"
                    : `${Math.round((attachment.data.length * 0.75) / 1024)} KB`}
                </small>
              </div>
              <button
                type="button"
                className="subtle"
                disabled={sending || preparing}
                aria-label="Remove image"
                onClick={() => {
                  setAttachment(null);
                }}
              >
                ×
              </button>
            </div>
          )}
          <form className="composer" onSubmit={send}>
            <input
              className="image-file-input"
              ref={fileInput}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              aria-label="Choose an image"
              tabIndex={-1}
              disabled={sending || preparing}
              onChange={(event) => {
                selectImage(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            <textarea
              ref={messageInput}
              aria-label={`Message ${roomId}`}
              placeholder={`Message #${roomId}`}
              value={input}
              rows={1}
              enterKeyHint="send"
              onKeyDown={(event) => {
                if (
                  event.key !== "Enter" ||
                  event.shiftKey ||
                  event.nativeEvent.isComposing
                ) return;
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }}
              autoComplete="off"
              maxLength={2000}
              onChange={(event) => {
                setInput(event.target.value);
                if (
                  connected &&
                  event.target.value.trim() &&
                  Date.now() - typingAt.current > 1000
                ) {
                  local.current?.typing();
                  channel.current?.trigger("client-typing", { user: username });
                  typingAt.current = Date.now();
                }
              }}
            />
            <div className="composer-tools">
              <button
                type="button"
                className="attach-button"
                aria-label="Attach image"
                title="Attach image (up to 5 MB)"
                disabled={sending || preparing || !connected}
                onClick={() => fileInput.current?.click()}
              >
                <svg
                  width="21"
                  height="21"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  aria-hidden="true"
                >
                  <rect x="3" y="3" width="18" height="18" rx="4" />
                  <circle cx="8" cy="8" r="1.5" />
                  <path d="m3 17 5-5 4 4 4-6 5 7" />
                </svg>
              </button>
              <GifPicker
                disabled={sending || preparing || !connected}
                onSelect={(selected) => {
                  setAttachment(null);
                  setGif(selected);
                }}
              />
              <EmojiPicker
                onInsert={(emoji) => {
                  const field = messageInput.current;
                  const start = field?.selectionStart ?? input.length;
                  const end = field?.selectionEnd ?? start;
                  const next = input.slice(0, start) + emoji + input.slice(end);
                  if (next.length > 2000) {
                    setError("Messages can contain up to 2,000 characters.");
                    return;
                  }
                  setInput(next);
                  requestAnimationFrame(() => {
                    field?.focus();
                    field?.setSelectionRange(
                      start + emoji.length,
                      start + emoji.length,
                    );
                  });
                }}
              />
              <button
                className="primary"
                disabled={
                  (!input.trim() && !attachment && !gif) ||
                  !connected ||
                  sending ||
                  preparing
                }
                aria-label="Send message"
                aria-busy={sending}
              >
                {sending ? <span className="activity-spinner" aria-hidden="true" /> : (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M12 19V5m-6 6 6-6 6 6" />
                  </svg>
                )}
              </button>
            </div>
          </form>
          {(preparing || input.length >= 1800) && (
            <div className="composer-caption">
              <span>{preparing ? "Preparing image…" : ""}</span>
              <span>
                {input.length >= 1800 ? `${input.length}/2000` : ""}
              </span>
            </div>
          )}
        </div>
      </section>
      <dialog
        id="chat-rooms"
        className="room-drawer rooms-drawer"
        ref={roomsDialog}
        aria-label="Rooms"
        onClick={(event) => {
          if (event.target === event.currentTarget) roomsDialog.current?.close();
        }}
      >
        <div className="drawer-content">
          <div className="drawer-heading">
            <h2>Rooms</h2>
            <button type="button" className="icon-button" aria-label="Close rooms" onClick={() => roomsDialog.current?.close()}>×</button>
          </div>
          {renderRoomList()}
          <Link className="subtle drawer-link" href="/">Join or create a room</Link>
        </div>
      </dialog>
      <dialog
        id="room-members"
        className="room-drawer"
        ref={membersDialog}
        aria-label="Room members"
        onClick={(event) => {
          if (event.target === event.currentTarget) membersDialog.current?.close();
        }}
      >
        <div className="drawer-content">
          <div className="drawer-heading">
            <h2>Members</h2>
            <button type="button" className="icon-button" aria-label="Close members" onClick={() => membersDialog.current?.close()}>×</button>
          </div>
          {connected ? (
            <ul className="roster">
              {members.map((name) => (
                <li className="member" key={name}>
                  <span className="avatar" aria-hidden="true">{name.charAt(0).toUpperCase()}</span>
                  <div>
                    <strong>{name}</strong>
                    {name === username && <small>You</small>}
                  </div>
                  {!usePusher && name !== username && (
                    <button
                      type="button"
                      className="icon-button member-call"
                      disabled={Boolean(voice.call)}
                      aria-label={`Call ${name}`}
                      title={`Call ${name}`}
                      onClick={() => {
                        membersDialog.current?.close();
                        if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
                          setError("Voice calls need HTTPS or localhost and a WebRTC-compatible browser.");
                          return;
                        }
                        voice.dial(name);
                      }}
                    >
                      <ChatIcon name="phone" size={17} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{connectionState === "connecting" ? "Connecting…" : "Member list unavailable."}</p>
          )}
          {usePusher && (
            <button type="button" className="subtle drawer-link" onClick={openCallPanel}>
              Open room call
            </button>
          )}
        </div>
      </dialog>
      <dialog className="chat-dialog" ref={inviteDialog} aria-labelledby="invite-heading" onClick={(event) => {
        if (event.target === event.currentTarget) inviteDialog.current?.close();
      }}>
        <div className="chat-dialog-content">
          <div className="drawer-heading">
            <h2 id="invite-heading">{callInvite ? "Invite to the room call" : `Invite to #${roomId}`}</h2>
            <button type="button" className="icon-button" aria-label="Close invite" onClick={() => inviteDialog.current?.close()}><ChatIcon name="close" /></button>
          </div>
          <p>{callInvite ? "This link opens the call setup for anyone joining the room." : "Anyone with the link can join using their own display name."}</p>
          <label className="sr-only" htmlFor="invite-link">Room invite link</label>
          <div className="invite-copy">
            <input id="invite-link" readOnly value={inviteUrl} onFocus={(event) => event.currentTarget.select()} />
            <button type="button" className="primary" onClick={async () => {
              try {
                await navigator.clipboard.writeText(inviteUrl);
                setInviteStatus("Link copied.");
              } catch {
                document.getElementById("invite-link")?.focus();
                setInviteStatus("Select and copy the link above.");
              }
            }}>Copy link</button>
          </div>
          <div className="invite-status" role="status">{inviteStatus}</div>
        </div>
      </dialog>
      <dialog className="chat-dialog" ref={searchDialog} aria-labelledby="search-heading" onClick={(event) => {
        if (event.target === event.currentTarget) searchDialog.current?.close();
      }}>
        <div className="chat-dialog-content">
          <div className="drawer-heading">
            <h2 id="search-heading">Search #{roomId}</h2>
            <button type="button" className="icon-button" aria-label="Close search" onClick={() => searchDialog.current?.close()}><ChatIcon name="close" /></button>
          </div>
          <input autoFocus type="search" aria-label="Search saved messages" placeholder="Message, sender, or attachment" value={query} onChange={(event) => setQuery(event.target.value)} />
          <p role="status">{normalizedQuery ? `${matches.length} ${matches.length === 1 ? "match" : "matches"}` : "Search messages saved in this browser."}</p>
          <ul className="message-results">
            {matches.map((message) => (
              <li key={message.id}>
                <button type="button" onClick={() => {
                  searchDialog.current?.close();
                  const target = document.getElementById(`message-${message.id}`);
                  target?.scrollIntoView({ block: "center" });
                  target?.focus({ preventScroll: true });
                }}>
                  <strong>{message.user}</strong>
                  <span>{message.text || message.image?.name || message.gif?.title || "Attachment"}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </dialog>
    </main>
  );
}
