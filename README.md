# lumi-web

> **🚧 Work in progress** — lumi is under active development. Features may change, break, or be incomplete.

Web client for [lumi](https://github.com/ViniZap4/lumi) — a local-first, markdown-based note-taking system.

Built with [Svelte 5](https://svelte.dev) and [Vite](https://vite.dev).

## Features

- Password login screen with session persistence (localStorage)
- Modern dark theme
- Folder and note browsing
- Live markdown preview with syntax highlighting
- Yazi-style miller-column browser (parent | folder | preview), same grammar as the TUI
- Real-time sync via WebSocket, authenticated with single-use tickets (falls back to `?token=` on older servers)

## Keyboard (book view)

Folders are derived from note paths. Keys apply outside text fields.

| Key | Browsing columns | Reading a note (after `Enter`) |
|-----|------------------|--------------------------------|
| `j` / `k`, `↓` / `↑` | move cursor (preview follows) | scroll |
| `h` / `←` | parent folder (no-op at the book root) | back to the columns |
| `l` / `→` / `Enter` | enter folder / open note | — |
| `H` / `L` | folder history back / forward | `H`: back to columns + history back |
| `gg` / `G`, `Home` / `End` | first / last row | top / bottom of the note |
| `PgUp` / `PgDn`, `Ctrl-u` / `Ctrl-d` | page / half page | half page (`Ctrl-u`/`Ctrl-d`) |
| `gh`, `zh` | book root ("home") | book root |
| `zp` | toggle the preview column | — |
| `/` | filter the current folder (`Enter` keeps it, `Esc` clears) | — |
| `Esc` | clear filter, else open the book picker | back to the columns |
| `n` / `e` / `dd` / `r` | new note in this folder / edit / delete / refresh | same |
| `g1`–`g9`, `gb`, `⌃⌘1–9` (macOS) | open book N / book picker | same |

Chord rules: `g` and `z` start a 500 ms chord. `gg` keeps meaning "top"
(of the current column), `g1`–`g9`/`gb` keep opening books, `gh` is the
TUI's "home" and `zh` an alias. An unknown second key cancels the chord
and runs normally (`g` then `j` still moves down). Changed from the
flat list: `h` no longer leaves the book at the root (use `Esc` or
`gb`), and `l` enters folders instead of only opening notes.

Mouse: click a folder to enter it, click a note to preview it,
double-click to open; the parent column, the preview column and the
breadcrumb are clickable. Under 720 px only one column is shown, with
the breadcrumb for going up.

## Dev

```bash
npm install
npm run dev       # http://localhost:5173
npm run build     # Production build
```

### Environment Variables

Both are **build-time** variables baked into the bundle by Vite.

| Variable | Default | Description |
|----------|---------|-------------|
| `VITE_LUMI_SERVER_URL` | `http://localhost:8080` | The server the sign-in form suggests. People can still add others, unless it is fixed (below). Changing it requires a rebuild. |
| `VITE_LUMI_SERVER_LOCKED` | `false` | `true` fixes the server: this lumi works only with `VITE_LUMI_SERVER_URL`. Any other value than `true` or `false` fails the build. |

#### Fixed server

With `VITE_LUMI_SERVER_LOCKED=true`:

- The sign-in shows no server field or address. "Add server" becomes "Add account"; several accounts on the one server still work.
- Nothing is sent to another lumi server, whatever asks for it: a link, a single sign-on return, an account already stored in the browser. A link that names another server says so and opens nothing.
- Accounts of other servers already in the browser are not used and not deleted: their offline copies and unsent edits stay, and Settings > Account says how many there are.
- Books federated with other servers work as before: they go through the fixed server.

The build fails with a message when the URL is missing, invalid, plain `http://` to a public host, or still the localhost default.

### Docker

```bash
docker build --build-arg VITE_LUMI_SERVER_URL=http://your-server:8080 \
  -t lumi-web .
docker run -d -p 3000:80 lumi-web

# Only this server, with no option to change it:
docker build --build-arg VITE_LUMI_SERVER_URL=https://lumi.example.com \
  --build-arg VITE_LUMI_SERVER_LOCKED=true -t lumi-web .
```

Both are baked at image build time via `ARG`. Changing them requires a rebuild.

## Headless packages

`packages/` is an npm workspace of UI-free cores the app imports, published
for third parties that want to compute lumi content the same way lumi does
(no DOM, no Svelte, ESM, typed). Each runs the shared
[lumi-spec](https://github.com/ViniZap4/lumi-spec) vectors.

| Package | What |
|---|---|
| [`@lumi/lfm`](packages/lfm/README.md) | LFM helpers: frontmatter split, transclusion fragments and slugs, the embed walk, embed parameters, the task status registry |

```bash
npm run packages:check   # types with no DOM
npm run packages:test    # vectors (skip without spec/; LUMI_SPEC_VECTORS=<dir>)
npm run packages:build   # dist/ (.js + .d.ts); packages:clean removes it
```

The app resolves `@lumi/*` to the TypeScript source (the `lumi-source`
export condition), so there is one source and no build step for dev.

## Admin panel

`admin/` holds the server admin panel: a separate SvelteKit app (own lockfile, tests and Docker image) that talks to the `lumi-server` admin API from its own Node process, so the admin token never reaches the browser. See [admin/README.md](admin/README.md) (pt-BR).

## Documentation

Full docs at [lumi-note.vercel.app/#/docs](https://lumi-note.vercel.app/#/docs).

## Part of lumi

This is a component of the [lumi monorepo](https://github.com/ViniZap4/lumi).