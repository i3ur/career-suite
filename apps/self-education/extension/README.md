# Chrome extension: save tabs to the library

Manifest V3, plain JS/HTML/CSS, no build step. It sends tabs to the local server (`learn serve`), which adds them exactly like `learn add <url>`.

## How it works

```
Chrome popup  --HTTP-->  learn serve (127.0.0.1:7878)  -->  library/<type>/<id>.md
```

A browser extension can't write files in your repo, so it talks to the local server. For each ticked tab the popup sends `POST /api/items` with the tab's URL and title. The server runs the same code as `learn add`: it creates the item (`on-shelf`, your priority, your tags) and refuses URLs already in the library. Then run `learn build` (or open the web app) to see the new items.

When the popup opens it asks `GET /api/health`. If that fails, saving is disabled and you get the "copy URLs" fallback: paste the URLs into `inbox/inbox.md` and run `/learn-intake`.

## Install

1. Start the server: `learn serve` (listens on `http://127.0.0.1:7878`).
2. Open `chrome://extensions`, turn on **Developer mode**.
3. **Load unpacked** and select this `extension/` folder.
4. Optional: pin the toolbar icon.

Permissions: `tabs`, `storage`, `clipboardWrite`, and host access to `http://127.0.0.1/*` and `http://localhost/*` only.

## Use

Click the toolbar icon.

- **This tab** / **All tabs in window**: a checklist of http(s) tabs. `chrome://`, `about:`, `file://` tabs are left out, and tabs already in the library are shown as "in library: <id>" and unticked. Both modes pre-tick with the same rules (see below). Tick or untick anything before you save.
- Pick a **priority** (default `someday`) and optional comma-separated **tags**, then **Save**.
- Each row shows the result: `saved: <id>`, `already in library: <id>` (409), or `error: <message>`.

**Server down?** The popup says "Start the server with `learn serve`" and offers **Copy URLs for inbox/inbox.md**: it copies the ticked URLs, one per line. Paste them into `inbox/inbox.md` and run `/learn-intake` later.

**Options** (⚙ in the popup): server URL, default `http://127.0.0.1:7878`. For another host or port, also add it to `host_permissions` in `manifest.json`.

## Smart pre-ticking

Only tabs that look like learning material start ticked, in both modes. "All tabs in window" groups the list; "This tab" names the group under the tab instead. The extension never reads page content, only URLs.

| Group | Meaning | Ticked |
|---|---|---|
| **Your call** | Mixed sites: `youtube.com/watch`, `youtu.be`, GitHub repos, Medium, X/Twitter, Reddit | no |
| **Suggested** | Looks like learning material: PDFs, arxiv.org, YouTube playlists, `/blog/`, `/docs/`, `/posts/`, `/articles/`, `/learn/`, `/p/`, `/tutorial...` paths | yes |
| **Other** | Everything else | no |
| **Work / app** (collapsed) | Mail, calendar, chat, Linear, Jira, Notion, GitHub notifications/pulls/issues, localhost, search results, login pages | no |

Each row shows a short reason. Rules live in `rules.js`.

**Learning.** When you Save in All-tabs mode, every shown tab that wasn't already in the library counts as an observation for its site: saved if it was ticked, skipped if not (tabs that failed to save are ignored). Older observations fade (x0.8 per new one). Once a site has 3+ observations:

- saved at least 70% of the time: pre-ticked under Suggested ("you usually save these");
- saved at most 20% of the time: unticked ("you usually skip these");
- otherwise the built-in rules decide.

A site is its hostname without `www.`. On GitHub, Medium, YouTube channels, X and subreddits the account is part of it (`github.com/<owner>`, `medium.com/@user`, `youtube.com/@channel`, `reddit.com/r/<sub>`). Plain `youtube.com/watch` URLs carry no channel, so they always stay in Your call. Learning overrides the rules otherwise.

**Reset.** Options page → "Learned sites" lists each site with counts; reset one site or all. Data is kept in `chrome.storage.local`, on this machine only.

## API used

`GET /api/health`, `GET /api/items?url=<url>`, `POST /api/items` with `{ source, title, priority, tags }` (201 saved, 409 `{error,id}` duplicate, 400 `{error}`). The server must allow CORS for `chrome-extension://*`.

## Development

Paths and commands are relative to `apps/self-education`.

- `rules.js` and `learning.js`: pre-tick rules and per-site learning (tested in `test/extension-rules.test.ts`).
- `api.js`: API calls and pure helpers (tested in `test/extension.test.ts`).
- `node extension/mock-server.mjs [port]`: in-memory server implementing the API. It also serves `http://127.0.0.1:<port>/ext/popup.html` with a stubbed `chrome.*`, so the popup can be viewed in any browser tab. Add `?server=http://127.0.0.1:1` to see the offline state.
- `node extension/scripts/make-icons.mjs` regenerates `icons/`.
