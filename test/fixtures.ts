// Loads the hand-written pages in ./fixtures. They stand in for the real
// sites: the unit tests read them with the mini DOM, and the end-to-end suite
// serves the very same files to a real browser under the sites' addresses.

import fs from "node:fs";
import path from "node:path";

const FOLDER = path.join(__dirname, "fixtures");

/** The page with every {{NAME}} replaced. A name without a value is an error, so typos are caught. */
export function loadFixture(name: string, values: Record<string, string> = {}): string {
  const html = fs.readFileSync(path.join(FOLDER, name), "utf8");
  return html.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, key: string) => {
    if (!(key in values)) throw new Error(`${name} needs a value for {{${key}}}`);
    return values[key];
  });
}
