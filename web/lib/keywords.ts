// Shared by the browser and the server: one definition of what a keyword is.

export const MAX_KEYWORD_LENGTH = 40;
export const MAX_KEYWORDS_PER_MEME = 30;

/** Lower-cased, trimmed, single-spaced, without a leading "#". Empty string when nothing is left. */
export function normalizeKeyword(raw: string): string {
  return raw
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\u0000-\u001f\u007f,;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^#+\s*/, "")
    .slice(0, MAX_KEYWORD_LENGTH)
    .trim();
}

/** Normalizes a list, drops empties and duplicates, keeps the original order. */
export function normalizeKeywords(list: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const keyword = normalizeKeyword(raw);
    if (!keyword || seen.has(keyword)) continue;
    seen.add(keyword);
    out.push(keyword);
    if (out.length >= MAX_KEYWORDS_PER_MEME) break;
  }
  return out;
}

/** Splits typed or pasted text such as "cat, monday; confused" into keywords. */
export function splitKeywordInput(text: string): string[] {
  return normalizeKeywords(text.split(/[,;\n]+/));
}

export type KeywordCount = { name: string; count: number };

/** Every keyword in use with how many memes carry it, most used first. */
export function countKeywords(memes: readonly { keywords: readonly string[] }[]): KeywordCount[] {
  const counts = new Map<string, number>();
  for (const meme of memes) {
    for (const keyword of meme.keywords) counts.set(keyword, (counts.get(keyword) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
