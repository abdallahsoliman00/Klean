# Using Klean

## Running it

### The desktop app

Open it like any other app. It starts Klean's server out of sight on a free port, shows Klean in its window, and stops
the server when you close the last window. Starting it again while it runs brings the open window forward.

- **Links** to other sites open in your browser; **Open in new tab** opens another Klean window.
- **Updates** are offered in the banner at the top, as for the single executable. **Update** downloads the new version
  and checks it, and **Restart now** installs and starts it.
- Only the app's window can use its server: the server wants a token that the app makes afresh each time it starts.
- The app isn't signed by Apple or Microsoft yet. On macOS, open it the first time with right-click → **Open**;
  on Windows, choose **More info** → **Run anyway** if SmartScreen stops it.

### The single executable

Run the executable. You can also build and run it from source with `./scripts/run.sh` (`scripts\run.bat` on Windows).

- **The browser opens** at the app's address. Use `--no-browser` to skip that.
- **Double-clicked in a file manager**, Klean opens its own terminal window showing the address and where the
  database is. **Closing that window stops Klean.** On Linux it looks for your desktop's terminal: `$TERMINAL`,
  `xdg-terminal-exec`, Konsole, Ptyxis, GNOME Terminal and others.
- **Started from a terminal**, it stays in that terminal, and Ctrl+C stops it.
- **Already running?** Starting it again just opens the browser at the running copy.
- If an error stops it in its own window, the window waits for Enter so you can read why.
- For a service or autostart entry, use `--headless`: no window and no browser.

## Providers

Open **Providers & settings** (bottom left), then **Add provider**. The base URL is the part before `/models` and
`/responses`.

Any provider that provides an OpenAI compatible endpoint works. Here are some of the most common ones:

| Provider   | Base URL                        |
|------------|---------------------------------|
| OpenRouter | `https://openrouter.ai/api/v1`  |
| OpenAI     | `https://api.openai.com/v1`     |
| Ollama     | `http://localhost:11434/v1`     |
| LM Studio  | `http://localhost:1234/v1`      |
| llama.cpp  | `http://localhost:8080/v1`      |

Models are loaded from `{base}/models`. Use **Reload** in the model picker (Ctrl+K) after pulling new ones. API keys are
kept in the database and never sent to the browser. The `OPENAI_*` environment variables are ignored: each provider
only gets the key saved for it.

Replies use the OpenAI **Responses API** (`POST {base}/responses`, streamed) with `store: false`, so the provider keeps
no copy. A provider that only has Chat Completions is used through `/chat/completions` instead.

## Options

| Flag           | Environment variable | Default |
|----------------|----------------------|---------|
| `--port`       | `KLEAN_PORT`         | `8787` |
| `--host`       | `KLEAN_HOST`         | `127.0.0.1` (this computer only) |
| `--db`         | `KLEAN_DB`           | the per-user data folder, below |
| `--frontend`   | `KLEAN_FRONTEND`     | the built-in UI; a folder path serves that instead, `none` serves the API only |
| `--no-browser` | `KLEAN_NO_BROWSER=1` | off |
| `--headless`   |                      | off (no browser, no terminal window) |
| `--managed`    |                      | off; how the desktop app runs it: headless, never updates itself, and stops when its standard input closes. Needs `KLEAN_TOKEN` |
|                | `KLEAN_TOKEN`        | none; when set, every request needs it, as `Authorization: Bearer <token>` or from the cookie that opening `/api/session?token=<token>` sets |
|                | `KLEAN_CORS`         | `*` |

Example: `./klean --port 9000 --db ~/chats.db`

## Where chats are stored

The database lives in a per-user folder rather than next to the executable, so the executable can be moved, renamed or
replaced without losing anything:

| OS      | Default database |
|---------|------------------|
| Linux   | `~/.local/share/klean/klean.db` (or `$XDG_DATA_HOME/klean/`) |
| macOS   | `~/Library/Application Support/Klean/klean.db` |
| Windows | `%LOCALAPPDATA%\Klean\klean.db` |


## Tools

The model can call tools while it answers. The composer switches five groups on and off:

| Group | Tool | What it does |
|---|---|---|
| `artifacts` | `create_artifact` | Puts a page, SVG, document or source file in the side panel |
| | `create_report` | Writes a printable report, shown as A4 pages and downloaded as a PDF |
| | `edit_artifact` | Changes part of an artifact by replacing exact passages, each one unique in the file |
| | `update_artifact` | Rewrites an artifact whole |
| `ask` | `ask_user` | Asks you a question with up to four options and waits for your answer |
| `web` | `web_search` | The top six results (title, URL, snippet) |
| | `fetch_page` | Downloads a page and returns its readable text |
| `sandbox` | `run_command` | Runs a shell command in the chat's own Linux machine; files it writes to `outputs/` become artifacts |
| | `view_file` | Shows the model an image or up to five PDF pages from the machine, to check what it made |
| | `copy_artifact` | Copies an artifact (any version) into the machine, to work on with commands |
| `skills` | `create_skill` | Suggests a new skill, shown in the chat for you to save or reject |
| | `edit_skill` | Suggests a change to one of your enabled skills (instructions, description or name), shown as a diff to approve or reject |

`use_skill` is offered whenever you have enabled skills (Settings → Skills): instructions you saved for a kind of task.

With **Improve skills** on, the model suggests a skill when you correct how it does a task a skill covers, or when a
workflow is clearly worth keeping. Nothing is saved until you approve it; sending a message instead leaves it unsaved.
Every saved change is a new version of the skill:

- **Revert** on a saved change in the chat takes the skill back to before it (a new skill is deleted).
- **Version history** under a skill in Settings shows every version, who saved it and what it changed, and restores any
  of them as a new version.
- **Export** (in the editor, or the download icon on a skill in the list) saves the skill as a SKILL.md that
  **Import SKILL.md** reads back.

- Every change to an artifact is a new version. Older ones stay in the panel's tabs, and the library (below **New chat**)
  lists the artifacts of every chat.
- **Web search** uses DuckDuckGo by default, which needs no key but sometimes turns automated requests away. For
  dependable search, pick Brave Search or Tavily in settings and save an API key for it.
- **Page fetching runs on your computer**, so it only fetches `http(s)` URLs on the public internet. Loopback,
  private-network and link-local addresses are refused, even when a public name or a redirect leads to one.
- **Commands** run in a Linux machine ([unkernel](https://github.com/pithings/unkernel): Alpine on aarch64, emulated
  in WebAssembly) inside the Klean window, so they only run while Klean is open. Each chat has its own machine with
  Python, numpy, pandas, matplotlib, openpyxl, xlsxwriter, pypdf, reportlab, python-docx and python-pptx, and
  poppler-utils; `sudo apk add` and `pip install` add more. A machine boots on the chat's first command and powers off
  after a minute without one (`SandboxIdleTimeout` in `backend/internal/config/sandbox.go`); its files stay on the
  chat's disk in the browser's storage. Its network reaches the public internet, never your computer or local network.
  A command that runs past its timeout is stopped, and the model still sees what it printed.

### Documents and the workspace

With **Run commands** on, you can attach Word, Excel, PowerPoint, PDF and CSV files (`.docx`, `.xlsx`, `.pptx`,
`.pdf`, `.csv`; up to 8 per message, 20 MB each) to work on in the sandbox. Each is uploaded as soon as you attach it.
Commands run in `/workspace`, on the chat's disk:

| Folder | |
|---|---|
| `/workspace/uploads/` | everything you attached, by name (`report (2).docx` when a chat has two of that name): documents, text files, and images as `image-1.png`, `image-2.jpg`… |
| `/workspace/outputs/` | every file a command writes here becomes an artifact when the command ends |
| `/workspace/artifacts/` | where `copy_artifact` puts its copies |

- An output with a text extension (`.html`, `.svg`, `.md`, `.txt`, source code, `.json`…) that is valid UTF-8 and at
  most 512 KB becomes an ordinary text artifact. Anything else becomes a **file** artifact you can download.
- Writing the same path again adds a version, as an edit does. Outputs over 25 MB aren't saved, and one command saves
  at most 20; the model is told when it went over.
- The panel previews PDFs and images, and shows Excel and CSV files as sheets (the first 1,000 rows and 100 columns,
  with formulas computed). Word and PowerPoint files have no preview: download them to open them.
- The model edits files with commands; `edit_artifact` and `update_artifact` only change text artifacts.
- Editing a message or regenerating a reply removes the artifacts and versions the removed replies made. The files in
  the machine stay as they are.
- Report PDFs are still made by your browser, not in the sandbox (`create_report` and **Download PDF**).
- **Report PDFs** are rendered with Chrome, Chromium, Edge or Brave when one is installed, so their text can be
  selected. Without one, the PDF is made in the page, and each page is an image.
- **Models without tool support:** if the provider rejects the tools, the error says so. Turn the tools off in the
  composer and send again.

## Context

Every request sends the chat's system prompt plus as many recent messages as fit in 75% of the chat's context window.
The rest of the window is left for the reply. Tokens are estimated at about four characters each, and tool calls,
attached files and the tool definitions count too. Older messages stay in the database and in the UI; they just aren't
sent. Set the window per chat from the ring in the top bar.

**Chat settings** (the sliders button in the top bar) holds **presets**: a saved model, system prompt, temperature and
context window. Whatever configuration you used last is what the next new chat starts with.
