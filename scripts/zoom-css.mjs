/**
 * Build step: the card host scales with CSS `zoom` (display size), and a zoomed element multiplies
 * viewport units by its zoom. Every viewport length in a declaration value is divided by the
 * zoom again, so `90dvh` stays 90 % of the real viewport at every display size.
 */
const UNITS = "vmin|vmax|dvh|dvw|svh|svw|lvh|lvw|vh|vw|vi|vb";
// A unit already followed by the division is left alone, so the rewrite can run twice.
const LENGTH = new RegExp(
  `(?<![\\w.-])(-?(?:\\d+\\.?\\d*|\\.\\d+)(?:${UNITS}))\\b(?!\\s*\\/\\s*var\\(--at-zoom)`,
  "g",
);

const zoomValue = (code) => code.replace(LENGTH, "calc($1 / var(--at-zoom, 1))");

/**
 * Rewrites viewport lengths in declaration values only. Comments and strings are copied as they
 * are; selectors and at-rule preludes (`@media`, `@container`) end at `{` and stay untouched,
 * since media and container queries are not affected by the zoom.
 */
export function zoomCss(css) {
  let out = "";
  // The current segment since the last `{`, `}` or `;`: [text, rewritable] pieces.
  let pieces = [];
  let code = "";
  let depth = 0;
  const keep = (text) => {
    if (code) pieces.push([code, true]);
    code = "";
    pieces.push([text, false]);
  };
  const flush = (declaration) => {
    if (code) pieces.push([code, true]);
    code = "";
    for (const [text, rewritable] of pieces)
      out += rewritable && declaration ? zoomValue(text) : text;
    pieces = [];
  };
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      const stop = end < 0 ? css.length : end + 2;
      keep(css.slice(i, stop));
      i = stop - 1;
    } else if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== ch) j += css[j] === "\\" ? 2 : 1;
      keep(css.slice(i, j + 1));
      i = j;
    } else if (ch === "(") {
      depth++;
      code += ch;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
      code += ch;
    } else if (ch === "{") {
      flush(false);
      out += ch;
      depth = 0;
    } else if ((ch === ";" && depth === 0) || ch === "}") {
      flush(true);
      out += ch;
      if (ch === "}") depth = 0;
    } else code += ch;
  }
  flush(true);
  return out;
}
