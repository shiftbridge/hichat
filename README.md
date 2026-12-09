This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

Themes provide font stacks through CSS variables; the browser uses available local/system fonts.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Chat configuration

HiChat runs without service credentials on a single, long-running Next.js server. Its built-in relay keeps live room membership and a bounded delivery buffer in server memory. Run a single instance for this mode. For serverless or multi-instance hosting, configure Pusher Channels through `.env.local` or your host’s environment variables:

```dotenv
PUSHER_APP_ID=your-app-id
NEXT_PUBLIC_PUSHER_KEY=your-public-key
PUSHER_SECRET=your-secret
NEXT_PUBLIC_PUSHER_CLUSTER=your-cluster
```

Enable **client events** in the Pusher dashboard for typing indicators. Restart the development server after changing environment variables. Only the `NEXT_PUBLIC_` values are exposed to the browser; keep the secret server-side.

Room names use 1–20 lowercase letters, numbers, hyphens or underscores. Display names have a 15-character limit and messages have a 2,000-character limit. Messages are delivered live and saved in this browser; revisiting restores the history this device received. Room invite links open the join form with the room prefilled. Use the search button in a room to find and jump to messages already stored in this browser.

Run `bun run lint`, `bunx tsc --noEmit`, and `bun run build` to check the app.

## Video and voice calls

On Vercel, configure the Pusher variables above, then use the video icon in a room to open **Room call**. Rooms have one shared call with up to six participants. Choose your microphone and camera before joining. You can also share your screen in supported browsers, focus a participant’s tile, and return to chat while the call continues.

Pusher handles room availability and connection signaling through the existing credentials. WebRTC carries audio and video between participants. Calls require HTTPS or localhost and permission for each device you use. HiChat uses a public Google STUN server by default. Set `CALL_STUN_URLS` to a comma-separated list to use different servers, or an empty value to disable STUN. For networks that block direct media, configure a TURN server that supports shared-secret authentication, such as coturn:

```dotenv
CALL_TURN_URLS=turn:turn.example.com:3478,turns:turn.example.com:5349
CALL_TURN_SECRET=your-turn-shared-secret
```

Keep the TURN secret server-side. The call route issues temporary credentials to the browser. Deploy these variables alongside the Pusher configuration on Vercel. The built-in single-server relay supports one-to-one voice through **Members** on a directly reachable network.

## Image sharing

Select a PNG, JPEG, GIF or WebP up to 5 MB using the image button. Images are resized to at most 1,280 pixels on their longest side, compressed, and base64-encoded entirely in the sender's browser. Large/detailed images are reduced further to keep the encoded data under 350,000 characters. GIF files retain animation, subject to the 256 KB direct GIF limit described below; other uploaded formats use a still image. Add an optional caption and send; recipients reconstruct and display the image and can save the compressed copy. Failed sends retain the attachment for retry.

The built-in relay delivers images as part of a message. In Pusher mode, images travel in small text chunks and are reassembled in recipients’ browsers. Each chunk counts toward Pusher message usage. Received images and messages are remembered in this browser. Users joining later do not receive earlier messages unless they were already saved on that device.

The older `/api/images` disk-upload endpoints remain for existing image references on persistent self-hosted installations, but the chat composer no longer calls them. They cannot provide persistent storage on Vercel. Self-hosted legacy storage defaults to `.data/images/`; `IMAGE_STORAGE_DIR` can point to a writable persistent directory. Upload errors now identify read-only/full storage and log the underlying server error.

Run `bun test` for image validation, relay reconstruction, and legacy storage tests.

## Themes, settings and remembered conversations

Open Settings from the sliders icon on the home screen or chat header. Choose Grove, Nord or Dawn, or import a CSS theme matching `Nord.css`: a `:root` block with the same color and font variables. Download the Nord template directly in Settings. Built-in files live in `public/themes/`. Imports read recognized palette/font declarations only; other selectors, external URLs and CSS imports are not executed. Custom themes are saved in this browser.

A first-party cookie remembers your username, last room, up to 10 recent rooms and selected theme for one year. Recent room buttons let you rejoin quickly. Messages you receive, including encoded images, are saved locally and restored when you revisit a room. History stays on this device and is not sent as cookies. Storage retains up to 100 messages per room across 10 rooms, within roughly 1.5 million serialized characters; oldest messages are dropped when that limit is reached. Blocked/full browser storage displays a warning. Live messages sent while you are away cannot be recovered from Pusher.

Settings → **Reset HiChat** → **Clear saved data** clears HiChat cookies, message history, recent rooms and imported themes, restores the default theme, and returns to the home screen. Other sites' or applications' storage is left alone.

## Discord emoji

Paste Discord custom emoji codes directly into messages: `<:name:123456789012345678>` for static emoji or `<a:name:123456789012345678>` for animated emoji. Custom images load from Discord's CDN; no Discord login or bot token is needed. Deleted or unavailable images fall back to the original code. Animated emoji use a static image when reduced motion is enabled.

The smile button opens a searchable, categorized picker backed by the bundled [Emojibase dataset](https://github.com/milesj/emojibase), with over 1,900 base emoji, skin-tone variants, and over 9,500 aliases. Discord-style codes such as `:sob:`, `:smile:`, `:heart:`, `:thumbsup:`, `:flag_us:` and `:woman_technologist:` render automatically. Skin tones work with chained codes such as `:thumbsup::skin-tone-4:` and correctly preserve profession/gender sequences. Search by name, shortcode or emoji, filter by category, and choose a skin tone or browse all variants. Standard emoji render locally using your device’s fonts; newer glyphs depend on OS/font support. Arbitrary server-specific custom names still require their complete numeric ID code. Message history preserves the original codes.

## GIFs and links

The **GIF** button searches GIPHY or KLIPY and attaches an animation with an optional caption. Add one or both provider keys to `.env.local`, or to your Vercel project's environment variables, and redeploy:

```dotenv
GIPHY_API_KEY=your-giphy-api-key
KLIPY_API_KEY=your-klipy-app-key
```

These keys are private server environment variables read through the route's `Config` object. The picker calls `/api/gifs`; the server uses the official `@giphy/js-fetch-api` SDK (`GiphyFetch.search` / `GiphyFetch.trending`) for GIPHY and the REST API for KLIPY. It returns normalized media results, never credentials or upstream error details. GIPHY SDK requests have a 12-second route wait limit. GIF images still load from the provider's CDN. Get keys from [GIPHY Developers](https://developers.giphy.com/dashboard/) or [KLIPY](https://klipy.com/developers). Missing keys show a configuration message. Remove the old public-prefixed GIF variables from Vercel and redeploy; rotate keys that were previously published in a client bundle if they need to remain private. No provider key belongs in `next.config.ts`'s `env` field, which inlines values into JavaScript.

Uploaded `.gif` files now preserve their animation instead of being flattened by canvas. Direct GIF uploads are limited to 256 KB to fit the encoded chat relay; use provider GIFs for larger animations. Static images keep the existing 5 MB selection limit and local compression.

HTTP/HTTPS and `www.` links in chat are clickable, open in a new tab, and retain surrounding punctuation. Emoji codes inside URLs are preserved as part of the URL.
