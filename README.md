<p align="center">
  <img src="public/favicon.svg" width="72" height="72" alt="iTrace logo" />
</p>

<h1 align="center">iTrace</h1>

<p align="center">
  <strong>See who doesn’t follow you back on Instagram.</strong><br />
  No sign-up. No password. No server. Everything runs in your browser.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-171716?style=flat-square" alt="MIT license" /></a>
  <img src="https://img.shields.io/badge/React-19-171716?style=flat-square&logo=react" alt="React 19" />
  <img src="https://img.shields.io/badge/Vite-8-171716?style=flat-square&logo=vite" alt="Vite 8" />
  <img src="https://img.shields.io/badge/backend-none-0f7b55?style=flat-square" alt="No backend" />
</p>

---

## Why iTrace?

Most follow-back apps ask for your Instagram password, or send your follower list to their own servers. iTrace doesn’t.

- 🔒 **Your password stays with you.** The live script uses the session you’re already logged in with on instagram.com.
- 🏠 **Your data stays in your browser.** There’s no iTrace server: requests go only to Instagram, and results are cached in your own browser.
- 👀 **You can read every line.** The script is plain, readable JavaScript. View it in the app before you paste it.
- 🐢 **It’s careful by design.** Randomized delays, regular breaks, and an automatic stop the moment Instagram pushes back.

## Two ways to check

|  | ⚡ **Live on Instagram** *(recommended)* | 📦 **From your data export** |
| --- | --- | --- |
| **How** | Paste a script into the DevTools console on instagram.com | Drop Instagram’s “Download your information” `.zip` into the app |
| **Speed** | About a minute | Instagram takes minutes to hours to prepare the export |
| **Device** | Desktop browser | Any device |
| **Profile photos** | ✅ | — |
| **Unfollow from the results** | ✅ in bulk, with pacing | — (opens profiles so you can unfollow by hand) |
| **Requests to Instagram** | Yes, with your own session | None |

### ⚡ Live on Instagram

```
1. Open instagram.com and log in (desktop browser)
2. Open the console     →  ⌘⌥J (Chrome) · ⌘⌥C (Safari) · Ctrl+Shift+J (Windows)
3. Copy the script from iTrace, paste it in, press Enter
4. A panel opens on top of Instagram ✨
```

In the panel you can:

- Browse **Not following back**, **Fans** (they follow you, you don’t follow them) and **Mutual**
- Search, and filter by verified, private, or kept accounts
- ⭐ **Star accounts to keep**, so they’re never included in a bulk unfollow
- Select and unfollow in bulk, with a live countdown and a **Stop** button
- Copy usernames or export them as CSV

Results are cached for 24 hours, so running the script again opens the panel instantly.

> **Chrome says “allow pasting”?** That’s Chrome protecting you from pasting code you don’t trust. Type `allow pasting`, press Enter, then paste again.

### 📦 From your data export

1. In Instagram, go to **Accounts Center → Your information and permissions → Download your information**.
2. Choose **Followers and following**, set the format to **JSON**, and request it.
3. When the email arrives, drop the `.zip` into iTrace. You don’t need to unzip it.

Large accounts get split into `followers_1.json`, `followers_2.json`, …. iTrace merges them for you. It reads only the follower and following files from the zip, so even multi-gigabyte exports with all your photos work fine.

## Staying under Instagram’s limits

Instagram restricts accounts that unfollow too many people too quickly. In practice that’s **around 150 unfollows a day**. iTrace paces every request and gives you four speeds:

| Speed | Between unfollows | Break | 50 unfollows take about |
| --- | --- | --- | --- |
| 🐢 **Careful** | 6 s + up to 3 s random | 45 s every 5 | 13 min |
| ⚖️ **Balanced** *(default)* | 3 s + up to 1.5 s random | 15 s every 5 | 5 min |
| 🐇 **Fast** | 2 s + up to 1 s random | 10 s every 5 | 4 min |
| 🛠️ **Custom** | your call (minimum 1 s) | your call | — |

When Instagram returns a rate limit, iTrace backs off and stops the unfollow run. If that happens, **wait a day** before continuing.

## What leaves your browser?

| Data | Where it goes |
| --- | --- |
| Your followers and following | Loaded from Instagram, cached in **your** browser’s localStorage on instagram.com |
| Your session cookies and tokens | Only to instagram.com, the same as when you use the site normally |
| Anything at all | **Never** to iTrace or anyone else: there’s no server to send it to |

One thing Instagram *can* tell: that the unfollows come from a script. The site’s own Unfollow button also sends click-tracking events, and iTrace doesn’t. That’s why pacing matters.

## Development

```bash
npm install
npm run dev       # start the app at http://localhost:5173
npm run lint
npm run build     # production build → dist/
```

No backend and no test suite. `sample/` has example export files for trying the export flow.

### How it’s put together

```mermaid
flowchart LR
    A[iTrace web app] -- "Copy script<br/>(with your pacing settings)" --> B[DevTools console<br/>on instagram.com]
    B --> C[In-page panel]
    C -- "your session" --> D[(Instagram)]
    E[Export .zip] -- "read in the browser" --> A
```

| Path | What it is |
| --- | --- |
| `src/overlay/itrace-overlay.js` | The console script that runs on instagram.com. It’s standalone: the app imports it as raw text and fills in the pacing config (`__ITRACE_CONFIG__`). |
| `src/lib/script.js` | Speed presets, safety minimums, and script generation. |
| `src/lib/exportReader.js` | Export parsing, including a small streaming zip reader (ZIP64 supported) that reads only the follower and following entries. |
| `src/components/` | The web app UI. |

### When unfollowing breaks

Unfollow uses the same GraphQL mutation as Instagram’s own button (`usePolarisUnfollowMutation`). Its `doc_id` changes when Instagram ships a new web build. If unfollows stop with *“Instagram changed its unfollow request”*:

1. Unfollow someone by hand on instagram.com with DevTools open.
2. In the **Network** tab, filter by `graphql` and find `fb_api_req_friendly_name: usePolarisUnfollowMutation`.
3. Copy its `doc_id` into `UNFOLLOW_DOC_ID` in `src/overlay/itrace-overlay.js`.

## Disclaimer

iTrace isn’t affiliated with Instagram or Meta. Automating actions may go against Instagram’s terms, so use it at your own risk.

## License

[MIT](LICENSE) © Stanley Owen
