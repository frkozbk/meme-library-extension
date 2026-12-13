// Builds the browser extension from src into
//   dist/chrome   (Chrome, Edge and other Chromium browsers)
//   dist/firefox  (Firefox)
//
//   npm run build                        type-checks, then builds both
//   npm run build -- --no-check          skips the type-check
//   npm run build -- --app=https://…     builds with another default app address
//
// The two builds share all code; only the manifest differs (Firefox runs the
// background as an event page and needs an add-on id).

import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build, transform } from "esbuild";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");

const args = process.argv.slice(2);
const appUrl = args.find((arg) => arg.startsWith("--app="))?.slice("--app=".length) ?? process.env.MEME_LIBRARY_APP_URL ?? "";
const check = !args.includes("--no-check");

const TARGETS = {
  chrome: { esbuild: ["chrome111"] },
  firefox: { esbuild: ["firefox128"] },
};

const ICON_SIZES = [16, 32, 48, 128];

/**
 * CSS that a script imports becomes a string of minified CSS; the script puts
 * it into the shadow root it creates on a page. (The extension's own pages,
 * the popup and the keyword box, get ordinary style sheet files instead.)
 */
const cssAsText = {
  name: "css-as-text",
  setup(pluginBuild) {
    pluginBuild.onLoad({ filter: /\.css$/ }, async (file) => {
      const source = await fs.readFile(file.path, "utf8");
      const { code } = await transform(source, { loader: "css", minify: true });
      return { contents: code.trim(), loader: "text" };
    });
  },
};

/** Applies `patch` on top of `base`; a null value removes the key. */
function merge(base, patch) {
  const out = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete out[key];
    else if (typeof value === "object" && !Array.isArray(value) && typeof out[key] === "object") out[key] = merge(out[key], value);
    else out[key] = value;
  }
  return out;
}

async function folderSize(dir) {
  let total = 0;
  for (const entry of await fs.readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) total += (await fs.stat(path.join(entry.parentPath ?? entry.path, entry.name))).size;
  }
  return total;
}

async function buildTarget(name, manifest, icons) {
  const outdir = path.join(dist, name);
  await fs.rm(outdir, { recursive: true, force: true });
  await fs.mkdir(path.join(outdir, "icons"), { recursive: true });
  await fs.mkdir(path.join(outdir, "fonts"), { recursive: true });

  const shared = {
    bundle: true,
    minify: true,
    target: TARGETS[name].esbuild,
    legalComments: "none",
    charset: "utf8",
    logLevel: "warning",
    absWorkingDir: root,
  };

  // Scripts. Each is one plain file with no imports left, so nothing is loaded at run time.
  await build({
    ...shared,
    entryPoints: {
      background: "src/background/index.ts",
      content: "src/content/index.ts",
      connect: "src/content/connect.ts",
      "x-probe": "src/content/x-probe.ts",
      popup: "src/popup/popup.ts",
      panel: "src/panel/panel.ts",
    },
    outdir,
    format: "iife",
    plugins: [cssAsText],
    define: {
      __TARGET__: JSON.stringify(name),
      __APP_URL__: JSON.stringify(appUrl),
    },
  });

  // The style sheets of the extension's own pages: the popup, and the keyword box that is shown in a
  // frame on web pages. The fonts stay separate files next to them.
  for (const page of ["popup", "panel"]) {
    await build({
      ...shared,
      entryPoints: [`src/${page}/${page}.css`],
      outfile: path.join(outdir, `${page}.css`),
      external: ["fonts/*"],
    });
    await fs.copyFile(path.join(root, `src/${page}/${page}.html`), path.join(outdir, `${page}.html`));
  }

  for (const file of await fs.readdir(path.join(root, "fonts"))) {
    await fs.copyFile(path.join(root, "fonts", file), path.join(outdir, "fonts", file));
  }
  for (const [size, data] of icons) await fs.writeFile(path.join(outdir, "icons", `${size}.png`), data);
  await fs.writeFile(path.join(outdir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

  const scripts = {};
  for (const file of ["background.js", "content.js", "connect.js", "x-probe.js", "popup.js", "panel.js"]) {
    scripts[file] = `${((await fs.stat(path.join(outdir, file))).size / 1024).toFixed(1)} kB`;
  }
  console.log(
    `  ${name}: dist/${name}  (${Math.round((await folderSize(outdir)) / 1024)} kB in all; ${Object.entries(scripts)
      .map(([file, size]) => `${file} ${size}`)
      .join(", ")})`,
  );
}

async function main() {
  if (check) {
    console.log("Checking the extension's types…");
    const result = spawnSync(process.execPath, ["node_modules/typescript/bin/tsc", "--noEmit"], {
      cwd: root,
      stdio: "inherit",
    });
    if (result.status !== 0) {
      console.error("The extension has type errors; nothing was built.");
      process.exit(1);
    }
  }

  const base = JSON.parse(await fs.readFile(path.join(root, "manifest.json"), "utf8"));
  const firefox = JSON.parse(await fs.readFile(path.join(root, "manifest.firefox.json"), "utf8"));

  // Toolbar and store icons, drawn from the app's icon (a copy of assets/app-icon.svg in the web app).
  const art = await fs.readFile(path.join(root, "assets/app-icon.svg"));
  const icons = await Promise.all(
    ICON_SIZES.map(async (size) => [size, await sharp(art, { density: 300 }).resize(size, size).png().toBuffer()]),
  );

  console.log(`Building the extension${appUrl ? ` for ${appUrl}` : ""}…`);
  await buildTarget("chrome", base, icons);
  await buildTarget("firefox", merge(base, firefox), icons);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
