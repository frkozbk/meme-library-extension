# Copies from the web app

The files in this folder are **copies** from the web app's repository
(`meme-library`, folder `src`). They are what the extension and the app must
agree on: the keyword rules, the shapes of the API's answers, the "hint" a
save carries, and the steps of the connect page.

| Here | In the web app |
|---|---|
| `lib/keywords.ts` | `src/lib/keywords.ts` |
| `lib/types.ts` | `src/lib/types.ts` |
| `lib/importers/types.ts` | `src/lib/importers/types.ts` |
| `components/extension/connect-protocol.ts` | `src/components/extension/connect-protocol.ts` |

Do not edit them here. Change them in the web app, then run

```
npm run sync:web
```

with the web app checked out next to this folder (`../meme-library`, or name
the folder: `npm run sync:web -- path/to/meme-library`). `npm run check:web`
says whether the copies still match; the end-to-end run checks it too.

Inside these files, `@/…` means this folder (`tsconfig.json` and
`vitest.config.ts` say so), as it means `src` in the web app.
