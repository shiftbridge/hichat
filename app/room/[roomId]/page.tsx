import { redirect } from "next/navigation";
import { getPusher, validRoom, validUser } from "@/lib/chat";
import { RoomView } from "./room-view";

export default async function ChatRoomPage({
  params,
  searchParams,
}: PageProps<"/room/[roomId]">) {
  const [{ roomId }, { username: rawName, call }] = await Promise.all([
    params,
    searchParams,
  ]);
  const username = Array.isArray(rawName) ? rawName[0]?.trim() : rawName?.trim();
  if (!validRoom(roomId)) redirect("/");
  if (!validUser(username)) redirect(`/?room=${encodeURIComponent(roomId)}${call === "1" ? "&call=1" : ""}`);

  return (
    <RoomView
      key={JSON.stringify([roomId, username])}
      pusherConfig={getPusher() ? {
        key: process.env.NEXT_PUBLIC_PUSHER_KEY!,
        cluster: process.env.NEXT_PUBLIC_PUSHER_CLUSTER!,
      } : null}
      openCall={call === "1"}
      roomId={roomId}
      username={username}
    />
  );
}
