# Chrome extension: save tabs to the library

Manifest V3, plain JS/HTML/CSS, no build step. It sends tabs to the local server (`learn serve`), which adds them exactly like `learn add <url>`.

## How it works

```
Chrome popup  --HTTP-->  learn serve (127.0.0.1:7878)  -->  library/<type>/<id>.md
```

A browser extension can't write files in your repo, so it talks to the local server. For each ticked tab the popup sends `POST /api/items` with the tab's URL and title. The server runs the same code as `learn add`: it creates the item (`on-shelf`, your priority, your tags) and refuses URLs already in the library. Then run `learn build` (or open the web app) to see the new items.

When the popup opens it asks `GET /api/health`. If that fails, saving is disabled and you get the "copy URLs" fallback: paste the URLs into `inbox/inbox.md` and run `/intake`.

## Install

1. Start the server: `learn serve` (listens on `http://127.0.0.1:7878`).
2. Open `chrome://extensions`, turn on **Developer mode**.
3. **Load unpacked** and select this `extension/` folder.
4. Optional: pin the toolbar icon.

Permissions: `tabs`, `storage`, `clipboardWrite`, and host access to `http://127.0.0.1/*` and `http://localhost/*` only.

## Use

Click the toolbar icon.

- **This tab** / **All tabs in window**: a checklist of http(s) tabs. `chrome://`, `about:`, `file://` tabs are left out, and tabs already in the library are shown as "in library: <id>" and unticked. Untick anything you want to skip.
- Pick a **priority** (default `someday`) and optional comma-separated **tags**, then **Save**.
- Each row shows the result: `saved: <id>`, `already in library: <id>` (409), or `error: <message>`.

**Server down?** The popup says "Start the server with `learn serve`" and offers **Copy URLs for inbox/inbox.md**: it copies the ticked URLs, one per line. Paste them into `inbox/inbox.md` and run `/intake` later.

**Options** (⚙ in the popup): server URL, default `http://127.0.0.1:7878`. For another host or port, also add it to `host_permissions` in `manifest.json`.

## API used

`GET /api/health`, `GET /api/items?url=<url>`, `POST /api/items` with `{ source, title, priority, tags }` (201 saved, 409 `{error,id}` duplicate, 400 `{error}`). The server must allow CORS for `chrome-extension://*`.

## Development

- `api.js`: API calls and pure helpers (tested in `test/extension.test.ts`).
- `node extension/mock-server.mjs [port]`: in-memory server implementing the API. It also serves `http://127.0.0.1:<port>/ext/popup.html` with a stubbed `chrome.*`, so the popup can be viewed in any browser tab. Add `?server=http://127.0.0.1:1` to see the offline state.
- `node extension/scripts/make-icons.mjs` regenerates `icons/`.
