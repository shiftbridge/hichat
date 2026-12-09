import { expect, test } from "bun:test";
import { joinRoom, leaveRoom, publishCall, publishLocalMessage, syncRoom } from "@/lib/local-chat";
import type { Message } from "@/types/chat";

test("local relay isolates rooms and rejects stale or mismatched senders", () => {
  const alice = crypto.randomUUID();
  const bob = crypto.randomUUID();
  const room = "local-messages";
  const other = "other-room";
  const message: Message = {
    id: crypto.randomUUID(), room, user: "Alice", text: "Hello", timestamp: new Date().toISOString(),
  };
  expect(joinRoom(room, alice, "Alice")).toBe(200);
  expect(joinRoom(room, bob, "alice")).toBe(409);
  expect(joinRoom(other, bob, "Bob")).toBe(200);
  expect(publishLocalMessage(room, bob, message)).toBe(false);
  expect(publishLocalMessage(room, alice, message)).toBe(true);
  expect(publishLocalMessage(room, alice, message)).toBe(true);
  expect(syncRoom(room, alice, 0)?.messages).toEqual([message]);
  expect(syncRoom(other, bob, 0)?.messages).toEqual([]);
  expect(joinRoom(room, bob, "Bob")).toBe(200);
  const lateJoin = syncRoom(room, bob, 0);
  expect(lateJoin?.messages).toEqual([]);
  const next = { ...message, id: crypto.randomUUID(), text: "Welcome" };
  expect(publishLocalMessage(room, alice, next)).toBe(true);
  expect(syncRoom(room, bob, lateJoin!.cursor)?.messages).toEqual([next]);
  leaveRoom(room, alice);
  expect(syncRoom(room, alice, 0)).toBeNull();
  leaveRoom(room, bob);
  leaveRoom(other, bob);
});

test("voice signaling reaches only the intended room member", () => {
  const room = "local-voice";
  const caller = crypto.randomUUID();
  const recipient = crypto.randomUUID();
  const observer = crypto.randomUUID();
  joinRoom(room, caller, "Caller");
  joinRoom(room, recipient, "Recipient");
  joinRoom(room, observer, "Observer");
  const signal = { kind: "offer", sdp: "v=0", id: crypto.randomUUID() } as const;
  expect(publishCall(room, caller, "Recipient", signal)).toBe(true);
  expect(syncRoom(room, observer, 0)?.signals).toEqual([]);
  expect(syncRoom(room, caller, 0)?.signals).toEqual([]);
  const received = syncRoom(room, recipient, 0);
  expect(received?.signals).toEqual([{ ...signal, from: "Caller" }]);
  expect(syncRoom(room, recipient, received!.cursor)?.signals).toEqual([]);
  leaveRoom(room, recipient);
  expect(publishCall(room, caller, "Recipient", signal)).toBe(false);
  leaveRoom(room, caller);
  leaveRoom(room, observer);
});
