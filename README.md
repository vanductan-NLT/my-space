# My Space

**Open source** — https://github.com/vanductan-NLT/my-space. Clone it, run it locally (see below) or open a pull request.

```bash
git clone https://github.com/vanductan-NLT/my-space.git
```

A calm, private workspace for writing, visual thinking, focused work, polished screenshots, and daily creative challenges. There are no accounts, application servers, analytics, or content APIs. Documents and boards stay in the browser.

![My Space Write mode — a focused, local-first writing workspace](docs/screenshots/write.png)

## See My Space in action

| Create — map ideas on an infinite canvas | Frame — turn captures into shareable visuals |
| --- | --- |
| ![Create mode with a visual launch map](docs/screenshots/create.png) | ![Frame mode preparing a polished product screenshot](docs/screenshots/frame.png) |
| **Work — protect time for focused sessions** | **Challenge — build momentum one day at a time** |
| ![Work mode with a focus timer and daily progress](docs/screenshots/work.png) | ![Challenge mode tracking Winter Arc habits and streaks](docs/screenshots/challenge.png) |

> Product previews are illustrative and may differ slightly by theme, language, viewport, and browser.

## Routes

- **`/write`** — Notion-style Tiptap editor: page icons, nested pages (sub-pages in a sidebar tree, drag a page onto another to nest it, breadcrumb path, `/page` and `@` links between pages), folders and Favorites, Quick Find (`Ctrl/⌘+P`), Trash with restore and Undo (pages are purged after 30 days), toggle lists, a block handle to add, drag, duplicate or delete blocks, `Tab`/`Shift+Tab` indent, `Alt+Shift+↑/↓` to move blocks, full-width pages, autosave, backup/import, statistics, focus mode, and print-to-PDF.
  - **Live voice transcript** — the 🎤 button writes what is said straight into the page, Notion-style: words being spoken appear in grey where they will go, then become text in paragraphs that start with the elapsed time (`01:35`). It runs until stopped (no time limit) and commits words even when the browser keeps them pending. On desktop Chrome/Edge, **+ Meeting audio** also transcribes Zoom or Google Meet: share the Meet tab with “Share tab audio”, or the entire screen with “Share system audio” for the Zoom app. Speech is converted by the browser's speech service (Google in Chrome, Microsoft in Edge).
  - **Embedded pages** — type `/embed` (or drop an `.html` file on the page) to show an HTML page inside the document, like Notion's embed block: pick a file, paste HTML code, or give a link. The block has reload, download, replace-HTML, "fill the window" (`Esc` to leave) and remove buttons, and its height is dragged (or `↑/↓`) and saved with the document. HTML pages run in a sandboxed iframe (see below) and keep their own data in this browser; a link is a plain iframe with an "Open in new tab" fallback. Removing a block keeps the page, so `Ctrl/⌘+Z` brings it back; a page that no document embeds any more is deleted with its data once it has been idle for 30 days.
  - **Claude artifacts** — `claude.ai` links cannot be shown inside another site (they send `frame-ancestors`), and a browser cannot fetch them from here. Download the artifact's HTML from Claude and embed it as a file. A page saved with the claude.ai runtime block (`<!-- frame-runtime -->…<!-- /frame-runtime -->`) has that block removed, and a built-in stand-in for `window.claude.use("db")` (documents, collections, queries, live snapshots) keeps pages that store data working. Other capabilities (`user`, `mcp`, `sample`…) answer `null`, as they do when a viewer lacks them. Data a live artifact keeps on claude.ai is not copied: the embedded copy starts empty and keeps its own data.
- **`/create`** — official tldraw SDK with local board management, debounced IndexedDB snapshots, JSON import/export, and tldraw's native image/png/PNG tools.
- **`/work`** — responsive TanFlow iframe with loading, timeout/error, retry, and safe external-page fallback.
- **`/frame`** — browser-only screenshot studio with backgrounds, padding, chrome, sizing, copy, and image export.
- **`/health`** — the "Sổ tập Tân" workout log in an iframe (same shell behaviour as `/work`: kept alive while you switch modes, loading/timeout/error/retry, external-tab fallback). It follows this app's theme and language over `postMessage` and its own duplicate controls (title, theme/language buttons) are hidden when embedded. The camera is delegated to the frame so progress photos can be taken inside it.
- **`/challenge`** — lightweight daily creative prompts and progress tracking.
- **`/`** — client redirect to the last opened mode (or Write on first use).

## Architecture and privacy

Next.js App Router provides route-level splitting. The Tiptap editor and tldraw canvas are dynamically loaded only on their routes. Dexie owns a versioned IndexedDB database (`my-space`) with `documents`, `boards`, `pages` (the embedded pages and their HTML) and `pageDocs` (each page's own data, keyed by page id and path) tables. Small UI preferences and last-opened identifiers use `localStorage`. Persistence failures keep the current in-memory state visible and offer an immediate export path.

Pages embedded in a document run with `sandbox="allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads"` and never `allow-same-origin`, so they get an opaque origin: they cannot read this app's documents, boards, `localStorage` or IndexedDB, or navigate the window. They talk to My Space only through a small `postMessage` protocol (`load`, `put`, `del`) whose messages are checked for the frame's window and a strict document-path shape before anything is written. A page can still make its own network requests, so only embed pages you trust.

No document or board content is sent to this Next.js deployment, TanFlow, the workout log, analytics, or AI services. TanFlow and the workout log are separate pages and only load when Work or Health mode is opened. Workout data lives in the workout log's own Google Sheet and Vercel Blob, behind its own password, not in this app.

> Browser/site-data clearing deletes IndexedDB. Export backups regularly.

## Local development

```bash
cp .env.example .env.local
npm install
npm run dev
```

Quality checks:

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_TANFLOW_URL` | No | TanFlow deployment; defaults to `https://tanflow.vercel.app/`. |
| `NEXT_PUBLIC_EXERCISE_URL` | No | Workout log deployment for `/health`; defaults to `https://so-tap-tan.vercel.app/`. |
| `NEXT_PUBLIC_TLDRAW_LICENSE_KEY` | **Production: verify** | Official tldraw SDK license key. Never commit the value. |

## Licensing and deployment gate

The app uses the official `tldraw` npm package, not copied source. tldraw's current SDK releases require compliance with their commercial/production terms; a valid production key may be required to remove the watermark and legally deploy. Review the terms for the exact installed version at [tldraw SDK licensing](https://tldraw.dev/community/license) and set `NEXT_PUBLIC_TLDRAW_LICENSE_KEY` in Vercel. **Do not deploy to production until the owner has confirmed the applicable license and supplied a key when required.**

The build environment used for the initial implementation could not reach external hosts, so TanFlow's live `Content-Security-Policy` / `X-Frame-Options` headers could not be conclusively checked. Before production, run:

```bash
curl -sSIL https://tanflow.vercel.app/ | grep -Ei 'content-security-policy|x-frame-options'
```

If `frame-ancestors` or `X-Frame-Options` disallows this origin, change headers on the owned TanFlow deployment or use the included **Open TanFlow in new tab** fallback. Do not proxy or recreate TanFlow.

## Vercel

1. Import this repository in Vercel.
2. Add the environment variables above for Preview and Production.
3. Run all quality checks.
4. Confirm tldraw licensing and TanFlow iframe policy.
5. Deploy. No database or server storage is required.

## Data formats

Backups are explicit, versioned JSON (`format: "my-space-backup"`, `version: 1`). Board exports wrap a tldraw snapshot in `format: "my-space-board"`. Backups also carry the embedded pages and their data (optional `pages` / `pageDocs`; older backups without them still import). On import a page that is newer here is kept and the backup's copy is added under a new id. Unknown or damaged backups are rejected without mutating IndexedDB. IndexedDB schema changes must add a new Dexie `version(...)` migration rather than editing an earlier version (the embedded-page tables arrived in version 5).

## Known limits

- Browser storage is origin- and profile-specific; private browsing may be ephemeral.
- Markdown/plain-text import intentionally favors safe text over perfect formatting. HTML export is available through the editor and PDF through browser print.
- iframe security failures cannot be observed reliably from cross-origin JavaScript; the timeout and external link are deliberate fallbacks.
- Word/Google Docs compatibility, cloud sync, collaboration, and AI features are out of scope.
