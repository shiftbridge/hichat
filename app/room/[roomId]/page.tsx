import { redirect } from "next/navigation";
import { validRoom, validUser } from "@/lib/chat";
import { RoomView } from "./room-view";

export default async function ChatRoomPage({
  params,
  searchParams,
}: PageProps<"/room/[roomId]">) {
  const [{ roomId }, { username: rawName }] = await Promise.all([
    params,
    searchParams,
  ]);
  const username = Array.isArray(rawName) ? rawName[0]?.trim() : rawName?.trim();
  if (!validRoom(roomId) || !validUser(username)) redirect("/");

  return (
    <RoomView
      key={JSON.stringify([roomId, username])}
      roomId={roomId}
      username={username}
    />
  );
}
