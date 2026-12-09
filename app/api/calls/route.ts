import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { getPusher, validRoom, validUser } from "@/lib/chat";
import {
  CALL_CAPACITY, callInbox, callPresence, validCallDescription, validCallId,
} from "@/lib/group-call-protocol";

const SESSION_SECONDS = 8 * 60 * 60;
const validSocket = (value: unknown): value is string =>
  typeof value === "string" && /^\d{1,20}\.\d{1,20}$/.test(value);

type CallSession = {
  room: string;
  id: string;
  name: string;
  socket: string;
  expires: number;
};

function signSession(session: CallSession, secret: string) {
  const payload = Buffer.from(JSON.stringify(session)).toString("base64url");
  const signature = createHmac("sha256", secret).update(`hichat-call:${payload}`).digest("base64url");
  return `${payload}.${signature}`;
}

function readSession(token: unknown, secret: string): CallSession | null {
  if (typeof token !== "string" || token.length > 500) return null;
  const match = token.match(/^([\w-]+)\.([\w-]{43})$/);
  if (!match) return null;
  const [, payload, signature] = match;
  const expected = createHmac("sha256", secret).update(`hichat-call:${payload}`).digest("base64url");
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  const session: CallSession = JSON.parse(Buffer.from(payload, "base64url").toString());
  if (session.expires <= Date.now() / 1000) return null;
  return session;
}

function iceServers(session: CallSession): RTCIceServer[] {
  const stun = (process.env.CALL_STUN_URLS ?? "stun:stun.l.google.com:19302")
    .split(",").map((url) => url.trim()).filter((url) => /^stuns?:[^\s/]+$/.test(url));
  const turn = (process.env.CALL_TURN_URLS ?? "")
    .split(",").map((url) => url.trim()).filter((url) => /^turns?:[^\s/]+$/.test(url));
  const servers: RTCIceServer[] = stun.length ? [{ urls: stun }] : [];
  const secret = process.env.CALL_TURN_SECRET;
  if (secret && turn.length) {
    const username = `${session.expires}:${session.id}`;
    servers.push({
      urls: turn,
      username,
      credential: createHmac("sha1", secret).update(username).digest("base64"),
    });
  }
  return servers;
}

function reply(data: object, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return reply({ error: "Expected a JSON call request." }, 415);
  }
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || !validRoom(body.room)) return reply({ error: "Invalid call room." }, 400);
  const { room } = body;
  const secret = process.env.PUSHER_SECRET;
  const pusher = getPusher();
  if (!secret || !pusher) return reply({ error: "Room calls need a configured Pusher connection." }, 503);

  try {
    if (body.action === "inbox") {
      if (!validSocket(body.socket) || !validUser(body.name) || !validCallId(body.inboxSecret)) {
        return reply({ error: "Invalid call identity." }, 400);
      }
      const id = createHash("sha256").update(body.inboxSecret).digest("hex");
      const channel = callInbox(room, id);
      if (body.channel !== channel) return reply({ error: "Invalid call inbox." }, 403);
      const session: CallSession = {
        room, id, name: body.name.trim(), socket: body.socket,
        expires: Math.floor(Date.now() / 1000) + SESSION_SECONDS,
      };
      return reply({
        ...pusher.authorizeChannel(session.socket, channel),
        token: signSession(session, secret),
        iceServers: iceServers(session),
      });
    }

    const session = readSession(body.token, secret);
    if (!session || session.room !== room) return reply({ error: "The call session expired. Rejoin the call." }, 403);
    if (body.action === "presence") {
      const channel = callPresence(room);
      if (body.socket !== session.socket || body.channel !== channel) return reply({ error: "Invalid call channel." }, 403);
      const info = await pusher.get({ path: `/channels/${channel}`, params: { info: "user_count" } });
      if (!info.ok) return reply({ error: "Unable to check the call capacity." }, 502);
      const { user_count: count } = await info.json();
      if (count >= CALL_CAPACITY) return reply({ error: `This call is full (${CALL_CAPACITY} participants).` }, 409);
      return reply(pusher.authorizeChannel(session.socket, channel, {
        user_id: session.id, user_info: { name: session.name },
      }));
    }
    if (body.action === "signal") {
      if (!validCallId(body.to) || body.to === session.id || !validCallDescription(body.description)) {
        return reply({ error: "Invalid call signal." }, 400);
      }
      const { type, sdp } = body.description;
      const signal = { from: session.id, description: { type, sdp } };
      if (Buffer.byteLength(JSON.stringify(signal), "utf8") > 9600) return reply({ error: "The call offer is too large." }, 413);
      await pusher.trigger(callInbox(room, body.to), "call-signal", signal);
      return new Response(null, { status: 204 });
    }
    if (body.action === "announce") {
      const info = await pusher.get({ path: `/channels/${callPresence(room)}/users` });
      if (!info.ok) return reply({ error: "Unable to check the call members." }, 502);
      const { users } = await info.json();
      if (users.length !== 1 || users[0].id !== session.id) return new Response(null, { status: 204 });
      await pusher.trigger(`presence-room-${room}`, "room-call-started", { name: session.name });
      return new Response(null, { status: 204 });
    }
    return reply({ error: "Invalid call action." }, 400);
  } catch {
    return reply({ error: "Call signaling is unavailable. Try joining again." }, 502);
  }
}
