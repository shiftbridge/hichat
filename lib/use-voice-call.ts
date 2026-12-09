"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { CallSignal, IncomingCallSignal } from "@/lib/local-chat";
import { clientId } from "@/lib/room-client";

type Phase = "incoming" | "dialing" | "connecting" | "active";
type Call = {
  id: string;
  name: string;
  phase: Phase;
  offer?: string;
  muted: boolean;
};
type Session = {
  view: Call;
  peer?: RTCPeerConnection;
  microphone?: MediaStream;
  timer?: ReturnType<typeof setTimeout>;
};

function gatherCandidates(peer: RTCPeerConnection) {
  if (peer.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = setTimeout(finish, 3500);
    function finish() {
      clearTimeout(timer);
      peer.removeEventListener("icegatheringstatechange", onChange);
      resolve();
    }
    function onChange() {
      if (peer.iceGatheringState === "complete") finish();
    }
    peer.addEventListener("icegatheringstatechange", onChange);
  });
}

export function useVoiceCall(
  audio: RefObject<HTMLAudioElement | null>,
  send: (to: string, signal: CallSignal) => Promise<void>,
) {
  const [call, setCall] = useState<Call | null>(null);
  const [notice, setNotice] = useState("");
  const [needsPlayback, setNeedsPlayback] = useState(false);
  const session = useRef<Session | null>(null);

  const release = useCallback(() => {
    const current = session.current;
    session.current = null;
    if (!current) return;
    clearTimeout(current.timer);
    current.peer?.close();
    current.microphone?.getTracks().forEach((track) => track.stop());
    if (audio.current) audio.current.srcObject = null;
  }, [audio]);

  useEffect(() => release, [release]);

  function update(current: Session, update: Partial<Call>) {
    if (session.current !== current) return;
    current.view = { ...current.view, ...update };
    setCall(current.view);
  }

  function finish(message = "", signal?: "end" | "decline") {
    const current = session.current;
    if (!current) return;
    if (signal) void send(current.view.name, { id: current.view.id, kind: signal }).catch(() => {});
    release();
    setCall(null);
    setNeedsPlayback(false);
    setNotice(message);
  }

  function start(id: string, name: string, phase: Phase, offer?: string) {
    const current: Session = { view: { id, name, phase, offer, muted: false } };
    current.timer = setTimeout(() => {
      if (session.current === current) finish("The call timed out.", "end");
    }, 35_000);
    session.current = current;
    setCall(current.view);
    setNotice("");
    return current;
  }

  async function playAudio() {
    const player = audio.current;
    const current = session.current;
    if (!player || !current) return;
    const blocked = await player.play().then(() => false, () => true);
    if (session.current === current) setNeedsPlayback(blocked);
  }

  async function negotiate(current: Session) {
    const { id, name, offer } = current.view;
    try {
      const microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (session.current !== current) {
        microphone.getTracks().forEach((track) => track.stop());
        return;
      }
      current.microphone = microphone;
      const peer = new RTCPeerConnection();
      current.peer = peer;
      microphone.getAudioTracks().forEach((track) => peer.addTrack(track, microphone));
      peer.ontrack = (event) => {
        if (!audio.current || session.current !== current) return;
        audio.current.srcObject = event.streams[0] ?? new MediaStream([event.track]);
        void playAudio();
      };
      peer.onconnectionstatechange = () => {
        if (session.current !== current) return;
        if (peer.connectionState === "connected") {
          clearTimeout(current.timer);
          update(current, { phase: "active" });
        } else if (peer.connectionState === "failed") {
          finish("Direct connection failed. Try calling from the same network.", "end");
        } else if (peer.connectionState === "disconnected") {
          clearTimeout(current.timer);
          update(current, { phase: "connecting" });
          current.timer = setTimeout(() => {
            if (session.current === current) finish("The voice connection was lost.", "end");
          }, 10_000);
        }
      };
      if (offer) await peer.setRemoteDescription({ type: "offer", sdp: offer });
      await peer.setLocalDescription(offer ? await peer.createAnswer() : await peer.createOffer());
      await gatherCandidates(peer);
      if (session.current !== current || !peer.localDescription) return;
      const { sdp } = peer.localDescription;
      if (peer.iceGatheringState === "complete" && !sdp.includes("\na=candidate:")) {
        finish("This browser didn’t find a direct network path for the call.", offer ? "decline" : undefined);
        return;
      }
      await send(name, { id, kind: offer ? "answer" : "offer", sdp });
    } catch (error) {
      if (session.current !== current) return;
      const microphoneError = error instanceof DOMException && (
        error.name === "NotAllowedError" || error.name === "NotFoundError" || error.name === "NotReadableError"
      );
      finish(microphoneError ? "Couldn’t access your microphone. Check browser permissions and input devices." : "Couldn’t set up the call.", offer ? "decline" : "end");
    }
  }

  function receive(signal: IncomingCallSignal) {
    const current = session.current;
    if (signal.kind === "offer") {
      if (current || !navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
        void send(signal.from, { id: signal.id, kind: "decline" }).catch(() => {});
      } else {
        start(signal.id, signal.from, "incoming", signal.sdp);
      }
      return;
    }
    if (!current || signal.id !== current.view.id || signal.from !== current.view.name) return;
    if (signal.kind === "answer" && current.view.phase === "dialing" && current.peer) {
      update(current, { phase: "connecting" });
      void current.peer.setRemoteDescription({ type: "answer", sdp: signal.sdp }).catch(() => {
        if (session.current === current) finish("Couldn’t connect the call.", "end");
      });
    } else if (signal.kind === "end" || signal.kind === "decline") {
      finish(signal.kind === "decline" ? "Call declined or unavailable." : "Call ended.");
    }
  }

  return {
    call, notice, needsPlayback, playAudio, receive,
    dismiss: () => setNotice(""),
    dial(name: string) {
      if (!session.current) void negotiate(start(clientId(), name, "dialing"));
    },
    accept() {
      const current = session.current;
      if (current?.view.phase !== "incoming") return;
      update(current, { phase: "connecting" });
      void negotiate(current);
    },
    hangUp() {
      finish("", session.current?.view.phase === "incoming" ? "decline" : "end");
    },
    mute() {
      const current = session.current;
      if (!current?.microphone) return;
      const muted = !current.view.muted;
      current.microphone.getAudioTracks().forEach((track) => { track.enabled = !muted; });
      update(current, { muted });
    },
    checkPresence(members: string[]) {
      const current = session.current;
      if (current && !members.includes(current.view.name)) finish("The other person left the room.");
    },
  };
}
