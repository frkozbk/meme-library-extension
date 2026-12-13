// A few files of the extension are copies from the web app (see web/README.md).
//
//   npm run sync:web                      copies them from ../meme-library
//   npm run sync:web -- path/to/app       ... from another checkout of the web app
//   npm run check:web                     changes nothing; fails when a copy differs
//
// The web app's folder can also be named in MEME_LIBRARY_DIR.

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Paths below `src` in the web app, and below `web` here. */
const FILES = [
  "lib/keywords.ts",
  "lib/types.ts",
  "lib/importers/types.ts",
  "components/extension/connect-protocol.ts",
];

const args = process.argv.slice(2);
const check = args.includes("--check");
const named = args.find((arg) => !arg.startsWith("--"));
const app = path.resolve(root, named ?? process.env.MEME_LIBRARY_DIR ?? "../meme-library");

const read = (file) => fs.readFile(file).catch(() => null);

async function main() {
  if (!(await read(path.join(app, "src/lib/keywords.ts")))) {
    console.error(`No checkout of the web app at ${app}.`);
    console.error("Put it next to this folder as meme-library, or name it: npm run sync:web -- path/to/meme-library");
    process.exit(2);
  }

  const different = [];
  for (const file of FILES) {
    const source = await read(path.join(app, "src", file));
    if (!source) {
      console.error(`The web app has no src/${file} any more. Update the list in scripts/sync-web.mjs and web/README.md.`);
      process.exit(1);
    }
    const copy = await read(path.join(root, "web", file));
    if (copy && copy.equals(source)) continue;
    different.push(file);
    if (!check) {
      await fs.mkdir(path.dirname(path.join(root, "web", file)), { recursive: true });
      await fs.writeFile(path.join(root, "web", file), source);
    }
  }

  if (!different.length) {
    console.log("The copies in web/ match the web app.");
  } else if (check) {
    console.error(`These copies differ from the web app at ${app}:`);
    for (const file of different) console.error(`  web/${file}`);
    console.error("Run npm run sync:web, then npm run typecheck and npm test.");
    process.exit(1);
  } else {
    console.log(`Updated ${different.map((file) => `web/${file}`).join(", ")}.`);
    console.log("Now run npm run typecheck and npm test.");
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
