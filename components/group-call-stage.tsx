"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChatIcon } from "@/components/chat-icon";
import { CALL_CAPACITY, type CallMedia } from "@/lib/group-call-protocol";
import type { CallParticipant, useGroupCall } from "@/lib/use-group-call";

function CallVideo({ stream }: { stream: MediaStream }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    element.srcObject = stream;
    return () => { element.srcObject = null; };
  }, [stream]);
  return <video ref={video} autoPlay muted playsInline aria-hidden="true" />;
}

function RemoteAudio({ stream, onBlocked }: { stream: MediaStream; onBlocked: () => void }) {
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const player = audio.current;
    if (!player) return;
    player.srcObject = stream;
    function play() {
      if (player && stream.getAudioTracks().length) void player.play().catch(onBlocked);
    }
    play();
    stream.addEventListener("addtrack", play);
    return () => {
      stream.removeEventListener("addtrack", play);
      player.srcObject = null;
    };
  }, [stream, onBlocked]);
  return <audio ref={audio} autoPlay hidden />;
}

function ParticipantTile({
  name, stream, media, state, isYou = false, pinned, onPin,
}: {
  name: string;
  stream: MediaStream | null;
  media: CallMedia;
  state: CallParticipant["state"];
  isYou?: boolean;
  pinned: boolean;
  onPin: () => void;
}) {
  const showVideo = stream && state === "connected" && media.video !== "off";
  return (
    <article className="stage-tile" data-pinned={pinned} data-video={media.video} data-local={isYou} aria-label={isYou ? `${name} (you)` : name}>
      {showVideo ? <CallVideo stream={stream} /> : (
        <div className="stage-avatar" aria-hidden="true">{Array.from(name)[0]?.toUpperCase()}</div>
      )}
      <div className="stage-tile-footer">
        <div className="stage-tile-name">
          <strong>{name}{isYou && " (you)"}</strong>
          {!media.microphone && <span title="Microphone off"><ChatIcon name="micOff" size={15} /><span className="sr-only">Microphone off</span></span>}
        </div>
        {state === "connecting" && <small>Connecting…</small>}
        {state === "failed" && <small>Couldn’t connect</small>}
        {showVideo && media.video === "screen" && <small>Sharing screen</small>}
      </div>
      <button
        className="stage-pin icon-button" type="button"
        aria-label={pinned ? `Unfocus ${name}` : `Focus ${name}`}
        title={pinned ? "Back to grid" : `Focus ${name}`} aria-pressed={pinned} onClick={onPin}
      >
        <ChatIcon name={pinned ? "grid" : "focus"} size={17} />
      </button>
    </article>
  );
}

function CallControl({
  icon, label, pressed, disabled, onClick,
}: {
  icon: ReactNode;
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button className="stage-control" type="button" aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      {icon}<span>{label}</span>
    </button>
  );
}

export function GroupCallStage({
  call, room, name, visible, online, onChat, onOpen, onInvite,
}: {
  call: ReturnType<typeof useGroupCall>;
  room: string;
  name: string;
  visible: boolean;
  online: boolean;
  onChat: () => void;
  onOpen: () => void;
  onInvite: () => void;
}) {
  const [micOn, setMicOn] = useState(true);
  const [cameraOn, setCameraOn] = useState(false);
  const [pinned, setPinned] = useState<string | null>(null);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [theater, setTheater] = useState(false);
  const audioBank = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const stage = useRef<HTMLElement>(null);
  const audioBlocked = useCallback(() => setPlaybackBlocked(true), []);
  useEffect(() => {
    if (visible) heading.current?.focus({ preventScroll: true });
  }, [visible]);
  useEffect(() => {
    function updateFullscreen() { setFullscreen(document.fullscreenElement === stage.current); }
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);
  useEffect(() => {
    if (!theater) return;
    function exitTheater(event: KeyboardEvent) {
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) setTheater(false);
    }
    document.addEventListener("keydown", exitTheater);
    return () => document.removeEventListener("keydown", exitTheater);
  }, [theater]);
  const view = call.view;
  const joined = view?.phase === "joined";
  const focus = pinned === "you" || view?.participants.some((person) => person.id === pinned) ? pinned : null;

  function showChat() {
    setTheater(false);
    if (document.fullscreenElement === stage.current) void document.exitFullscreen().catch(() => {});
    onChat();
  }

  async function toggleFullscreen() {
    const element = stage.current;
    if (!element) return;
    if (theater) {
      setTheater(false);
    } else if (document.fullscreenElement === element) {
      await document.exitFullscreen().catch(() => {});
    } else {
      try {
        await element.requestFullscreen();
      } catch {
        setTheater(true);
      }
    }
  }

  function endCall() {
    call.leave();
    setPinned(null);
    setPlaybackBlocked(false);
    showChat();
  }

  async function playAudio() {
    const players = Array.from(audioBank.current?.querySelectorAll("audio") ?? []);
    const results = await Promise.allSettled(players.map((player) => player.play()));
    setPlaybackBlocked(results.some((result) => result.status === "rejected"));
  }

  return (
    <>
      <div ref={audioBank} hidden>
        {view?.participants.filter((person) => person.state !== "failed").map((person) => (
          <RemoteAudio key={person.id} stream={person.stream} onBlocked={audioBlocked} />
        ))}
      </div>
      {!visible && view && (
        <div className="call-strip active-call-strip">
          <span className="call-icon"><ChatIcon name="video" size={18} /></span>
          <div className="call-description" role="status">
            <strong>Room call</strong>
            <span>{joined ? `${view.participants.length + 1} in the call` : "Joining…"}</span>
          </div>
          {playbackBlocked && <button type="button" className="subtle" onClick={() => void playAudio()}>Enable audio</button>}
          <button type="button" className="subtle" onClick={onOpen}>Return to call</button>
          <button type="button" className="call-end" onClick={endCall}>{joined ? "Leave" : "Cancel"}</button>
        </div>
      )}
      {!visible && !view && call.error && (
        <div className="call-strip call-notice">
          <span role="status">{call.error}</span>
          <button type="button" className="icon-button" aria-label="Dismiss room call error" onClick={call.clearError}><ChatIcon name="close" size={16} /></button>
        </div>
      )}
      <section ref={stage} id="room-call-stage" className="call-stage" data-theater={theater} aria-label={`Room call in ${room}`} hidden={!visible}>
        <header className="stage-header">
          <div className="stage-heading">
            <span className="stage-symbol"><ChatIcon name="video" size={22} /></span>
            <div>
              <h2 ref={heading} tabIndex={-1}>Room call</h2>
              <p>#{room}{joined && ` · ${view.participants.length + 1} of ${CALL_CAPACITY} participants`}</p>
            </div>
          </div>
          <div className="stage-actions">
            <button className="subtle" type="button" onClick={onInvite}><ChatIcon name="invite" size={16} /> Invite</button>
            <button className="subtle" type="button" onClick={showChat}><ChatIcon name="chat" size={16} /> Chat</button>
            {joined && (
              <button className="subtle" type="button" aria-label={fullscreen || theater ? "Exit fullscreen" : "Fullscreen"} title={fullscreen || theater ? "Exit fullscreen" : "Fullscreen"} onClick={() => void toggleFullscreen()}>
                <ChatIcon name={fullscreen || theater ? "close" : "focus"} size={16} />
              </button>
            )}
          </div>
        </header>

        {!joined ? (
          <div className="stage-prejoin">
            <div className="prejoin-card">
              <span className="stage-symbol"><ChatIcon name="video" size={30} /></span>
              <h3>{view ? "Joining the room call…" : `Join the call in #${room}`}</h3>
              <p>{view ? "Connecting to the other participants." : "Choose how you want to join. You can change these settings during the call."}</p>
              {call.error && <p className="stage-error" role="alert">{call.error}</p>}
              {!online && !view && <p className="stage-error" role="status">Reconnect to the room before joining a call.</p>}
              <div className="prejoin-options">
                <CallControl icon={<ChatIcon name={micOn ? "mic" : "micOff"} />} label={micOn ? "Microphone on" : "Microphone off"} pressed={micOn} disabled={Boolean(view)} onClick={() => setMicOn(!micOn)} />
                <CallControl icon={<ChatIcon name={cameraOn ? "video" : "videoOff"} />} label={cameraOn ? "Camera on" : "Camera off"} pressed={cameraOn} disabled={Boolean(view)} onClick={() => setCameraOn(!cameraOn)} />
              </div>
              {view ? <button type="button" className="subtle" onClick={endCall}>Cancel</button> : (
                <button type="button" className="primary" disabled={!online} onClick={() => {
                  setPinned(null);
                  setPlaybackBlocked(false);
                  void call.join({ microphone: micOn, camera: cameraOn });
                }}>Join call <ChatIcon name="arrow" size={17} /></button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="stage-gallery" data-count={view.participants.length + 1} data-focused={Boolean(focus)}>
              <ParticipantTile name={name} stream={view.preview} media={view.media} state="connected" isYou pinned={focus === "you"} onPin={() => setPinned(focus === "you" ? null : "you")} />
              {view.participants.map((person) => (
                <ParticipantTile key={person.id} {...person} pinned={focus === person.id} onPin={() => setPinned(focus === person.id ? null : person.id)} />
              ))}
            </div>
            <div className="stage-feedback">
              {!view.participants.length && <span role="status">Waiting for others to join.</span>}
              {call.error && <span className="stage-error" role="alert">{call.error}</span>}
              {playbackBlocked && <button className="subtle" type="button" onClick={() => void playAudio()}>Enable audio</button>}
            </div>
            <footer className="stage-toolbar" aria-label="Call controls">
              <CallControl icon={<ChatIcon name={view.media.microphone ? "mic" : "micOff"} />} label={view.media.microphone ? "Mute" : "Unmute"} pressed={!view.media.microphone} disabled={view.busy} onClick={() => void call.toggle("audio")} />
              <CallControl icon={<ChatIcon name={view.media.video === "camera" ? "video" : "videoOff"} />} label={view.media.video === "camera" ? "Camera off" : "Camera on"} pressed={view.media.video === "camera"} disabled={view.busy} onClick={() => void call.toggle("camera")} />
              {view.screenAvailable && <CallControl icon={<ChatIcon name="screen" />} label={view.media.video === "screen" ? "Stop sharing" : "Share screen"} pressed={view.media.video === "screen"} disabled={view.busy} onClick={() => void call.toggle("screen")} />}
              <button className="stage-leave" type="button" onClick={endCall}><ChatIcon name="phone" size={20} /> <span>Leave call</span></button>
            </footer>
          </>
        )}
      </section>
    </>
  );
}
