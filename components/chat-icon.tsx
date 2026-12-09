import type { ReactNode } from "react";

const paths = {
  chat: <path d="M21 11.5a8.4 8.4 0 0 1-9 8.5 10 10 0 0 1-3.6-.6L4 21l1.3-4A8 8 0 0 1 3 11.5 8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5ZM8 11.5h8" />,
  invite: <><path d="m10 13 4-4m-5.5 6.5-1 1a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0m1 9a3.5 3.5 0 0 0 5 0l4-4a3.5 3.5 0 0 0-5-5l-1 1" transform="rotate(-10 12 12)" /></>,
  search: <><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 4.5 4.5" /></>,
  phone: <path d="M21 16.4v2.4a2 2 0 0 1-2.2 2A17.7 17.7 0 0 1 3.2 5.2 2 2 0 0 1 5.2 3h2.5a2 2 0 0 1 2 1.7l.5 2.5a2 2 0 0 1-.6 2.1l-1.2 1.2a14 14 0 0 0 5.1 5.1l1.2-1.2a2 2 0 0 1 2.1-.6l2.5.5a2 2 0 0 1 1.7 2.1Z" />,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  video: <><rect x="3" y="6" width="13" height="12" rx="2" /><path d="m16 10 5-3v10l-5-3" /></>,
  videoOff: <><path d="m3 3 18 18M9 6h5a2 2 0 0 1 2 2v2l5-3v10l-1.5-.9M5 6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h9c.5 0 .9-.2 1.3-.5" /></>,
  mic: <><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11v1a7 7 0 0 0 14 0v-1m-7 8v3m-3 0h6" /></>,
  micOff: <><path d="m3 3 18 18M10 4a3 3 0 0 1 5 2v4M9 9v3a3 3 0 0 0 5 2m-9-3v1a7 7 0 0 0 11.5 5.4M19 11v1c0 .6-.1 1.2-.2 1.7M12 19v3m-3 0h6" /></>,
  screen: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8m-4-4v4m0-13v5m-2-3 2-2 2 2" /></>,
  focus: <path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5" />,
  grid: <><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><rect x="14" y="14" width="6" height="6" rx="1" /></>,
} satisfies Record<string, ReactNode>;

export function ChatIcon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[name]}
    </svg>
  );
}
