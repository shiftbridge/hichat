import { validGif } from "@/lib/gifs";
import { NextResponse } from "next/server";
import { getPusher, validRoom, validUser } from "@/lib/chat";
import { loadImage, validImageId, imageExtension } from "@/lib/images";
import { chunkImage, validImageData } from "@/lib/image-transfer";
import { publishLocalMessage, validToken } from "@/lib/local-chat";
import type { Message } from "@/types/chat";

export async function POST(request: Request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (
    !body ||
    !validRoom(body.room) ||
    !validUser(body.user) ||
    typeof body.text !== "string" ||
    (!body.text.trim() && !body.image && !body.gif) ||
    body.text.length > 2000
  ) {
    return NextResponse.json(
      {
        error:
          "Provide a valid room, name and message (up to 2,000 characters).",
      },
      { status: 400 },
    );
  }
  if (body.gif !== undefined && (!validGif(body.gif) || body.image))
    return NextResponse.json(
      { error: "Invalid GIF attachment." },
      { status: 400 },
    );
  if (
    body.image !== undefined &&
    (!body.image ||
      !validImageId(body.image.id) ||
      (body.image.data !== undefined && !validImageData(body.image.data)) ||
      typeof body.image.name !== "string" ||
      body.image.name.length > 120)
  ) {
    return NextResponse.json(
      { error: "Invalid image attachment." },
      { status: 400 },
    );
  }
  if (body.image?.data) {
    const [header, data] = body.image.data.split(",");
    const extension = imageExtension(Buffer.from(data, "base64"));
    const mime = extension === "jpg" ? "jpeg" : extension;
    if (!extension || header !== `data:image/${mime};base64`)
      return NextResponse.json(
        { error: "Invalid image content." },
        { status: 400 },
      );
  }
  if (body.image && !body.image.data && !(await loadImage(body.image.id))) {
    return NextResponse.json(
      { error: "This image is no longer available. Please attach it again." },
      { status: 400 },
    );
  }
  const pusher = getPusher();
  const payload: Message = {
    id: body.image?.data ? body.image.id.slice(0, 36) : crypto.randomUUID(),
    room: body.room,
    user: body.user.trim(),
    text: body.text.trim(),
    timestamp: new Date().toISOString(),
    ...(body.gif
      ? {
          gif: {
            provider: body.gif.provider,
            url: body.gif.url,
            preview: body.gif.preview,
            title: body.gif.title,
            pageUrl: body.gif.pageUrl,
          },
        }
      : {}),
    ...(body.image
      ? {
          image: {
            id: body.image.id,
            name: body.image.name,
            ...(body.image.data ? { data: body.image.data } : {}),
          },
        }
      : {}),
  };
  if (!pusher) {
    if (!validToken(body.token) || !publishLocalMessage(body.room, body.token, payload)) {
      return NextResponse.json({ error: "Reconnect to the room to send messages." }, { status: 401 });
    }
    return NextResponse.json({ success: true, id: payload.id, timestamp: payload.timestamp });
  }
  if (
    !payload.image?.data &&
    Buffer.byteLength(JSON.stringify(payload), "utf8") > 9500
  )
    return NextResponse.json(
      {
        error: "This message is too large. Shorten the caption and try again.",
      },
      { status: 400 },
    );
  try {
    if (payload.image?.data) {
      const chunks = chunkImage(payload);
      for (let index = 0; index < chunks.length; index += 10) {
        await pusher.triggerBatch(
          chunks.slice(index, index + 10).map((chunk) => ({
            channel: `presence-room-${body.room}`,
            name: "image-message-chunk",
            data: chunk,
          })),
        );
      }
    } else {
      await pusher.trigger(
        `presence-room-${body.room}`,
        "new-message",
        payload,
      );
    }
    return NextResponse.json({
      success: true,
      id: payload.id,
      timestamp: payload.timestamp,
    });
  } catch {
    return NextResponse.json(
      { error: "Message could not be delivered. Please try again." },
      { status: 502 },
    );
  }
}
