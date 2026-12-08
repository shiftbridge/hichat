import { MessageText } from "@/components/message-text";
import type { Message } from "@/types/chat";

export function MessageBubble({ message }: { message: Message }) {
  return (
    <div
      className={`bubble ${message.image || message.gif ? "image-bubble" : ""}`}
    >
      {message.image && (
        <a
          className="chat-image-link"
          href={
            message.image.data ||
            `/api/images/${encodeURIComponent(message.image.id)}`
          }
          download={
            message.image.data
              ? message.image.data.startsWith("data:image/gif")
                ? "chat-image.gif"
                : "chat-image.webp"
              : undefined
          }
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${message.image.data ? "Save" : "Open"} image: ${message.image.name}`}
        >
          {/* Images are reconstructed in this browser; legacy uploads are served directly. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="chat-image"
            src={
              message.image.data ||
              `/api/images/${encodeURIComponent(message.image.id)}`
            }
            alt={message.image.name}
            loading="lazy"
            onError={(event) => {
              event.currentTarget.alt = "Image unavailable";
            }}
          />
          <span className="image-open">
            {message.image.data ? "Save image ↓" : "Open image ↗"}
          </span>
        </a>
      )}
      {message.gif && (
        <a
          className="chat-image-link"
          href={message.gif.pageUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="chat-image"
            src={message.gif.url}
            alt={message.gif.title}
            loading="lazy"
            referrerPolicy="no-referrer"
          />
          <span className="image-open">
            GIF · {message.gif.provider.toUpperCase()} ↗
          </span>
        </a>
      )}
      {message.text && (
        <div>
          <MessageText text={message.text} />
        </div>
      )}
    </div>
  );
}
