# Development

You need Go 1.26+ (https://go.dev/dl/) and Node.js 24+ (https://nodejs.org/). Each script comes as `.sh`, `.bat` and
`.ps1` in `scripts/`.

| Script | What it does |
|---|---|
| `run` | Builds the UI and `./klean`, then starts it |
| `dev` | The Go backend on `:8787` plus the Vite dev server with hot reload on <http://localhost:5173>, using a throwaway database in `.dev/`. `--mock` runs the UI alone against an in-memory mock backend; anything after `--` goes to Vite |
| `check` | Everything CI runs: `gofmt`, `oxlint`, `tsgo --noEmit`, the Vite build, `go vet` and `go test`, then `oxlint` and `tsc` on the desktop app. `--fix` reformats Go and fixes lint findings first. Run it before committing |
| `build` | One self-contained executable per platform in `dist/` (Linux, macOS and Windows; amd64 and arm64) |
| `build-desktop` | The desktop app for this computer, in `desktop/dist/`. `--dir` builds faster, unpacked; `--sidecar-only` only builds the Go server it ships. See below |

Pushing a `v*` tag runs `.github/workflows/release.yml`, which tests, builds every platform and publishes the archives
on GitHub Releases, next to the desktop app's downloads and the `latest*.yml` files its updater reads.

## Desktop app

`desktop/` wraps Klean in an [Electron](https://www.electronjs.org/) window, packaged with
[electron-builder](https://www.electron.build/) (`electron-builder.yml`). To try it without packaging, run
`./scripts/build-desktop.sh --sidecar-only` once, then `npm start` in `desktop/`.

The window doesn't load the UI itself. The app (`desktop/src/`):

1. picks a free port and a random token, and starts the Go server it ships (`klean-server`, in the app's resources)
   with `--managed`, giving it the token in `KLEAN_TOKEN` (`sidecar.ts`);
2. shows `desktop/loading/` until `/api/health` answers, then opens `/api/session?token=…`, which keeps the token in an
   HttpOnly cookie and goes on to the UI (`backend/internal/server/auth.go`);
3. keeps the window on the server's pages, sends other links to the browser, and opens Klean's own links in new windows
   (`window.ts`);
4. closes the server's stdin when it quits. The server then stops as it does on Ctrl+C, and it stops the same way if
   the app crashes.

Updates go through [electron-updater](https://www.electron.build/auto-update) rather than the server: when the UI runs in
the app (`window.kleanDesktop`, from `preload.ts`), the update banner calls the app's `check_update`, `install_update`
and `restart_app` commands (`update.ts`, `frontend/src/api/desktop.ts`). Only the server's pages may call them, and
nothing else is exposed to the pages.

### Releasing it

The release workflow publishes the `latest.yml`, `latest-mac.yml` and `latest-linux.yml` files electron-builder writes
next to the downloads; the updater reads them from the latest release and checks each download against the SHA-512
they list. Updates work on Windows and in the Linux AppImage. macOS only installs updates to apps signed with an Apple
Developer ID, so until the app is signed, macOS users update by downloading the new `.dmg`.

## Layout

```
klean/
├── go.mod                    one Go module for the whole repo (so the UI can be embedded)
├── backend/                  Go: API, SQLite, calls to providers
│   ├── main.go               flags and startup
│   ├── internal/
│   │   ├── config/           every constant the backend uses
│   │   ├── server/           HTTP routes, sending messages, running tools (+ API tests)
│   │   ├── store/            SQLite schema, queries, and where the database lives
│   │   ├── llm/              the openai-go SDK: models, Responses and Chat Completions
│   │   ├── prompt/           which messages fit the context window, and titles
│   │   ├── tools/            tool definitions, web search, page fetching, artifact edits
│   │   ├── pdf/              report PDFs through an installed Chromium browser
│   │   ├── files/            sandbox files: types, names, output listings, sheet previews
│   │   ├── launch/           opens the browser, and a terminal window when double-clicked
│   │   └── fakeprovider/     a fake OpenAI-compatible server for tests
│   └── cmd/fakeprovider/     the same fake server as a program, for UI work
├── desktop/                  the desktop app: Electron runs the backend and shows the UI in a window
│   ├── loading/              the page shown while the backend starts
│   ├── src/                  the app's main process and preload script (TypeScript)
│   ├── icons/                the app's icons
│   └── electron-builder.yml  how it is packaged
└── frontend/                 React + Vite + TypeScript, built into dist/ and embedded into the executable
    ├── embed.go              embeds dist/
    ├── tests/                plain Node tests (npm test)
    └── src/
        ├── config.ts         every timeout, size, limit, default, storage key and endpoint
        ├── api/              the only code that talks to the backend (+ mock/ for UI work alone)
        ├── store/            app state, one slice per concern (zustand)
        ├── components/       one folder per area, each with its own CSS
        ├── hooks/            small reusable behaviours
        ├── lib/              plain helpers: markdown, highlighting, tokens, theme…
        └── styles/           design tokens, base styles, fonts (self-hosted, works offline)
```

The backend's conventions are in [backend/AGENTS.md](../backend/AGENTS.md), the frontend's in
[frontend/AGENTS.md](../frontend/AGENTS.md).

## Frontend

The UI is built into `frontend/dist`, which the executable embeds, so build it before any `go build`, `go vet` or
`go test`: `cd frontend && npm ci && npm run build`.

`run_command`'s machines boot `frontend/public/sandbox/klean.erofs`, which is not in git: build it once with
`./scripts/build-sandbox.sh` (Linux, with podman or docker), and again after changing its package list or the
`unkernel` version. Without it the UI works, but every command fails. The release workflow builds it in its own job.
The image has no LibreOffice (it would more than double its size), so Word and PowerPoint outputs have no preview and
`view_file` shows images and PDFs only. Sheet previews are made by the backend (`backend/internal/files`).

| npm script | What it does |
|---|---|
| `npm run dev` | Vite with hot reload; `/api` goes to the backend on :8787 (`go run ./backend --no-browser`) |
| `npm run dev:mock` | The same, against the in-memory mock backend in `src/api/mock` |
| `npm run typecheck` | `tsgo --noEmit` |
| `npm run lint` | `oxlint` |
| `npm test` | The plain Node tests in `frontend/tests` |

To serve a built copy without rebuilding the executable: `go run ./backend --frontend frontend/dist`. To host the UI on
another origin, start the backend with `--frontend none` and build with
`VITE_KLEAN_API=http://localhost:8787 npm run build`.

Reports are untrusted HTML: they are sanitised with DOMPurify and only shown in a frame sandboxed without
`allow-scripts`, with a Content-Security-Policy that loads nothing from the network (`src/lib/report.ts`).

### The mock backend

In `npm run dev:mock`, these words in a message show each tool's UI: `/artifact`, `/code`, `/svg`, `/md`, `/report`,
`/update`, `/ask`, `/askmany`, `/search`, `/fetch`, `/fail`, `/skill <name>`, with Improve skills on `/newskill <name>`
and `/editskill <name>`, and with Run commands on, `/sheet` (a
command that makes a CSV file artifact, or a new version of it), `/view` and `/copy`. `NOIMAGES` makes the model refuse attached
images and `/notools` makes it refuse tools. In a chat with `/serverpdf`, **Download PDF** returns a PDF as the backend
would; with `/pdffail` the render fails and falls back to the in-page PDF.

## Tests

`./scripts/check.sh` runs everything. The Go tests alone: `go test ./...`, after building the UI.

The tests run against a fake provider that speaks the streaming Responses API. You can point the UI at it too:
`go run ./backend/cmd/fakeprovider 9100`, then use the base URL `http://127.0.0.1:9100/v1`. It answers every message
with the same canned reply, except for these words:

| Word | Effect |
|---|---|
| `/artifact`, `/code`, `/svg`, `/report` | Creates an HTML page, a Python file, an SVG image or a report |
| `/update` | Rewrites the most recent artifact in the chat |
| `/edit old => new` | Edits the most recent artifact, replacing `old` with `new` |
| `/ask` | Asks a question with three options |
| `/skill name` | Loads that skill |
| `/newskill name` | Suggests a new skill with that name |
| `/editskill name old => new` | Suggests a change to that skill, replacing `old` with `new` in its instructions |
| `/search words…` | Searches the web for the words after it |
| `/fetch URL` | Fetches that URL (`https://example.com/` if none is given) |
| `/loop` | Calls a tool on every request, to show the round limit |
| `NOTOOLS` | Rejects the request with a 400 if it carries tools |
| `SLOW`, `FAIL`, `MIDFAIL` | Streams slowly, answers 500, or fails partway through |

The tool words only act when the matching tool group is enabled.
