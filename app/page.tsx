"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChatIcon } from "@/components/chat-icon";
import { BrandMark } from "@/components/brand-mark";
import { SettingsMenu } from "@/components/settings-menu";
import { useBrowserState } from "@/lib/browser-storage";

function Entry() {
  const params = useSearchParams();
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(false);
  const { preferences } = useBrowserState();
  const [draftName, setDraftName] = useState<string | null>(null);
  const [draftRoom, setDraftRoom] = useState<string | null>(null);
  const name = draftName ?? preferences.username;
  const invitedRoom = params.get("room");
  const validInvite = invitedRoom && /^[a-z0-9_-]{1,20}$/.test(invitedRoom) ? invitedRoom : null;
  const roomName = draftRoom ?? validInvite ?? preferences.room;
  const normalizedRoom = roomName.trim().toLowerCase();
  const callInvite = params.get("call") === "1" && normalizedRoom === validInvite;
  useEffect(() => {
    const handlePageShow = () => setJoining(false);
    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  return (
    <main className="landing">
      <header className="landing-header">
        <div className="brand">
          <span className="brand-icon">
            <BrandMark />
          </span>
          <span>HiChat</span>
          <SettingsMenu />
        </div>
      </header>
      <div className="landing-content">
        <section className="landing-intro" aria-labelledby="landing-heading">
          <h1 id="landing-heading">A room for <em>every conversation.</em></h1>
          <p>Start a group chat, share a link, and talk in real time. Anyone can join with a display name.</p>
          <div className="conversation-preview" aria-hidden="true">
            <div className="preview-header">
              <span className="room-tile">#</span>
              <div><strong>weekend-plans</strong><small><i className="status-dot" /> 2 online</small></div>
            </div>
            <div className="preview-conversation">
              <div className="preview-sender">
                <span className="avatar">J</span>
                <div><span>Jess</span><div className="bubble">Coffee on Saturday? ☕</div></div>
              </div>
              <div className="preview-mine"><div className="bubble">I’m in! How about 10?</div></div>
            </div>
          </div>
        </section>
        <section className="join-card">
          <span className="join-icon"><ChatIcon name="chat" size={24} /></span>
          <h2>{validInvite ? `Join #${validInvite}` : "Join a room"}</h2>
          <p>{validInvite ? "Choose the name others will see in this room." : "Enter a room name to join or create it."}</p>
          {(error || params.get("error") === "taken") && (
            <div className="alert" role="alert">
              {error ||
                "That name is already in use in this room. Try another."}
            </div>
          )}
          <form
            action={`/room/${encodeURIComponent(normalizedRoom)}`}
            method="get"
            onSubmit={(event) => {
              if (!name.trim()) {
                event.preventDefault();
                setError("Enter a display name.");
                return;
              }
              if (!/^[a-z0-9_-]{1,20}$/.test(normalizedRoom)) {
                event.preventDefault();
                setError(
                  "Use 1–20 letters, numbers, hyphens, or underscores for the room name.",
                );
                return;
              }
              setJoining(true);
            }}
          >
            {callInvite && <input type="hidden" name="call" value="1" />}
            <label htmlFor="username">Display name</label>
            <input
              id="username"
              name="username"
              value={name}
              onChange={(event) => { setDraftName(event.target.value); setError(""); }}
              autoComplete="nickname"
              enterKeyHint="next"
              autoCapitalize="words"
              required
              maxLength={15}
            />
            <label htmlFor="room">Room name</label>
            <div className="room-input">
              <span aria-hidden="true">#</span>
              <input
                id="room"
                value={roomName}
                onChange={(event) => { setDraftRoom(event.target.value); setError(""); }}
                required
                maxLength={20}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
              />
            </div>
            <button className="primary" disabled={joining}>
              {joining ? "Joining…" : "Join room"}
              {joining ? <span className="activity-spinner" aria-hidden="true" /> : <ChatIcon name="arrow" size={18} />}
            </button>
          </form>
          {preferences.rooms.length > 0 && (
            <div className="recent-rooms">
              <h3>Recent rooms</h3>
              <div>
                {preferences.rooms.map((room) => name.trim() ? (
                  <a
                    className="room-chip"
                    key={room}
                    href={`/room/${encodeURIComponent(room)}?username=${encodeURIComponent(name.trim())}`}
                  >
                    # {room}
                  </a>
                ) : (
                  <button
                    className="room-chip"
                    key={room}
                    type="button"
                    disabled={joining}
                    onClick={() => {
                      setDraftRoom(room);
                      document.getElementById("username")?.focus();
                    }}
                  >
                    # {room}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
export default function Home() {
  return (
    <Suspense fallback={
      <main className="loading">
        <span role="status"><i className="activity-spinner" aria-hidden="true" />Loading HiChat…</span>
      </main>
    }>
      <Entry />
    </Suspense>
  );
}
