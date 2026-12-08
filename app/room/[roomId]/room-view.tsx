"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
import { SettingsMenu } from "@/components/settings-menu";
import {
  appendHistory,
  rememberRoom,
  useBrowserState,
} from "@/lib/browser-storage";

type Members = { each: (callback: (member: { id: string }) => void) => void };
const configured = Boolean(
  process.env.NEXT_PUBLIC_PUSHER_KEY && process.env.NEXT_PUBLIC_PUSHER_CLUSTER,
);

const emptyMessages: Message[] = [];
const timeFormat = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function RoomView({ roomId, username }: { roomId: string; username: string }) {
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
  >(configured ? "connecting" : "offline");
  const connected = connectionState === "online";
  const [members, setMembers] = useState<string[]>([]);
  const [typing, setTyping] = useState<string[]>([]);
  const membersDialog = useRef<HTMLDialogElement>(null);
  const roomsDialog = useRef<HTMLDialogElement>(null);
  const shell = useRef<HTMLElement>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const channel = useRef<PresenceChannel | null>(null);
  const typingAt = useRef(0);
  const scroll = useRef<HTMLDivElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [showLatest, setShowLatest] = useState(false);
  const sendingRef = useRef(false);

  useEffect(() => {
    rememberRoom(username, roomId);
    if (!configured) return;
    const receiver = createImageReceiver();
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const client = new Pusher(process.env.NEXT_PUBLIC_PUSHER_KEY!, {
      cluster: process.env.NEXT_PUBLIC_PUSHER_CLUSTER!,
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
      setMembers(names);
      setConnectionState("online");
      setError("");
    });
    room.bind("pusher:subscription_error", ({ status }: { status: number }) => {
      setConnectionState("offline");
      if (status === 403) router.replace("/?error=taken");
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
      channel.current = null;
      room.unbind_all();
      client.unsubscribe(room.name);
      client.disconnect();
    };
  }, [roomId, username, router]);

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
          id: `${crypto.randomUUID()}.${data.startsWith("data:image/gif") ? "gif" : "webp"}`,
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
          <h2>Rooms</h2>
          <Link href="/" className="icon-button" aria-label="Join or create a room" title="Join or create a room">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <path d="M12 5v14M5 12h14" />
            </svg>
          </Link>
        </div>
        {renderRoomList()}
        <div className="sidebar-profile">
          <span className="avatar" aria-hidden="true">{username.charAt(0).toUpperCase()}</span>
          <strong>{username}</strong>
        </div>
      </aside>
      <section className="chat-main" aria-label={`Room ${roomId}`}>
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
            <SettingsMenu />
          </div>
        </header>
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
                <span className="room-tile" aria-hidden="true">#</span>
                <h2>No messages yet</h2>
                <p>Share <strong>#{roomId}</strong> to invite someone.</p>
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
                      <article className={`message${mine ? " mine" : ""}`}>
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
                <span className="typing-dots" aria-hidden="true">•••</span>{" "}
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
          {!configured && (
            <p className="offline-notice">Live chat is unavailable on this server.</p>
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
              placeholder={connected ? "Message…" : "Chat offline"}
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
                  channel.current &&
                  Date.now() - typingAt.current > 1000
                ) {
                  channel.current.trigger("client-typing", { user: username });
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
              >
                {sending ? "…" : (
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
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{connectionState === "connecting" ? "Connecting…" : "Member list unavailable."}</p>
          )}
        </div>
      </dialog>
    </main>
  );
}
