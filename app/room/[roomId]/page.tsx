import { redirect } from "next/navigation";
import { getPusher, validRoom, validUser } from "@/lib/chat";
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
  if (!validRoom(roomId)) redirect("/");
  if (!validUser(username)) redirect(`/?room=${encodeURIComponent(roomId)}`);

  return (
    <RoomView
      key={JSON.stringify([roomId, username])}
      usePusher={Boolean(getPusher())}
      roomId={roomId}
      username={username}
    />
  );
}
