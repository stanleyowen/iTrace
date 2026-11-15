# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm install
npm run dev       # Vite dev server
npm run lint      # ESLint (flat config, eslint.config.js)
npm run build     # production build to dist/
npm run preview   # serve the built dist/
```

There is no test suite. `sample/followers_1.json` and `sample/following.json` are example Instagram export files for manually exercising the export flow.

## What this is

iTrace is a fully client-side React 19 + Vite app (plain JS/JSX, no TypeScript, no router, no backend) that shows which Instagram accounts don't follow you back. It offers two independent flows, selected in `src/App.jsx`:

1. **Live** (`LiveMethod.jsx`): the app generates a console script that the user pastes into DevTools on instagram.com.
2. **Export** (`ExportMethod.jsx` → `ResultsView.jsx`): the user drops Instagram's "Download your information" JSON export (zip or loose files) and everything is parsed in-browser.

## Architecture

### The overlay is a separate program, not part of the React app

`src/overlay/itrace-overlay.js` is a self-contained vanilla-JS IIFE that runs **on instagram.com**, not in the app. Keep this in mind when editing it:

- The app imports it as text (`?raw`) in `src/lib/script.js`; `buildScript()` string-replaces the `__ITRACE_CONFIG__` placeholder with the JSON pacing config. Nothing is bundled into it, so it **cannot import** from `src/lib` or anything else; helpers like `formatDuration`/`estimate` are intentionally duplicated there. If you change pacing math in `script.js` (`estimateUnfollowMs`), keep the overlay's `estimate()` in sync.
- ESLint declares `__ITRACE_CONFIG__` as a readonly global for `src/overlay/**`.
- It renders its UI into a Shadow DOM with inline `STYLES` and a tiny `h()` element builder (text nodes only, never HTML parsing). No React.
- Reads use Instagram's private REST API (`/api/v1/friendships/...`, `/api/v1/users/.../info/`) with the logged-in session's cookies/headers, with retry + backoff and a rate-limit detector (`RATE_LIMIT_RE`) that aborts unfollow runs.
- Unfollow uses the same GraphQL mutation as Instagram's own button (`usePolarisUnfollowMutation` POSTed to `/api/graphql`), using `fb_dtsg`/`lsd` tokens scraped from the page. `UNFOLLOW_DOC_ID` is a persisted-query id Instagram rotates, so it's the first thing to check when unfollows break. Success requires `xdt_destroy_friendship.friendship_status.following === false`.
- Re-running the script tears down the previous instance via `window.__itrace.destroy()`.
- It persists to instagram.com's localStorage under the `itrace:v2:` prefix (`data:<viewerId>` cache with 24h max age, `keep:<viewerId>` starred accounts). Changing those shapes means bumping the prefix or handling old data.

### Pacing / safety config

`src/lib/script.js` defines `SPEED_PRESETS` (careful / balanced / fast) with separate `fetch` (reads) and `unfollow` (writes) groups of `{ delayMs, jitterMs, pauseEvery, pauseMs }`. `resolveConfig()` clamps custom values to `MIN` floors so user input can't produce a request flood — preserve those floors when touching this.

### Export parsing

`src/lib/exportReader.js` contains a hand-written streaming zip reader (central directory scan, ZIP64 support, `DecompressionStream` for deflate) that reads only `following.json` and `followers(_N).json` entries, so multi-GB exports with media work without loading the whole file. Split `followers_N.json` files are merged. HTML-format exports are detected and rejected with a message. `compareLists()` produces the `notBack` / `fans` / `mutual` groups consumed by `ResultsView`.

### App state

UI preferences persist via `usePersistentState` (localStorage, failures swallowed). Keys: `itrace:method`, `itrace:speed`, `itrace:custom-speed`, and `ig-tracker-visited-usernames` (legacy key kept on purpose so earlier "reviewed" marks carry over — don't rename it).

### Styling

All app styles live in `src/App.css` and `src/index.css` (plain CSS, no framework). Icons are inline SVGs in `src/components/Icon.jsx`. The overlay has its own separate, inline stylesheet.
