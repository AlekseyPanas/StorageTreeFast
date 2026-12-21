# StorageTree

A personal inventory you mostly *query* instead of maintain. It runs on your Mac, opens on your
phone over Wi-Fi (scan the QR code), keeps its data in a Google Sheet, and has an AI assistant
that turns "I just looked inside my @red box and found a sleeping bag" into edits you approve.

- **Items view**: the whole inventory as a table (name, placement, tags and your own checklist
  columns, e.g. packing) or as **tiles**. Text shows in full by default; a column's ¶/⋯ toggle cuts
  it to one line. Drag a header's edge to resize a column (double-click to reset). **☑ Checklists**
  shows or hides your checklist columns. **Group by** Section, Type (categories first) and/or Tag,
  in any order, **then sort by** any column; group bars stick to the top while you scroll. All of
  these are remembered per device. Categories are tinted so they stand out.
- **Tree view**: where things are (volume) and what things are made of (matter). Ancestors stay
  pinned at the top while you scroll through their contents. A search filters the tree and joins
  matches to their nearest visible ancestor ("via …").
- **Filter** (the search box) shared by all views: hybrid keyword + meaning search, plus
  qualifiers (below); it hides what does not match.
- **Find** next to it (Ctrl+F / ⌘F), like a browser's find: marks names containing the text among
  the shown items, opens tree branches and groups to reveal them, jumps to the first match, and
  cycles with ‹ › or Enter / Shift+Enter, with a "3 / 12" counter.
- **Assistant**: chat with `@` mentions, photos, and an *AI-prepared edits for your approval*
  list where each edit can be accepted, edited or discarded. It can also record feature requests.
- **History** with undo, **Requests** (feature requests recorded from chat).

## Quick start

```bash
npm install
npm start
```

`npm start` builds the web client and starts the server on port 4780. The terminal prints the
local address and a QR code; scan it with your phone on the same Wi-Fi. The QR link pairs the
phone (other devices on the network are refused).

Until Google is connected, data lives in `data/local-db/` as JSON (your migrated inventory is
already there).

## Setting up the pieces

### 1. Google (storage)

The app uses its own Google login (OAuth, "Desktop app") rather than a service account: service
accounts have no Drive storage of their own, so they cannot save photos into your Drive. The app
asks only for the `drive.file` permission, which covers **only files the app creates itself**.
It cannot see or change any other file, including your original StorageTree sheet.

1. Open <https://console.cloud.google.com/>, create a project (e.g. "StorageTree").
2. **APIs & Services → Library**: enable **Google Sheets API** and **Google Drive API**.
3. **Google Auth Platform → Branding**: fill in an app name and your email. Under **Audience**
   choose *External*, then **Publish app** (to "In production"). With only `drive.file` no
   verification is needed; publishing just stops Google from expiring the login every 7 days.
   You will see an "unverified app" warning when signing in; that is expected for a personal app.
4. **Clients → Create client → Desktop app**. Download the JSON and save it as
   `data/google/oauth-client.json` in this folder.
5. Run:
   ```bash
   npm run google:login
   ```
   Open the printed link and approve.
6. Run:
   ```bash
   npm run google:setup
   ```
   This creates a **StorageTree App** folder in your Drive with the **StorageTree Database**
   sheet and a **Photos** folder.
7. Copy the inventory in:
   ```bash
   npm run storage:copy -- --from json --to google
   ```
   From then on the app uses Google automatically.

### 2. Claude (assistant), on your subscription only

The assistant runs through the Claude Code CLI on this Mac (`claude -p`), signed in with your
claude.ai subscription. It never uses API credits: there is no API code path in the app at all.
Requirements: Claude Code installed and signed in with your claude.ai account (`claude`, then
`/login`). `claude auth status` should show `"authMethod": "claude.ai"`.

How billing safety is enforced (`src/server/adapters/claudeCode/`):
- `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL` and the Bedrock/Vertex/Foundry
  switches are removed from the CLI's environment on every call, even if they are set in `.env`.
- `claude auth status` must report a claude.ai login, checked at startup and every few minutes.
- User and project Claude Code settings are not loaded (`--setting-sources ""`), so no
  `apiKeyHelper` or hook can change how it signs in.
- If a run still reports any API key source, it is killed before it answers, and the assistant is
  disabled with a red notice in the app (and `!!! ASSISTANT REFUSED` in the terminal) until restart.

What Claude Code can do: nothing but the app's own tools (search, look up items, propose edits,
feature requests, view photos), which it reaches over MCP at `/mcp/<one-time token>`. Its built-in
tools (shell, files, web) are switched off. Each chat is one Claude Code session, resumed for every
message; sessions live under `~/.claude/projects/…-data-assistant`.

Optional in `.env`: `CLAUDE_MODEL` (e.g. `opus`, `sonnet`; default is your Claude Code default),
`CLAUDE_EFFORT` (`low` … `max`), `CLAUDE_PATH` (if `claude` is not on PATH).

### 3. Local embeddings (meaning search)

Uses [Ollama](https://ollama.com) with `embeddinggemma` (~600 MB, runs comfortably on a Mac):

```bash
ollama pull embeddinggemma
```

If Ollama is not running, search falls back to keywords only (the search bar says so).

## Search language

| Query | Meaning |
|---|---|
| `red box` | names, contents, tags, sections and notes, by words and by meaning |
| `in:closet` / `in:#376` | definitely inside something named like "closet" / inside item 376 |
| `in?:closet` | …also counting "maybe here" (`?`) placements |
| `tag:paragliding\|hiking` | has any of these tags (`\|` means or; works for `tag:`, `section:`, `kind:`, `in:`, `=`) |
| `section:tech` | listed under a section starting with "tech" |
| `tag:"clothes: shoes"` | quote values with spaces |
| `kind:category` | `place`, `item` or `category` (EEL) |
| `prep1=true`, `packed!=true` | custom column values |
| `has:uncertain` | also `has:photo`, `has:contents`, `has:notes`, `has:issues`, `has:spread`, `has:section` |
| `-tag:body` | a leading `-` negates a qualifier |

Press `/` to jump to the search bar. The **?** button next to it opens the full reference with
examples you can tap (`src/web/lib/searchHelp.ts`).

## Data model

The original sheet's ideas are kept, but formalized so the code can enforce them:

| Original | Now |
|---|---|
| Location name with `pw/ …` | `name` + **Probably contains** (`contents`) |
| `;; description` in a name | `notes` |
| `PLID(s)` with `<id>` for matter parents | **Volume Parents** and **Matter Parents** columns, same syntax |
| UPPERCASE names = fixed volumes | `kind: place` |
| "All Except Explicit Entries: …" | `kind: category` (EEL) |
| Prep checkboxes | custom columns (`prep1`, `prep2`, `prep4`); add your own from the UI |
| Grey divider rows (Container, Tech, …) | **sections**: like tags, but they split the table into segments ("By section"); an item can be in several. Manage them with the **Sections** button. |

**Placement syntax** (both parent columns): `376` inside · `376?` maybe inside ·
`376, 678?` inside 376 and maybe more precisely in 678 · `[562, 778]` spread across ·
`[562, 778]+` spread with stragglers · `790+` · `[(144?, 663?), 163]` nested groups.

**Rules enforced on every change** (`src/server/domain/validation/rules.ts`): placements parse;
parents exist; no item is its own ancestor; everything except EVERYTHING has a parent; custom
column values match their type; text fits in a sheet cell; sections exist. Warnings (not blocking): unknown tags,
duplicate names, and a matter part sitting somewhere its whole is not (the old "check the
whole's volume parents" rule). A change is only refused for errors it *introduces*, so old data
problems never block unrelated edits.

### Suggested improvements (not applied, your call)

- **Category names**: EEL entries are now `kind: category`, so the "All Except Explicit
  Entries:" prefixes (spelled several ways in the data) are redundant. Dropping them would make
  lists and search cleaner.
- **Column names**: rename `prep1/2/4` to what they mean (e.g. per-trip columns); `chg` was
  imported as "CHG (legacy)" because its meaning isn't recorded.
- **Data cleanup**: item #744 points at matter parent 796, which doesn't exist. The migration
  also gave duplicate ids new ids (415 → 813, 461 → 814, 508 → 815).

## Migrating the original sheet

The legacy import reads CSV exports and never touches the original spreadsheet:

```bash
npm run migrate:legacy -- --items Items.csv --tags Tags.csv --target json
```

It writes `data/migration-report.md`, which lists everything it changed (duplicate ids,
repaired brackets) and any remaining rule violations. Add `--ideas Ideas.txt` (the text of the
"Ideas Dump" tab) to keep it as an open feature request.

The sheet's photos are Drive links the app cannot open (it only reaches files it created). To
import them, download each linked photo into a folder, named by its Drive file id
(`<id>.jpg`), then run:

```bash
npm run migrate:photos -- --dir downloaded-photos --target google
```

Each photo is re-uploaded to the app's Photos folder and the item's link is replaced. Links
without a downloaded file are left as they are, so the command can be re-run.

## Feature requests

Ask the assistant to "record this as a feature request". It stores the request in the sheet with
the context it gathered. To hand them to a developer (or to Claude Code):

```bash
npm run requests
```

## Development

```bash
npm run check
```

That runs type checking, lint (naming and size rules included) and tests.

```bash
npm run dev:server
```

```bash
npm run dev:web
```

Those two run the API with reload, and the client with hot reload on 127.0.0.1:5173.

### Architecture

```
src/shared        types and logic used by server and client (items, operations, placement syntax)
src/server
  domain          Inventory graph, OperationApplier, validation rules: pure, no I/O
  services        InventoryService (validate → commit → persist), proposals, chats, feature requests
  search          query language, keyword index (BM25), semantic index, rank fusion
  ai              chat front door, tools, ToolRunner, system prompt; AssistantEngine port
  storage         ports.ts (StorageBackend); json/ and google/ implementations
  adapters        Claude Code engine + subscription guard, MCP tool gateway, Ollama embeddings
  http            Hono routes, access control, presenters
  scripts         login, setup, migration, copy, feature request listing
src/web           Preact client
tests             node:test suites
```

Swappable parts are behind interfaces: `StorageBackend` (`storage/ports.ts`), `AssistantEngine`
(`ai/assistantEngine.ts`) and `EmbeddingModel` (`search/embeddingModel.ts`). Concrete choices are made
in one place, `createDefaultAdapters` in `src/server/appServices.ts`.

### Away from home

The app is reachable only on the same Wi-Fi as the Mac (and only while the Mac is awake). To use
it from anywhere, install [Tailscale](https://tailscale.com) on the Mac and phone. The app then
also shows its Tailscale address.
