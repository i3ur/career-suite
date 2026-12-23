# Home page

`npm start` opens it at http://127.0.0.1:5170 (`--port N`, `--no-open`). It links every app (CV at `/cv`, Evidence Bank at `/bank`, Gap Checker at `/gap`) and shows how many records the Evidence Bank in the data folder holds.

## How it runs

- One process, `src/server/main.ts`: a JSON API under `/api` (each app's part under `/api/cv`, `/api/bank` and `/api/gap`), and Vite for the React page.
- The page reloads when you change its code. The server runs under `tsx watch`, so it restarts when server code changes, in `home/` or in any app or package it uses.
- The list of apps is in `src/products.ts`.

## Other tools

The page can also start, stop and show the log of tools that run on their own port, such as the Gap Checker service (`npm run gap`, port 4310), the Applications dashboard (port 8765) and the Self Education dashboard (port 7878). A dot shows whether something listens on the tool's port.

- A tool the page starts runs in the background, in its own process group. Its pid file and log are in `.run/`.
- Ctrl-C on `npm start` stops the page and every tool it started. `npm run stop` does the same from another terminal.
- `npm run status` shows what runs, with pids.
- Stop on the page, or `npm run stop -- <tool>`, also stops a tool you started yourself. It finds it through `lsof` on the tool's port.

## API

- `GET /api/summary`: `{ bank, tools }`.
- `POST /api/tools/<id>/start|stop`: only from the page itself. Other origins get 403.
- `GET /api/tools/<id>/log`.
- `POST /api/stop`: stops the page and every tool it started, like `npm run stop`.
- `POST /api/gap/report`: the Gap Checker page's report, passed on to the Gap Checker service. Only from the page itself.
