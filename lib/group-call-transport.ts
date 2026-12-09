import Pusher, { type PresenceChannel } from "pusher-js";
import {
  CALL_CAPACITY, callInbox, callPresence, validCallDescription, validCallId,
  type CallDescription, type GroupCallSignal,
} from "@/lib/group-call-protocol";

type Member = { id: string; info: { name: string } };

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function callIdentity() {
  const inboxSecret = hex(crypto.getRandomValues(new Uint8Array(32)));
  const id = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(inboxSecret))));
  return { id, inboxSecret };
}

export function connectGroupCall({
  room, name, key, cluster, identity, onJoined, onAdd, onRemove, onSignal, onError,
}: {
  room: string;
  name: string;
  key: string;
  cluster: string;
  identity: Awaited<ReturnType<typeof callIdentity>>;
  onJoined: (members: Member[], iceServers: RTCIceServer[]) => void;
  onAdd: (member: Member) => void;
  onRemove: (id: string) => void;
  onSignal: (signal: GroupCallSignal) => void;
  onError: (message: string) => void;
}) {
  const inbox = callInbox(room, identity.id);
  const controller = new AbortController();
  let auth = "";
  let iceServers: RTCIceServer[] = [];
  let stopped = false;
  let joined = false;
  let authError = "";

  async function post(fields: object) {
    const response = await fetch("/api/calls", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room, token: auth, ...fields }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
    });
    if (response.status === 204) return null;
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Call signaling is unavailable.");
    return result;
  }

  const client = new Pusher(key, {
    cluster,
    forceTLS: true,
    channelAuthorization: {
      customHandler({ socketId: socket, channelName: channel }, callback) {
        const fields = channel === inbox
          ? { action: "inbox", socket, channel, inboxSecret: identity.inboxSecret, name }
          : { action: "presence", socket, channel };
        void post(fields).then((result) => {
          if (stopped) return;
          if (result.token) {
            auth = result.token;
            iceServers = result.iceServers;
          }
          callback(null, { auth: result.auth, channel_data: result.channel_data });
        }, (error: Error) => {
          if (stopped) return;
          authError = error.message;
          callback(error, null);
        });
      },
    },
  });

  const privateChannel = client.subscribe(inbox);
  const joinTimer = setTimeout(() => onError("Joining the room call timed out. Try again."), 16000);
  const failSubscription = () => onError(authError || "Unable to join this room call.");
  privateChannel.bind("pusher:subscription_error", failSubscription);
  privateChannel.bind("call-signal", (signal: GroupCallSignal) => {
    if (validCallId(signal?.from) && validCallDescription(signal.description)) onSignal(signal);
  });
  privateChannel.bind("pusher:subscription_succeeded", () => {
    if (stopped) return;
    const presence = client.subscribe(callPresence(room)) as PresenceChannel;
    presence.bind("pusher:subscription_error", failSubscription);
    presence.bind("pusher:subscription_succeeded", (roster: { each: (visit: (member: Member) => void) => void }) => {
      clearTimeout(joinTimer);
      const members: Member[] = [];
      roster.each((member) => members.push(member));
      if (members.length > CALL_CAPACITY) {
        onError(`This call is full (${CALL_CAPACITY} participants).`);
        return;
      }
      joined = true;
      onJoined(members.filter((member) => member.id !== identity.id), iceServers);
      if (members.length === 1) void post({ action: "announce" }).catch(() => {});
    });
    presence.bind("pusher:member_added", onAdd);
    presence.bind("pusher:member_removed", (member: Member) => onRemove(member.id));
  });

  client.connection.bind("state_change", ({ current }: { current: string }) => {
    if (joined && !stopped && current !== "connected") onError("The call disconnected. Rejoin to reconnect.");
  });

  return {
    async signal(to: string, description: CallDescription) {
      await post({ action: "signal", to, description });
    },
    close() {
      stopped = true;
      clearTimeout(joinTimer);
      controller.abort();
      client.disconnect();
    },
  };
}
