---
name: project-overview
description: Describes the demo-react-repo / React Tasks project - what it is, its features, tech stack, and file structure/architecture. Use when the user asks about this repo, how the app works, what features exist, where files live, or how to run or extend the task app.
---

# React Tasks Demo Project Overview

`demo-react-repo` is a small, single-page React task manager ("React Tasks")
that runs directly in the browser with **no build step, no bundler, and no
transpiler**.

## What it is

- A client-side to-do app: add, complete, filter, and clear tasks.
- Tasks persist in the browser's `localStorage` under the key `react-tasks`.
- Uses **htm** tagged template literals instead of JSX, so React renders
  without a compiler: `const html = htm.bind(React.createElement)`.
- React 18, ReactDOM, and htm are vendored as static UMD/global scripts in
  `vendor/` and loaded via `<script>` tags in `index.html`; there is nothing
  to install or bundle.
- `server.mjs` is a dependency-free Node HTTP static file server (default port
  `5175`, override with `PORT`) with development live reload over
  Server-Sent Events.

## Features

- Add task via form input (trimmed, empty input ignored, new tasks prepended).
- Toggle task done/active with an accessible checkbox-style button.
- Delete a single task (hover-revealed on desktop, always visible on touch).
- Filter tasks: All, Active, Done.
- Clear all completed tasks (disabled when none are done).
- Remaining task counter ("N task(s) left") in the header.
- Empty-state messages for the task list.
- Sample tasks seeded on first load when `localStorage` is empty or invalid.
- Persistence: every `tasks` change is serialized to `localStorage`; load is
  defensive (try/catch, array check, fallback to samples).
- Development live reload: `server.mjs` watches `index.html` and `src/` and
  pushes a `reload` SSE event on `/__reload`; `src/live-reload.js` connects via
  `EventSource` and reloads the page.
- Accessibility/styling: `aria-*` labels, `sr-only` labels, `:focus-visible`
  rings, reduced-motion media query, responsive footer at <= 420px.

## Structure

```
index.html          Entry page; links src/index.css and loads vendor scripts then src/app.js and src/live-reload.js
src/app.js          Entire React app: single App component, state, handlers, rendering
src/index.css       All styles (single stylesheet, design tokens via hard-coded colors)
src/live-reload.js  Development-only auto-refresh client (EventSource on /__reload)
server.mjs          Static file server + SSE live reload (GET/HEAD only, MIME lookup, path traversal guard, no-cache)
vendor/             Vendored React 18 / ReactDOM UMD production builds, htm UMD build, licenses
package.json        Scripts (start/dev -> node server.mjs) and pinned dependency versions
README.md           Project summary, run instructions, structure notes
```

## Architecture and data flow

- **Bootstrap**: `index.html` loads React, ReactDOM, htm, `src/app.js`, then
  `src/live-reload.js`. The last line of `app.js` mounts `<App />` into `#root`
  via `ReactDOM.createRoot`.
- **Globals, not modules**: `app.js` is a classic script (no `import`/`export`);
  it relies on global `React` and `ReactDOM` from the vendor scripts.
- **Single component**: `App` owns all state with hooks:
  - `tasks` (`useState(loadTasks)`) - source of truth for all tasks.
  - `draft` (`useState('')`) - controlled text input value.
  - `filter` (`useState('all')`) - current filter (`all` | `active` | `done`).
  - `inputId` (`useId()`) - stable id linking the label and input.
  - `visibleTasks` (`useMemo`) - tasks filtered by `filter`.
  - `remaining` / `completed` - derived counts, not stored.
- **Task shape**: `{ id: string, text: string, done: boolean }`. New ids come
  from `crypto.randomUUID()`; sample ids are `sample-1..3`.
- **Mutations** use functional `setTasks` updates: `addTask`, `toggleTask`,
  `removeTask`, `clearCompleted`.
- **Persistence loop**: `loadTasks()` reads `localStorage` once for initial
  state; a `useEffect` on `[tasks]` writes it back as JSON on every change.
- **Events**: React synthetic/prop events are bound with htm syntax
  (`onClick=${...}`, `onSubmit=${...}`, `onInput=${...}`). Note the input uses
  `onInput` with `event.target.value` rather than `onChange`.
- **Server**: `server.mjs` resolves request paths against the repo root,
  appends `index.html` for trailing `/`, blocks path traversal outside root
  with 403, returns 404 for missing/non-file paths, 405 for non-GET/HEAD, and
  serves files with MIME types from an in-file map and `Cache-Control: no-cache`.
  It does not use a framework.
- **Live reload**: `server.mjs` serves `GET /__reload` as a text/event-stream,
  tracks connected clients, and watches the repo root plus `src/` recursively
  (`fs.watch`). Changes to `.css/.html/.js/.json/.mjs/.svg` files (excluding
  dotfiles and `node_modules`) are debounced 100ms and broadcast as
  `event: reload`; a 15s heartbeat keeps SSE connections alive.
  `src/live-reload.js` connects with `EventSource` and calls
  `window.location.reload()` on each `reload` event.

## Common tasks

- **Run**: `npm start` or `npm run dev` (both `node server.mjs`), then open
  `http://localhost:5175`. Change port with `PORT=8080 npm start` (on Windows
  PowerShell: `$env:PORT=8080; npm start`). Keep the server running while
  editing `index.html` or `src/` to get automatic browser refresh.
- **No install needed**: vendor files are committed; `package.json` only pins
  versions for reference/refreshing vendored libraries.
- **Refresh vendored libs**: `npm install`, copy the UMD builds into `vendor/`,
  update the license files.
- **Adding a feature**: edit `src/app.js` for logic/markup and `src/index.css`
  for styles; keep using the `html` tagged-template pattern and existing
  class-name conventions. There are no tests or lint/typecheck scripts in this
  repo.
