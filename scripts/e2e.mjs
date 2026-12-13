// The extension's end-to-end test lives in the web app's repository, because it
// needs the app running: the suite `extension` there builds this checkout, loads
// it into a browser and uses it against the app. This script starts it.
//
//   npm run e2e                           with the web app in ../meme-library
//   MEME_LIBRARY_DIR=path npm run e2e     ... somewhere else
//
// Both folders need `npm install` first, and the browser once:
//   npx playwright-core install chromium

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const app = path.resolve(root, process.env.MEME_LIBRARY_DIR ?? "../meme-library");

if (!fs.existsSync(path.join(app, "e2e/run.ts"))) {
  console.error(`No checkout of the web app at ${app}.`);
  console.error("Put it next to this folder as meme-library, or set MEME_LIBRARY_DIR.");
  process.exit(2);
}

const result = spawnSync("npm", ["run", "e2e", "--", "extension"], {
  cwd: app,
  env: { ...process.env, MEME_EXTENSION_DIR: root },
  stdio: "inherit",
  // npm is a .cmd file on Windows.
  shell: process.platform === "win32",
});
process.exit(result.status ?? 1);
