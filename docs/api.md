# API

The UI only talks to the backend through these routes, under `/api`. Errors answer with `{detail}`.

| Method | Path | |
|---|---|---|
| GET | `/api/health` | liveness |
| GET/POST | `/api/providers` | list / add (`name`, `baseUrl`, `apiKey?`) |
| PATCH/DELETE | `/api/providers/{id}` | edit / remove (`apiKey: ""` clears the key) |
| GET | `/api/providers/{id}/models` | the provider's models |
| GET/POST | `/api/chats` | list / create |
| GET/PATCH/DELETE | `/api/chats/{id}` | read with `messages` and `artifacts` / update settings, title or favourite / delete |
| POST | `/api/chats/{id}/restore` | undo a delete (kept for 24 hours) |
| POST | `/api/chats/{id}/messages` | send; streams Server-Sent Events (below) |
| GET | `/api/chats/{id}/stream` | attach to the running reply: everything sent so far, then the rest. 204 when none is running |
| POST | `/api/chats/{id}/stop` | stop the running reply; answers once the partial reply is saved |
| GET | `/api/images/{id}` | an attached image's bytes |
| POST | `/api/uploads` | upload documents for the sandbox (below) |
| GET | `/api/uploads/{id}` | an upload's bytes, as a download |
| GET | `/api/artifacts` | the library: every chat's artifacts, without their content |
| GET | `/api/artifacts/{id}/versions` | every version of an artifact |
| DELETE | `/api/artifacts/{id}` | remove an artifact |
| POST | `/api/artifacts/{id}/pdf` | a report as a PDF, rendered with an installed Chromium browser |
| GET | `/api/artifacts/{id}/file` | a file artifact's file, as a download; `?version=n` for an older one |
| GET | `/api/artifacts/{id}/preview?version=n` | a file artifact's preview: the PDF or image, or a sheet preview's JSON |
| GET/POST | `/api/presets` | list / save (`name`, `providerId`, `model`, `systemPrompt`, `temperature`, `contextWindow`) |
| PATCH/DELETE | `/api/presets/{id}` | change any of those fields / delete |
| GET/POST | `/api/skills` | list / add (`name`, `description`, `instructions`, `enabled`) |
| PATCH/DELETE | `/api/skills/{id}` | change any of those fields / delete. A skill carries `version`, which goes up when its name, description or instructions change |
| GET | `/api/skills/{id}/versions` | every version, newest first: `{version, name, description, instructions, source: "user"\|"assistant", createdAt}` |
| POST | `/api/skills/{id}/versions/{version}/restore` | make that version current again, as a new version; answers the skill |
| GET/PATCH | `/api/settings` | `{searchProvider, hasSearchKey, chatDefaults, preferences}`; PATCH takes `searchProvider` (`duckduckgo`, `brave`, `tavily`), `searchKey` (`""` clears it; never returned), `chatDefaults` (`null` clears it) and `preferences`, an object of the UI's own choices merged into the saved ones (a `null` value forgets that key; 64 KB at most) |

## Sending a message

`POST /api/chats/{id}/messages` takes `{content, providerId, model}`, plus any of:

- `images`: `[{mediaType, data}]`, the bytes in base64. Up to 8 PNG, JPEG, WebP or GIF images of 5 MB each.
- `files`: `[{name, text}]`. Up to 8 text files of 512 KB each.
- `uploadIds`: up to 8 ids from `POST /api/uploads`. Each upload is attached to one message; an id that is unknown,
  already attached or expired answers 422.
- `editMessageId` to replace a message and everything after it, or `regenerate: true` to replace the last reply. Both
  also delete the artifacts the removed replies created and the versions they added. An edited message keeps its
  images, files and uploads.
- `tools`: the enabled tool groups, a subset of `["artifacts", "ask", "web", "sandbox", "skills"]`. Left out, all are enabled; `[]` sends no
  tools.
- `answer: {callId, text}` to answer a pending `ask_user` question, or `answer: {callId, approved}` to approve or reject a
  pending `create_skill` or `edit_skill` change (approving saves it). No user message is created, and the model continues
  in a new assistant message. Sending an ordinary message instead closes the call as skipped.

A chat that already has a reply running answers 409. Closing the connection doesn't stop the reply: it keeps running
and is saved, and `/stream` attaches to it again. `/stop` stops it.

Events, in the order they can occur:

| Event | Data | |
|---|---|---|
| `user` | the saved user message | first, unless regenerating or answering |
| `answered` | `{messageId, part}` | first when the request had `answer`: the question's part, now done |
| `token` | `{delta}` | text; may come before, between and after tool calls |
| `tool_start` | `{id, name}` | the model began a tool call |
| `tool_run` | `{id, name, args}` | arguments complete, the tool is running |
| `artifact` | `{artifact}` | the full artifact after a create, edit or update, or one a command saved, before its `tool_end` |
| `tool_end` | `{part}` | the finished tool part |
| `done` | `{message, title}` | the saved reply. If its last part is pending (`ask_user`, `create_skill`, `edit_skill`), it is waiting for you |
| `error` | `{message}` | instead of `done` |
| `stopped` | `{message}` | instead of `done` when stopped; `null` when nothing had arrived |
| `title` | `{title}` | after `done`, when a summary title was written for the chat |

Assistant messages carry `parts`, the reply in the order it was produced: `{type: "text", text}` and
`{type: "tool", id, name, args, status: "pending"|"done"|"error", result, error?}`. `content` is the text parts joined.
`result` is `{artifactId, title, kind, language, version}` for the artifact tools, `{answer}` for `ask_user`,
`{name}` for `use_skill`, `{skillId, before, after, decision, version}` for `create_skill` and `edit_skill` (`before`
and `after` are `{name, description, instructions}`, `before` is absent for a new skill, `decision` is
`approved`, `rejected` or `skipped` once decided, and `version` is the version an approval saved), `{query, results: [{title, url, snippet}]}` for `web_search`, `{url, title, chars}` for
`fetch_page`, `{exitCode, signal, timedOut, stdout, stderr, artifacts: [{artifactId, title, version}]}` for
`run_command`, `{path, pages}` for `view_file` and `{artifactId, title, version, path}` for `copy_artifact`. It is
`null` while pending and on error.

## Files and uploads

A file artifact has `kind: "file"`, empty `content` and `file: {name, mediaType, size, preview}`, where `name` is its
path under `/workspace` and `preview` is `"pdf"`, `"sheet"`, `"image"` or `null`. Each version carries its own `file`.
A sheet preview is `{sheets: [{name, rows, truncated}]}`: `rows` are the cells as they display, `null` for empty
ones, at most 1,000 rows by 100 columns. File and preview responses are sent with `Content-Security-Policy: sandbox`
and `X-Content-Type-Options: nosniff`.

`POST /api/uploads` takes `multipart/form-data` with one or more `file` fields and answers `[{id, name, mediaType,
size}]`. Only `.docx`, `.xlsx`, `.pptx`, `.pdf` and `.csv` files whose bytes match are taken (422), each up to 20 MB
(413); when one is refused, none is saved. An upload not sent with a message within 24 hours is deleted. User
messages carry their `uploads` in the same shape.

## The sandbox

`run_command` runs in the open UI, not in the server. A window offers itself over the WebSocket `/api/sandbox`: the
server sends `{type: "hello", idleMs}`, then `{type: "run", id, chatId, command, timeoutMs, cwd?, input?, binary?}`
and `{type: "cancel", id}`, and the window answers `{type: "result", id, stdout, stderr, exitCode, signal, timedOut}`
or `{type: "result", id, error}`. `input` is stdin in base64; with `binary`, `stdout` comes back in base64. A command
past its timeout is killed and answers with `timedOut: true` and what it printed until then. The server uses the same
messages to list `/workspace/outputs`, read and write files and render pages for `view_file`. The first window to connect runs every command; the others wait their turn. With no
window open, the call fails. `/api/wisp` is the machines' network: a [Wisp](https://github.com/MercuryWorkshop/wisp-protocol)
v1 proxy that carries TCP to the public internet only.
