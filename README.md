# React Tasks

A small React demo app: add, complete, filter, and clear tasks. Tasks persist to
`localStorage`.

The app has **no build step**. React, ReactDOM, and [htm](https://github.com/developit/htm)
are vendored in `vendor/`, and `server.mjs` is a tiny static file server.

## Run it

```bash
npm start
```

Open http://localhost:5175.

No `npm install` is required. Use `PORT=8080 npm start` to pick a different port.

The dev server watches `index.html` and `src/`, and connected browsers refresh
automatically when those files change.

## Project structure

```
index.html        Entry page; loads the vendored libraries and src/app.js
src/app.js        The React app (components, state, localStorage persistence)
src/index.css     Styles
src/live-reload.js Development-only auto-refresh client
server.mjs        Minimal static server for local development
vendor/           React 18 + ReactDOM UMD builds and htm
```

## Notes

- The app uses htm's JSX-like tagged templates so it can run directly in the
  browser without a compiler.
- The vendored files are unmodified npm distributions; their licenses are in
  `vendor/LICENSE.*`. The versions are pinned in `package.json`. To refresh
  them, run `npm install`, copy the UMD builds into `vendor/`, and update the
  licenses.
