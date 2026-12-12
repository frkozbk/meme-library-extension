// A very small stand-in for the browser's DOM, for unit tests only.
//
// The project has no DOM library installed, and the functions that read posts
// out of X and Instagram only need a little: finding elements with CSS
// selectors, walking up and down, reading attributes and text. This file
// implements exactly that for hand-written HTML snippets. The same snippets
// are also loaded in a real browser by the end-to-end suite
// (e2e/suites/extension.ts), which is what proves the code against a real DOM.
//
// Supported selectors: tag, #id, .class, [attr], [attr="v"], [attr^="v"],
// [attr$="v"], [attr*="v"], combinations of those, descendant (space) and
// child (>) combinators, and comma-separated lists.

const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decode(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith("#x") || name.startsWith("#X")) return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
    if (name.startsWith("#")) return String.fromCodePoint(Number(name.slice(1)));
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

export class MiniText {
  readonly nodeType = 3;
  parentElement: MiniElement | null = null;
  constructor(public textContent: string) {}
}

type MiniNode = MiniElement | MiniText;

/* ---------- Selectors ---------- */

type AttributeTest = { name: string; operator?: "=" | "^=" | "$=" | "*="; value?: string };
type Compound = { tag?: string; id?: string; classes: string[]; attributes: AttributeTest[] };
type Step = { compound: Compound; /** How this step relates to the one before it. */ combinator: " " | ">" };

function parseCompound(source: string): Compound {
  const compound: Compound = { classes: [], attributes: [] };
  const pattern = /([a-z][a-z0-9-]*|\*)|#([\w-]+)|\.([\w-]+)|\[\s*([\w:-]+)\s*(?:([\^$*]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]*)))?\s*\]/gi;
  let consumed = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    if (match.index !== consumed) break;
    consumed = pattern.lastIndex;
    if (match[1]) compound.tag = match[1] === "*" ? undefined : match[1].toLowerCase();
    else if (match[2]) compound.id = match[2];
    else if (match[3]) compound.classes.push(match[3]);
    else if (match[4]) {
      compound.attributes.push({
        name: match[4].toLowerCase(),
        operator: match[5] as AttributeTest["operator"],
        value: match[5] ? (match[6] ?? match[7] ?? match[8] ?? "") : undefined,
      });
    }
  }
  if (consumed !== source.length) throw new Error(`mini-dom cannot read the selector part "${source}"`);
  return compound;
}

/** Splits on a separator that is outside [brackets] and "quotes". */
function splitOutside(source: string, separator: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = "";
  let current = "";
  for (const char of source) {
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "[") depth += 1;
    else if (char === "]") depth -= 1;
    if (!quote && depth === 0 && separator.test(char)) {
      parts.push(current);
      current = "";
    } else current += char;
  }
  parts.push(current);
  return parts;
}

function parseSelector(source: string): Step[][] {
  return splitOutside(source, /,/).map((alternative) => {
    const steps: Step[] = [];
    let combinator: Step["combinator"] = " ";
    for (const token of splitOutside(alternative.trim().replace(/\s*>\s*/g, " > "), /\s/).filter(Boolean)) {
      if (token === ">") {
        combinator = ">";
        continue;
      }
      steps.push({ compound: parseCompound(token), combinator });
      combinator = " ";
    }
    if (!steps.length) throw new Error(`mini-dom cannot read the selector "${source}"`);
    return steps;
  });
}

function matchesCompound(element: MiniElement, compound: Compound): boolean {
  if (compound.tag && element.localName !== compound.tag) return false;
  if (compound.id && element.getAttribute("id") !== compound.id) return false;
  if (compound.classes.length) {
    const classes = (element.getAttribute("class") ?? "").split(/\s+/);
    if (!compound.classes.every((name) => classes.includes(name))) return false;
  }
  return compound.attributes.every(({ name, operator, value = "" }) => {
    const actual = element.getAttribute(name);
    if (actual === null) return false;
    switch (operator) {
      case undefined:
        return true;
      case "=":
        return actual === value;
      case "^=":
        return value !== "" && actual.startsWith(value);
      case "$=":
        return value !== "" && actual.endsWith(value);
      case "*=":
        return value !== "" && actual.includes(value);
    }
  });
}

function matchesSteps(element: MiniElement, steps: Step[], index = steps.length - 1): boolean {
  if (!matchesCompound(element, steps[index].compound)) return false;
  if (index === 0) return true;
  if (steps[index].combinator === ">") return element.parentElement !== null && matchesSteps(element.parentElement, steps, index - 1);
  for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
    if (matchesSteps(ancestor, steps, index - 1)) return true;
  }
  return false;
}

/* ---------- Elements ---------- */

export class MiniElement {
  readonly nodeType: number = 1;
  readonly childNodes: MiniNode[] = [];
  parentElement: MiniElement | null = null;

  constructor(
    readonly localName: string,
    private readonly attributes: Map<string, string> = new Map(),
  ) {}

  get tagName(): string {
    return this.localName.toUpperCase();
  }

  get children(): MiniElement[] {
    return this.childNodes.filter((node): node is MiniElement => node instanceof MiniElement);
  }

  get textContent(): string {
    return this.childNodes.map((node) => node.textContent).join("");
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name.toLowerCase()) ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name.toLowerCase());
  }

  contains(other: MiniNode | null): boolean {
    for (let node: MiniNode | null = other; node; node = node.parentElement) {
      if (node === this) return true;
    }
    return false;
  }

  matches(selector: string): boolean {
    return parseSelector(selector).some((steps) => matchesSteps(this, steps));
  }

  closest(selector: string): MiniElement | null {
    const alternatives = parseSelector(selector);
    const matching = (node: MiniElement) => node.nodeType === 1 && alternatives.some((steps) => matchesSteps(node, steps));
    if (matching(this)) return this;
    for (let node = this.parentElement; node; node = node.parentElement) {
      if (matching(node)) return node;
    }
    return null;
  }

  /** Every element below this one, in document order. */
  private descendants(out: MiniElement[] = []): MiniElement[] {
    for (const child of this.children) {
      out.push(child);
      child.descendants(out);
    }
    return out;
  }

  querySelectorAll(selector: string): MiniElement[] {
    const alternatives = parseSelector(selector);
    return this.descendants().filter((element) => alternatives.some((steps) => matchesSteps(element, steps)));
  }

  querySelector(selector: string): MiniElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

/** The root of a parsed snippet; it behaves like a document for querySelector. */
export class MiniDocument extends MiniElement {
  override readonly nodeType = 9;
  constructor() {
    super("#document");
  }
}

/* ---------- Parser ---------- */

/**
 * Parses well-formed HTML: every non-void element is closed, attribute values
 * are quoted. That is all the test snippets need.
 */
export function parseHtml(html: string): MiniDocument {
  const root = new MiniDocument();
  const open: MiniElement[] = [root];
  const pattern = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-z][a-z0-9-]*)\s*>|<([a-z][a-z0-9-]*)((?:\s+[^\s"'<>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>=]+))?)*)\s*(\/?)>|([^<]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) !== null) {
    const parent = open[open.length - 1];
    if (match[1]) {
      const name = match[1].toLowerCase();
      if (parent.localName !== name) throw new Error(`mini-dom: </${name}> closes <${parent.localName}>`);
      open.pop();
    } else if (match[2]) {
      const attributes = new Map<string, string>();
      const attributePattern = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>=]+)))?/g;
      let attribute: RegExpExecArray | null;
      while ((attribute = attributePattern.exec(match[3])) !== null) {
        attributes.set(attribute[1].toLowerCase(), decode(attribute[2] ?? attribute[3] ?? attribute[4] ?? ""));
      }
      const element = new MiniElement(match[2].toLowerCase(), attributes);
      element.parentElement = parent;
      parent.childNodes.push(element);
      if (!match[4] && !VOID_TAGS.has(element.localName)) open.push(element);
    } else if (match[5]) {
      const text = new MiniText(decode(match[5]));
      text.parentElement = parent;
      parent.childNodes.push(text);
    }
  }
  if (open.length !== 1) throw new Error(`mini-dom: <${open[open.length - 1].localName}> is never closed`);
  return root;
}

/** Parses a snippet and hands it out typed as the browser's own DOM, which is what the code under test expects. */
export function page(html: string): Document {
  return parseHtml(html) as unknown as Document;
}
