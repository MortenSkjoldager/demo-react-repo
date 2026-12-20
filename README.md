# React Tasks

A small React demo app: organize tasks into multiple lists, and add, complete,
filter, and clear tasks. Lists, tasks, and the active list persist to
`localStorage`.

The app has **no build step**. React, ReactDOM, and [htm](https://github.com/developit/htm)
are vendored in `vendor/`, and `server.mjs` is a tiny static file server.

## Run it

```bash
npm start
```

Open http://localhost:5175.

No `npm install` is required. Use `PORT=8080 npm start` to pick a different port.

The dev server binds to loopback (`127.0.0.1`) by default. To make it reachable
from other machines or containers, set `HOST` explicitly, for example
`HOST=0.0.0.0 PORT=8080 npm start`. Static file serving is restricted to the
app's public assets (`index.html`, `src/`, and `vendor/`); repository files and
dotfiles are not served.

The dev server watches `index.html` and `src/`, and connected browsers refresh
automatically when those files change.

## Project structure

```
index.html        Entry page; loads the vendored libraries, task store, and src/app.js
src/task-store.js Pure list/task state and localStorage helpers
src/app.js        The React app (components, state, localStorage persistence)
src/index.css     Styles
src/live-reload.js Development-only auto-refresh client
test/             Node built-in test runner tests for task-store helpers
server.mjs        Minimal static server for local development
vendor/           React 18 + ReactDOM UMD builds and htm
```

Run the tests with `npm test` (Node's built-in test runner, no install
required).

## Notes

- The app uses htm's JSX-like tagged templates so it can run directly in the
  browser without a compiler.
- The vendored files are unmodified npm distributions; their licenses are in
  `vendor/LICENSE.*`. The versions are pinned in `package.json`. To refresh
  them, run `npm install`, copy the UMD builds into `vendor/`, and update the
  licenses.
