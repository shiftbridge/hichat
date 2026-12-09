import { expect, test, spyOn } from "bun:test";
import { createHash, createHmac, randomBytes } from "node:crypto";
import Pusher from "pusher";
import { POST } from "@/app/api/calls/route";
import { CALL_CAPACITY, callInbox, callPresence } from "@/lib/group-call-protocol";

test("authorizes private inboxes and scopes Vercel call signaling to the authenticated room", async () => {
  const env = {
    PUSHER_APP_ID: "test",
    NEXT_PUBLIC_PUSHER_KEY: "test",
    PUSHER_SECRET: "pusher-key",
    NEXT_PUBLIC_PUSHER_CLUSTER: "mt1",
    CALL_STUN_URLS: "stun:stun.example.com",
    CALL_TURN_URLS: "turn:turn.example.com?transport=tcp",
    CALL_TURN_SECRET: "turn-key",
  };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  let count = 0;
  const inboxSecret = randomBytes(32).toString("hex");
  const id = createHash("sha256").update(inboxSecret).digest("hex");
  const room = "design";
  const socket = "123.456";
  const sent: { channel: string; event: string; payload: unknown }[] = [];
  const get = spyOn(Pusher.prototype, "get").mockImplementation(async ({ path }) => Response.json(
    path.endsWith("/users") ? { users: [{ id }] } : { user_count: count },
  ) as unknown as Awaited<ReturnType<Pusher["get"]>>);
  const trigger = spyOn(Pusher.prototype, "trigger").mockImplementation(async (channel, event, payload) => {
    sent.push({ channel: String(channel), event, payload });
    return new Response(null) as unknown as Awaited<ReturnType<Pusher["trigger"]>>;
  });
  function request(fields: object) {
    return POST(new Request("https://hichat.example/api/calls", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room, ...fields }),
    }));
  }

  try {
    const inbox = { action: "inbox", socket, name: "Alex", inboxSecret, channel: callInbox(room, id) };
    expect((await request({ ...inbox, inboxSecret: "a".repeat(64) })).status).toBe(403);
    const auth = await request(inbox);
    expect(auth.status).toBe(200);
    expect(auth.headers.get("cache-control")).toBe("no-store");
    const { token, iceServers } = await auth.json();
    expect(iceServers[0]).toEqual({ urls: ["stun:stun.example.com"] });
    const { username, credential } = iceServers[1];
    expect(credential).toBe(createHmac("sha1", env.CALL_TURN_SECRET).update(username).digest("base64"));
    expect(JSON.stringify(iceServers)).not.toContain(env.CALL_TURN_SECRET);

    const enter = { action: "presence", socket, channel: callPresence(room), token };
    expect((await request({ ...enter, socket: "123.789" })).status).toBe(403);
    count = CALL_CAPACITY;
    expect((await request(enter)).status).toBe(409);
    count = 0;
    const presence = await request(enter);
    expect(presence.status).toBe(200);
    expect(JSON.parse((await presence.json()).channel_data)).toEqual({ user_id: id, user_info: { name: "Alex" } });

    const target = "b".repeat(64);
    const description = { type: "offer", sdp: "v=0\r\n" };
    const signal = { action: "signal", token, to: target, description };
    expect((await request({ ...signal, room: "other" })).status).toBe(403);
    expect((await request({ ...signal, token: `x${token}` })).status).toBe(403);
    expect((await request({ ...signal, description: { type: "rollback", sdp: "" } })).status).toBe(400);
    expect((await request(signal)).status).toBe(204);
    expect(sent).toEqual([{ channel: callInbox(room, target), event: "call-signal", payload: { from: id, description } }]);
    expect((await request({ action: "announce", token })).status).toBe(204);
    expect(sent.at(-1)).toEqual({ channel: `presence-room-${room}`, event: "room-call-started", payload: { name: "Alex" } });
  } finally {
    get.mockRestore();
    trigger.mockRestore();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
