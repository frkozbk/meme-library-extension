// Small helpers for building the extension's own interface without a framework.
// Nothing here uses innerHTML: elements are created one by one, which also
// works on pages that forbid HTML strings (Trusted Types).

type Child = Node | string | null | undefined | false;

type Props = {
  class?: string;
  text?: string;
  attrs?: Record<string, string | number | boolean | null | undefined>;
  on?: { [Type in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[Type]) => void };
};

/** Creates an element: h("button", { class: "btn", attrs: { type: "button" } }, "Save"). */
export function h<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[Tag] {
  const element = document.createElement(tag);
  if (props.class) element.className = props.class;
  if (props.text !== undefined) element.textContent = props.text;
  for (const [name, value] of Object.entries(props.attrs ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    element.setAttribute(name, value === true ? "" : String(value));
  }
  for (const [type, listener] of Object.entries(props.on ?? {})) {
    element.addEventListener(type, listener as EventListener);
  }
  append(element, children);
  return element;
}

export function append(parent: Node, children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    parent.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
  }
}

export function clear(parent: Node): void {
  while (parent.firstChild) parent.removeChild(parent.firstChild);
}

/* ---------- Icons ---------- */

type Shape = [tag: "path" | "rect" | "circle", attrs: Record<string, string | number>];
type IconDef = { box: number; shapes: Shape[] };

const BRAND = "#d4f24a";
const BRAND_INK = "#151a05";

const stroke = { fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" };

const ICONS = {
  /** The Meme Library mark in its own colours: two saved tiles, the front one smiling. */
  mark: {
    box: 32,
    shapes: [
      ["rect", { x: 9, y: 3.5, width: 19, height: 19, rx: 5.5, fill: BRAND, opacity: 0.45 }],
      ["rect", { x: 4, y: 9.5, width: 19, height: 19, rx: 5.5, fill: BRAND }],
      ["path", { d: "M9.2 20.4c1.2 1.9 2.7 2.8 4.3 2.8s3.1-.9 4.3-2.8", fill: "none", stroke: BRAND_INK, "stroke-width": 2.1, "stroke-linecap": "round" }],
      ["circle", { cx: 10.2, cy: 15.6, r: 1.45, fill: BRAND_INK }],
      ["circle", { cx: 16.8, cy: 15.6, r: 1.45, fill: BRAND_INK }],
    ],
  },
  /** The mark as a line drawing in the surrounding text colour, for buttons that sit among a site's own. */
  markLine: {
    box: 24,
    shapes: [
      ["path", { ...stroke, "stroke-width": 1.8, d: "M8.6 5.9V5.6A2.9 2.9 0 0 1 11.5 2.7h6.9a2.9 2.9 0 0 1 2.9 2.9v6.9a2.9 2.9 0 0 1-2.9 2.9h-.3" }],
      ["rect", { ...stroke, "stroke-width": 1.8, x: 2.7, y: 8.2, width: 13.1, height: 13.1, rx: 3.3 }],
      ["path", { ...stroke, "stroke-width": 1.6, d: "M6.7 16c.7 1.1 1.5 1.6 2.55 1.6S11.1 17.1 11.8 16" }],
      ["circle", { cx: 7.4, cy: 12.9, r: 1, fill: "currentColor" }],
      ["circle", { cx: 11.1, cy: 12.9, r: 1, fill: "currentColor" }],
    ],
  },
  /** The same drawing with the front tile filled: "saved". */
  markSolid: {
    box: 24,
    shapes: [
      ["path", { ...stroke, "stroke-width": 1.8, d: "M8.6 5.9V5.6A2.9 2.9 0 0 1 11.5 2.7h6.9a2.9 2.9 0 0 1 2.9 2.9v6.9a2.9 2.9 0 0 1-2.9 2.9h-.3" }],
      ["rect", { x: 1.8, y: 7.3, width: 14.9, height: 14.9, rx: 4.1, fill: "currentColor" }],
      ["path", { d: "M6.7 16c.7 1.1 1.5 1.6 2.55 1.6S11.1 17.1 11.8 16", fill: "none", stroke: "var(--ml-on-solid, #151a05)", "stroke-width": 1.6, "stroke-linecap": "round" }],
      ["circle", { cx: 7.4, cy: 12.9, r: 1, fill: "var(--ml-on-solid, #151a05)" }],
      ["circle", { cx: 11.1, cy: 12.9, r: 1, fill: "var(--ml-on-solid, #151a05)" }],
    ],
  },
  check: { box: 24, shapes: [["path", { ...stroke, "stroke-width": 2.6, d: "M5 12.5l4.5 4.5L19 7.5" }]] },
  close: { box: 24, shapes: [["path", { ...stroke, d: "M6 6l12 12M18 6L6 18" }]] },
  alert: {
    box: 24,
    shapes: [
      ["path", { ...stroke, d: "M12 3.5 2.6 19.5h18.8L12 3.5z" }],
      ["path", { ...stroke, d: "M12 10v4.2M12 17.2v.1" }],
    ],
  },
  gear: {
    box: 24,
    shapes: [
      ["circle", { ...stroke, cx: 12, cy: 12, r: 3 }],
      [
        "path",
        {
          ...stroke,
          d: "M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.8H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
        },
      ],
    ],
  },
  external: { box: 24, shapes: [["path", { ...stroke, d: "M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" }]] },
  back: { box: 24, shapes: [["path", { ...stroke, d: "M15 5l-7 7 7 7" }]] },
} satisfies Record<string, IconDef>;

export type IconName = keyof typeof ICONS;

const SVG = "http://www.w3.org/2000/svg";

export function icon(name: IconName, className?: string): SVGSVGElement {
  const def: IconDef = ICONS[name];
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${def.box} ${def.box}`);
  svg.setAttribute("aria-hidden", "true");
  if (className) svg.setAttribute("class", className);
  for (const [tag, attrs] of def.shapes) {
    const shape = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attrs)) shape.setAttribute(key, String(value));
    svg.appendChild(shape);
  }
  return svg;
}

/* ---------- Styles ---------- */

const sheets = new Map<string, CSSStyleSheet>();

/**
 * Puts CSS into a shadow root. Constructed style sheets are used where the
 * browser allows them (they are not subject to a page's rules about inline
 * styles); otherwise a plain <style> element.
 */
export function adoptStyles(root: ShadowRoot, ...css: string[]): void {
  try {
    const adopted = css.map((text) => {
      let sheet = sheets.get(text);
      if (!sheet) {
        sheet = new CSSStyleSheet();
        sheet.replaceSync(text);
        sheets.set(text, sheet);
      }
      return sheet;
    });
    root.adoptedStyleSheets = adopted;
  } catch {
    // Firefox does not let content scripts adopt style sheets.
    for (const text of css) {
      const style = document.createElement("style");
      style.textContent = text;
      root.appendChild(style);
    }
  }
}

/** Sets inline styles that a page's own CSS cannot override. */
export function forceStyles(element: HTMLElement, styles: Record<string, string>): void {
  for (const [name, value] of Object.entries(styles)) element.style.setProperty(name, value, "important");
}
