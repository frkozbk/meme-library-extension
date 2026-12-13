## Project notes

This is the browser extension of Meme Library (Chrome, Edge, Firefox; Manifest V3,
plain TypeScript, esbuild). The library it saves into is the web app in the
repository `meme-library`, usually checked out next to this folder. Read
`docs/extension.md` first: it says what the extension does, what it sends, and
why the keyword box is built the way it is.

### Rules

- The machine runs Node 20.15. Do not add packages that need Node 22 or newer
  (check `npm view <pkg> engines` first). That is also why the build is plain
  esbuild and not WXT.
- Nothing private (keywords, suggestions, thumbnails) may ever be put into the
  web page's own DOM. The on-page keyword box is an extension page in a frame
  (`src/panel`), and the extension's buttons ignore events that are not `isTrusted`.
- The access token is handed over only on `/extension/connect` of the configured
  app address, and is only ever sent to that address.
- The extension's look still follows the app's first dark design. The app's look
  has changed since and is not settled (see `PLAN.md` in the web app, UX rule 11);
  do not restyle the extension unless the owner asks.
- Text shown to users is plain and specific: say what happened and what to do.

### Layout

- `src/background` (service worker), `src/content` (the script on web pages; site
  selectors in `src/content/sites`), `src/panel` (the keyword box page),
  `src/popup`, `src/shared`, `src/ui`.
- `web/` holds copies of four files from the web app (`web/README.md`). Never edit
  them here: change them in the web app and run `npm run sync:web`. They must stay
  free of server-only imports there.
- `assets/app-icon.svg` is a copy of the web app's icon; the build draws the
  toolbar icons from it.
- `scripts/build.mjs` builds `dist/chrome` and `dist/firefox`; only the manifest
  differs (`manifest.firefox.json` is laid over `manifest.json`).

### Tests

- `npm test` runs the unit tests (Vitest, files next to the code as `*.test.ts`).
  Pages of X, Instagram and YouTube are hand-written fixtures in `test/fixtures`,
  read with the small stand-in DOM in `test/mini-dom.ts`.
- `npm run e2e` runs the end-to-end suite, which lives in the web app
  (`e2e/suites/extension.ts` there) and uses the fixtures in `test/fixtures` here.
  It needs the web app in `../meme-library` (or `MEME_LIBRARY_DIR`), `npm install`
  in both folders, and `npx playwright-core install chromium` once.
- Site selectors break when the sites change; `npm run check:live` looks at the
  real pages signed out. It needs the internet, so it is never part of `npm test`
  or `npm run e2e`; say in your report what it showed.

Before calling work done, run: `npm run typecheck && npm test && npm run check:web && npm run e2e`.
