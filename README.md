# Meme Library — browser extension

The browser extension of [Meme Library](https://github.com/frkozbk/meme-library)
for Chrome, Edge and Firefox. It saves pictures, videos and posts from any
website into your library and asks for keywords on the spot.

The library itself (the website, the accounts, the API) is the web app in the
`meme-library` repository. This repository holds only the extension.

## Use it

```
npm install
npm run build
```

That writes `dist/chrome` (Chrome, Edge) and `dist/firefox`. Load the folder
into the browser as an unpacked extension, then press **Connect** in its popup.
The steps for each browser, and everything else, are in
[docs/extension.md](docs/extension.md).

The extension talks to the app's production site on Railway
(`https://web-production-d0cbd1c7.up.railway.app`) unless told otherwise: build
with `npm run build -- --app=http://localhost:3000` for a local app (or the dev
environment's address), or change the address in the popup's settings.

## Commands

| Command | What it does |
|---|---|
| `npm run build` | Checks the types and builds both browsers' folders |
| `npm run typecheck` | Checks the types only |
| `npm test` | Unit tests |
| `npm run e2e` | End-to-end test against the web app (needs `../meme-library`) |
| `npm run check:web` | Says whether the files copied from the web app still match it |
| `npm run sync:web` | Copies those files from the web app again |
| `npm run check:live` | Looks at the real X, Instagram and YouTube with the built extension |

## What it shares with the web app

Four files in `web/` are copies from the web app: the keyword rules and the
shapes of what the two send each other. See [web/README.md](web/README.md).
The icon in `assets/app-icon.svg` is a copy of the app's icon too.
