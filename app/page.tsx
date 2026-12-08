"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BrandMark } from "@/components/brand-mark";
import { SettingsMenu } from "@/components/settings-menu";
import { rememberRoom, useBrowserState } from "@/lib/browser-storage";

function Entry() {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(false);
  const { preferences } = useBrowserState();
  const [draftName, setDraftName] = useState<string | null>(null);
  const [draftRoom, setDraftRoom] = useState<string | null>(null);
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
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              const name = String(data.get("username") || "").trim();
              const room = String(data.get("room") || "")
                .trim()
                .toLowerCase();
              if (!name) {
                setError("Enter a display name.");
                return;
              }
              if (!/^[a-z0-9_-]{1,20}$/.test(room)) {
                setError(
                  "Use 1–20 letters, numbers, hyphens, or underscores for the room name.",
                );
                return;
              }
              rememberRoom(name, room);
              setJoining(true);
              router.push(
                `/room/${encodeURIComponent(room)}?username=${encodeURIComponent(name)}`,
              );
            }}
          >
            <label htmlFor="username">Display name</label>
            <input
              id="username"
              name="username"
              value={draftName ?? preferences.username}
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
                name="room"
                value={draftRoom ?? preferences.room}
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
                {preferences.rooms.map((room) => (
                  <button
                    className="room-chip"
                    key={room}
                    type="button"
                    disabled={joining}
                    onClick={() => {
                      const name = (draftName ?? preferences.username).trim();
                      setDraftRoom(room);
                      if (!name) {
                        document.getElementById("username")?.focus();
                        return;
                      }
                      rememberRoom(name, room);
                      setJoining(true);
                      router.push(
                        `/room/${encodeURIComponent(room)}?username=${encodeURIComponent(name)}`,
                      );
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
