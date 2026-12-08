"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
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
  const roomName = draftRoom ?? preferences.room;
  const normalizedRoom = roomName.trim().toLowerCase();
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
        <section className="join-card">
          <h1>Join a room</h1>
          <p>Enter a room name to join or create it. No account needed.</p>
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
            <label htmlFor="username">Display name</label>
            <input
              id="username"
              name="username"
              value={name}
              onChange={(event) => setDraftName(event.target.value)}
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
                onChange={(event) => setDraftRoom(event.target.value)}
                required
                maxLength={20}
                pattern="[a-zA-Z0-9_\-]+"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                enterKeyHint="go"
              />
            </div>
            <button className="primary" disabled={joining}>
              {joining ? "Joining…" : "Join room"}
            </button>
          </form>
          {preferences.rooms.length > 0 && (
            <div className="recent-rooms">
              <h2>Recent rooms</h2>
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
    <Suspense fallback={<main className="loading">Loading HiChat…</main>}>
      <Entry />
    </Suspense>
  );
}
