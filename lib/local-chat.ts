import type { Message } from "@/types/chat";

export type CallSignal =
  | { id: string; kind: "offer" | "answer"; sdp: string }
  | { id: string; kind: "decline" | "end" };

export type IncomingCallSignal = CallSignal & { from: string };

type Member = {
  name: string;
  seen: number;
  joinedAfter: number;
  typingUntil: number;
  callSignals: { sequence: number; signal: IncomingCallSignal }[];
};
type Room = {
  members: Map<string, Member>;
  messages: { sequence: number; message: Message; size: number }[];
  bufferedSize: number;
  sequence: number;
};

const instance = globalThis as typeof globalThis & { hiChatRooms?: Map<string, Room> };
const rooms = (instance.hiChatRooms ??= new Map<string, Room>());
const memberLifetime = 35_000;

export function validToken(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9-]{36}$/.test(value);
}

export function validSignal(value: unknown): value is CallSignal {
  if (!value || typeof value !== "object") return false;
  const signal = value as Record<string, unknown>;
  return validToken(signal.id) && (
    signal.kind === "decline" || signal.kind === "end" ||
    ((signal.kind === "offer" || signal.kind === "answer") &&
      typeof signal.sdp === "string" && signal.sdp.startsWith("v=0") &&
      signal.sdp.length <= 16_000)
  );
}

function expireMembers(room: Room, now: number) {
  for (const [token, member] of room.members) {
    if (now - member.seen > memberLifetime) room.members.delete(token);
  }
}

export function joinRoom(roomId: string, token: string, name: string) {
  const now = Date.now();
  let room = rooms.get(roomId);
  if (!room) {
    for (const [id, existingRoom] of rooms) {
      expireMembers(existingRoom, now);
      if (!existingRoom.members.size) rooms.delete(id);
    }
    if (rooms.size >= 100) return 503;
    room = { members: new Map(), messages: [], sequence: 0, bufferedSize: 0 };
    rooms.set(roomId, room);
  }
  expireMembers(room, now);
  const member = room.members.get(token);
  if (member?.name === name) {
    member.seen = now;
    return 200;
  }
  if (member || [...room.members.values()].some((entry) => entry.name.toLowerCase() === name.toLowerCase())) {
    return 409;
  }
  if (room.members.size >= 50) return 503;
  room.members.set(token, {
    name, seen: now, joinedAfter: room.sequence, typingUntil: 0, callSignals: [],
  });
  return 200;
}

export function roomMember(roomId: string, token: string) {
  const room = rooms.get(roomId);
  if (!room) return null;
  expireMembers(room, Date.now());
  const member = room.members.get(token);
  return member ? { room, member } : null;
}

export function syncRoom(roomId: string, token: string, cursor: number) {
  const session = roomMember(roomId, token);
  if (!session) return null;
  const { room, member } = session;
  member.seen = Date.now();
  const after = Math.max(member.joinedAfter, Math.min(cursor, room.sequence));
  member.callSignals = member.callSignals.filter((event) => event.sequence > after);
  const active = [...room.members.values()];
  return {
    cursor: room.sequence,
    members: active.map((entry) => entry.name),
    typing: active.filter((entry) => entry !== member && entry.typingUntil > member.seen).map((entry) => entry.name),
    messages: room.messages.filter((event) => event.sequence > after).map((event) => event.message),
    signals: member.callSignals.map((event) => event.signal),
  };
}

export function leaveRoom(roomId: string, token: string) {
  const room = rooms.get(roomId);
  room?.members.delete(token);
  if (room && !room.members.size) rooms.delete(roomId);
}

export function publishLocalMessage(roomId: string, token: string, message: Message) {
  const session = roomMember(roomId, token);
  if (!session || session.member.name !== message.user) return false;
  const { room, member } = session;
  member.typingUntil = 0;
  if (!room.messages.some((event) => event.message.id === message.id)) {
    const size = Buffer.byteLength(JSON.stringify(message));
    room.messages.push({ sequence: ++room.sequence, message, size });
    room.bufferedSize += size;
    while (room.messages.length > 50 || room.bufferedSize > 1_500_000) {
      room.bufferedSize -= room.messages.shift()!.size;
    }
  }
  return true;
}

export function publishCall(roomId: string, token: string, to: string, signal: CallSignal) {
  const session = roomMember(roomId, token);
  if (!session || session.member.name === to) return false;
  const target = [...session.room.members.values()].find((entry) => entry.name === to);
  if (!target) return false;
  const payload: IncomingCallSignal = signal.kind === "offer" || signal.kind === "answer"
    ? { from: session.member.name, id: signal.id, kind: signal.kind, sdp: signal.sdp }
    : { from: session.member.name, id: signal.id, kind: signal.kind };
  target.callSignals.push({ sequence: ++session.room.sequence, signal: payload });
  if (target.callSignals.length > 8) target.callSignals.shift();
  return true;
}
