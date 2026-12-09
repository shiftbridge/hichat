"use client";

import { useEffect, useRef, useState } from "react";
import {
  noCallMedia, validCallId, validCallMedia, type CallDescription, type CallMedia, type GroupCallSignal,
} from "@/lib/group-call-protocol";
import { callIdentity, connectGroupCall } from "@/lib/group-call-transport";

type Member = { id: string; info: { name: string } };
type PeerState = "connecting" | "connected" | "failed";
export type CallParticipant = {
  id: string;
  name: string;
  media: CallMedia;
  stream: MediaStream;
  state: PeerState;
};

type Peer = {
  connection: RTCPeerConnection;
  view: CallParticipant;
  data?: RTCDataChannel;
  deadline?: ReturnType<typeof setTimeout>;
};

type Session = {
  id: string;
  phase: "joining" | "joined";
  transport?: ReturnType<typeof connectGroupCall>;
  iceServers: RTCIceServer[];
  peers: Map<string, Peer>;
  pending: Map<string, CallDescription>;
  audio: MediaStreamTrack | null;
  video: MediaStreamTrack | null;
  preview: MediaStream | null;
  media: CallMedia;
  busy: boolean;
};

type CallView = {
  phase: Session["phase"];
  participants: CallParticipant[];
  media: CallMedia;
  preview: MediaStream | null;
  busy: boolean;
  screenAvailable: boolean;
};

function gatherICE(connection: RTCPeerConnection) {
  if (connection.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = setTimeout(finish, 4500);
    function finish() {
      connection.removeEventListener("icegatheringstatechange", check);
      clearTimeout(timer);
      resolve();
    }
    function check() {
      if (connection.iceGatheringState === "complete") finish();
    }
    connection.addEventListener("icegatheringstatechange", check);
  });
}

const videoCapture: MediaTrackConstraints = { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24 } };

export function useGroupCall(room: string, name: string, config: { key: string; cluster: string } | null) {
  const current = useRef<Session | null>(null);
  const [view, setView] = useState<CallView | null>(null);
  const [error, setError] = useState("");

  useEffect(() => () => {
    if (current.current) dispose(current.current);
    current.current = null;
  }, []);

  function update(session: Session) {
    if (current.current !== session) return;
    setView({
      phase: session.phase,
      participants: [...session.peers.values()].map((peer) => peer.view),
      media: session.media,
      preview: session.preview,
      busy: session.busy,
      screenAvailable: typeof navigator.mediaDevices?.getDisplayMedia === "function",
    });
  }

  function leave(message = "") {
    const session = current.current;
    current.current = null;
    if (session) dispose(session);
    setView(null);
    setError(message);
  }

  function attachData(session: Session, peer: Peer, channel: RTCDataChannel) {
    peer.data = channel;
    channel.onopen = () => {
      if (current.current === session) channel.send(JSON.stringify(session.media));
    };
    channel.onmessage = (event) => {
      if (current.current !== session || typeof event.data !== "string" || event.data.length > 200) return;
      try {
        const media: unknown = JSON.parse(event.data);
        if (!validCallMedia(media)) return;
        peer.view = { ...peer.view, media };
        update(session);
      } catch {
        // Ignore malformed participant state.
      }
    };
  }

  function peerFailed(session: Session, peer: Peer) {
    if (current.current !== session || session.peers.get(peer.view.id) !== peer) return;
    closePeer(peer);
    peer.view = { ...peer.view, state: "failed" };
    update(session);
  }

  async function sendDescription(session: Session, peer: Peer, type: CallDescription["type"]) {
    const { connection } = peer;
    const description = type === "offer" ? await connection.createOffer() : await connection.createAnswer();
    await connection.setLocalDescription(description);
    await gatherICE(connection);
    if (current.current !== session || session.peers.get(peer.view.id) !== peer) return;
    const sdp = connection.localDescription?.sdp;
    if (!sdp || !sdp.includes("\na=candidate:")) throw new Error("No direct or relay network path.");
    await session.transport?.signal(peer.view.id, { type, sdp });
  }

  async function acceptSignal(session: Session, peer: Peer, description: CallDescription) {
    const { connection } = peer;
    const shouldOffer = session.id < peer.view.id;
    if ((description.type === "offer" && (shouldOffer || connection.signalingState !== "stable")) ||
        (description.type === "answer" && (!shouldOffer || connection.signalingState !== "have-local-offer"))) return;
    try {
      await connection.setRemoteDescription(description);
      if (description.type === "answer") return;
      const changes = connection.getTransceivers().map((transceiver) => {
        transceiver.direction = "sendrecv";
        const track = transceiver.receiver.track.kind === "audio" ? session.audio : session.video;
        return transceiver.sender.replaceTrack(track);
      });
      await Promise.all(changes);
      await sendDescription(session, peer, "answer");
    } catch {
      peerFailed(session, peer);
    }
  }

  function addPeer(session: Session, { id, info }: Member) {
    if (current.current !== session || !validCallId(id) || session.id === id || session.peers.has(id)) return;
    if (typeof info?.name !== "string" || !info.name || info.name.length > 15) return;
    const connection = new RTCPeerConnection({ iceServers: session.iceServers });
    const peer: Peer = {
      connection,
      view: { id, name: info.name, media: noCallMedia, stream: new MediaStream(), state: "connecting" },
    };
    session.peers.set(id, peer);
    peer.deadline = setTimeout(() => peerFailed(session, peer), 24000);
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === "failed") {
        peerFailed(session, peer);
        return;
      }
      if (connection.connectionState === "closed") return;
      if (connection.connectionState === "connected") clearTimeout(peer.deadline);
      if (connection.connectionState === "disconnected" && peer.view.state === "connected") {
        peer.deadline = setTimeout(() => peerFailed(session, peer), 12000);
      }
      peer.view = { ...peer.view, state: connection.connectionState === "connected" ? "connected" : "connecting" };
      update(session);
    };
    connection.ontrack = ({ track }) => {
      peer.view.stream.addTrack(track);
      update(session);
    };
    connection.ondatachannel = ({ channel }) => attachData(session, peer, channel);
    if (session.id < id) {
      void (async () => {
        try {
          const audio = connection.addTransceiver("audio", { direction: "sendrecv" });
          const video = connection.addTransceiver("video", { direction: "sendrecv" });
          await Promise.all([
            audio.sender.replaceTrack(session.audio),
            video.sender.replaceTrack(session.video),
          ]);
          attachData(session, peer, connection.createDataChannel("call-media"));
          await sendDescription(session, peer, "offer");
        } catch {
          peerFailed(session, peer);
        }
      })();
    }
    const pending = session.pending.get(id);
    if (pending) {
      session.pending.delete(id);
      void acceptSignal(session, peer, pending);
    }
    update(session);
  }

  async function join(options: { microphone: boolean; camera: boolean }) {
    if (current.current || !config) return;
    setError("");
    if (!window.isSecureContext || !crypto.subtle || typeof RTCPeerConnection !== "function") {
      setError("Video calls need HTTPS and a WebRTC-compatible browser.");
      return;
    }
    const session: Session = {
      id: "", phase: "joining", iceServers: [], peers: new Map(), pending: new Map(),
      audio: null, video: null, preview: null, media: noCallMedia, busy: false,
    };
    current.current = session;
    update(session);
    try {
      if (options.microphone || options.camera) {
        const capture = await navigator.mediaDevices.getUserMedia({
          audio: options.microphone,
          video: options.camera ? videoCapture : false,
        });
        if (current.current !== session) {
          capture.getTracks().forEach((track) => track.stop());
          return;
        }
        session.audio = capture.getAudioTracks()[0] ?? null;
        session.video = capture.getVideoTracks()[0] ?? null;
        session.preview = session.video ? new MediaStream([session.video]) : null;
        session.media = { microphone: Boolean(session.audio), video: session.video ? "camera" : "off" };
        watchTrack(session, "audio", session.audio);
        watchTrack(session, "video", session.video);
      }
      const identity = await callIdentity();
      if (current.current !== session) return;
      session.id = identity.id;
      session.transport = connectGroupCall({
        room, name, ...config, identity,
        onJoined(members, iceServers) {
          session.phase = "joined";
          session.iceServers = iceServers;
          members.forEach((member) => addPeer(session, member));
          update(session);
        },
        onAdd: (member) => addPeer(session, member),
        onRemove(id) {
          const peer = session.peers.get(id);
          session.peers.delete(id);
          session.pending.delete(id);
          if (peer) closePeer(peer);
          update(session);
        },
        onSignal({ from, description }: GroupCallSignal) {
          if (current.current !== session) return;
          const peer = session.peers.get(from);
          if (peer) void acceptSignal(session, peer, description);
          else if (description.type === "offer" && session.pending.size < 12) session.pending.set(from, description);
        },
        onError(message) {
          if (current.current === session) leave(message);
        },
      });
    } catch {
      if (current.current === session) leave("Couldn’t start the call. Check your device permissions or join with camera and microphone off.");
    }
  }

  function watchTrack(session: Session, kind: "audio" | "video", track: MediaStreamTrack | null) {
    track?.addEventListener("ended", () => {
      if (current.current === session && session[kind] === track) setTrack(session, kind, null);
    }, { once: true });
  }

  function setTrack(session: Session, kind: "audio" | "video", track: MediaStreamTrack | null, video: CallMedia["video"] = "off") {
    const previous = session[kind];
    session[kind] = track;
    previous?.stop();
    session.media = kind === "audio"
      ? { ...session.media, microphone: Boolean(track) }
      : { ...session.media, video };
    if (kind === "video") session.preview = track ? new MediaStream([track]) : null;
    watchTrack(session, kind, track);
    for (const peer of session.peers.values()) {
      const sender = peer.connection.getTransceivers().find((item) => item.receiver.track.kind === kind)?.sender;
      if (peer.view.state === "failed") continue;
      if (sender) void sender.replaceTrack(track).catch(() => peerFailed(session, peer));
      if (peer.data?.readyState === "open") peer.data.send(JSON.stringify(session.media));
    }
    update(session);
  }

  async function toggle(source: "audio" | "camera" | "screen") {
    const session = current.current;
    if (!session || session.phase !== "joined" || session.busy) return;
    setError("");
    const kind = source === "audio" ? "audio" : "video";
    const active = source === "audio" ? session.media.microphone : session.media.video === source;
    if (active) {
      setTrack(session, kind, null);
      return;
    }
    session.busy = true;
    update(session);
    try {
      const capture = source === "screen"
        ? await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15 } }, audio: false })
        : await navigator.mediaDevices.getUserMedia({
            audio: source === "audio", video: source === "camera" ? videoCapture : false,
          });
      const track = capture.getTracks().find((track) => track.kind === kind);
      if (current.current !== session || !track) {
        capture.getTracks().forEach((track) => track.stop());
        return;
      }
      setTrack(session, kind, track, source === "audio" ? "off" : source);
    } catch {
      if (current.current === session) {
        setError(source === "screen" ? "Screen sharing was not started." : `Couldn’t access your ${source === "audio" ? "microphone" : "camera"}.`);
      }
    } finally {
      session.busy = false;
      update(session);
    }
  }

  return { view, error, join, leave, toggle, clearError: () => setError("") };
}

function closePeer(peer: Peer) {
  clearTimeout(peer.deadline);
  peer.connection.close();
}

function dispose(session: Session) {
  session.transport?.close();
  session.peers.forEach(closePeer);
  session.audio?.stop();
  session.video?.stop();
}
