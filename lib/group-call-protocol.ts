export const CALL_CAPACITY = 6;

export const callPresence = (room: string) => `presence-call-${room}`;
export const callInbox = (room: string, participant: string) => `private-call-${room}-${participant}`;

export type CallMedia = { microphone: boolean; video: "off" | "camera" | "screen" };
export const noCallMedia: CallMedia = { microphone: false, video: "off" };

export function validCallMedia(value: unknown): value is CallMedia {
  if (!value || typeof value !== "object") return false;
  const { microphone, video } = value as CallMedia;
  return typeof microphone === "boolean" && ["off", "camera", "screen"].includes(video);
}

export function validCallId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

export type CallDescription = { type: "offer" | "answer"; sdp: string };
export type GroupCallSignal = { from: string; description: CallDescription };

export function validCallDescription(value: unknown): value is CallDescription {
  if (!value || typeof value !== "object") return false;
  const { type, sdp } = value as CallDescription;
  return (type === "offer" || type === "answer") &&
    typeof sdp === "string" && sdp.length < 9500 && sdp.startsWith("v=0");
}
