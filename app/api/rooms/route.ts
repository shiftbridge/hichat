import { validRoom, validUser, getPusher } from "@/lib/chat";
import {
  joinRoom, leaveRoom, publishCall, roomMember, syncRoom, validSignal, validToken,
} from "@/lib/local-chat";

export async function POST(request: Request) {
  if (getPusher()) return new Response(null, { status: 404 });
  const body = await request.json().catch(() => null);
  if (!body || !validRoom(body.room) || !validToken(body.token)) {
    return new Response(null, { status: 400 });
  }
  const { room, token, action } = body;
  switch (action) {
    case "join":
      return new Response(null, {
        status: validUser(body.name) ? joinRoom(room, token, body.name.trim()) : 400,
      });
    case "sync": {
      if (!Number.isSafeInteger(body.cursor) || body.cursor < 0) return new Response(null, { status: 400 });
      const result = syncRoom(room, token, body.cursor);
      if (!result) return new Response(null, { status: 401 });
      return Response.json(result, { headers: { "Cache-Control": "no-store" } });
    }
    case "leave":
      leaveRoom(room, token);
      return new Response(null, { status: 204 });
    case "typing": {
      const session = roomMember(room, token);
      if (!session) return new Response(null, { status: 401 });
      session.member.typingUntil = Date.now() + 2500;
      return new Response(null, { status: 204 });
    }
    case "call":
      if (!validUser(body.to) || !validSignal(body.signal)) return new Response(null, { status: 400 });
      return new Response(null, { status: publishCall(room, token, body.to, body.signal) ? 204 : 404 });
    default:
      return new Response(null, { status: 400 });
  }
}
