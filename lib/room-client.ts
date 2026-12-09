import type { CallSignal, IncomingCallSignal } from "@/lib/local-chat";
import type { Message } from "@/types/chat";

export function clientId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return [...crypto.getRandomValues(new Uint8Array(16))]
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")
    .replace(/^(........)(....)(....)(....)/, "$1-$2-$3-$4-");
}

export function connectLocalRoom(room: string, name: string, handlers: {
  onState: (state: "connecting" | "online" | "offline") => void;
  onUpdate: (data: {
    members: string[];
    typing: string[];
    messages: Message[];
    signals: IncomingCallSignal[];
  }) => void;
  onTaken: () => void;
}) {
  const token = clientId();
  const controller = new AbortController();
  let joined = false;
  let cursor = 0;
  let conflicts = 0;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout>;
  function request(action: string, fields = {}, keepalive = false) {
    return fetch("/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room, token, action, ...fields }),
      keepalive,
      signal: keepalive ? undefined : AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
    });
  }
  async function poll() {
    if (stopped) return;
    let delay = 850;
    try {
      if (!joined) {
        const response = await request("join", { name });
        if (response.status === 409 && ++conflicts >= 3) {
          handlers.onTaken();
          return;
        }
        if (!response.ok) throw new Error("Unable to join");
        joined = true;
        cursor = 0;
        conflicts = 0;
      }
      const response = await request("sync", { cursor });
      if (response.status === 401) joined = false;
      if (!response.ok) throw new Error("Unable to sync");
      const data = await response.json();
      if (!stopped) {
        cursor = data.cursor;
        handlers.onUpdate(data);
        handlers.onState("online");
      }
    } catch {
      if (!stopped) handlers.onState("offline");
      delay = 1500;
    } finally {
      if (!stopped && conflicts < 3) timer = setTimeout(poll, delay);
    }
  }
  function leave() {
    if (joined) void request("leave", {}, true).catch(() => {});
    joined = false;
  }
  window.addEventListener("pagehide", leave);
  timer = setTimeout(poll, 0);
  return {
    token,
    typing: () => void request("typing").catch(() => {}),
    async signal(to: string, signal: CallSignal) {
      const response = await request("call", { to, signal });
      if (!response.ok) throw new Error("Call signaling failed");
    },
    close() {
      stopped = true;
      clearTimeout(timer);
      controller.abort();
      window.removeEventListener("pagehide", leave);
      leave();
    },
  };
}
