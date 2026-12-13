import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { zoomCss } from "../scripts/zoom-css.mjs";
import { loadCards, makeCard } from "./support/card-harness.mjs";

const compiled = readFileSync(new URL("../dist/mealie-atelier-cards.js", import.meta.url), "utf8");
const style = compiled.slice(
  compiled.indexOf("const STYLE = `<style>"),
  compiled.indexOf("</style>`;"),
);
const VIEWPORT_LENGTH = /\d(?:vmin|vmax|dvh|dvw|svh|svw|lvh|lvw|vh|vw|vi|vb)\b/;

test("viewport lengths in declarations are divided by the display size zoom", () => {
  assert.equal(
    zoomCss("a { max-height: 90dvh; }"),
    "a { max-height: calc(90dvh / var(--at-zoom, 1)); }",
  );
  assert.equal(
    zoomCss("a { height: calc(100dvh - 16px) }"),
    "a { height: calc(calc(100dvh / var(--at-zoom, 1)) - 16px) }",
  );
  assert.equal(
    zoomCss("a { font-size: clamp(23px, 3.5vw, 31px); }"),
    "a { font-size: clamp(23px, calc(3.5vw / var(--at-zoom, 1)), 31px); }",
  );
  assert.equal(
    zoomCss("a { height: min(82dvh, 680px); margin: -5vw; }"),
    "a { height: min(calc(82dvh / var(--at-zoom, 1)), 680px); margin: calc(-5vw / var(--at-zoom, 1)); }",
  );
});

test("media queries, comments and strings keep their viewport units, and the rewrite runs twice safely", () => {
  const css =
    '@media (max-height: 520px) and (min-width: 50vw) {\n  /* 100vh */\n  .a { content: "10vh"; top: 10vh; }\n}\n@container (width < 40vw) { .b { left: 2vw } }';
  const once = zoomCss(css);
  assert.equal(
    once,
    '@media (max-height: 520px) and (min-width: 50vw) {\n  /* 100vh */\n  .a { content: "10vh"; top: calc(10vh / var(--at-zoom, 1)); }\n}\n@container (width < 40vw) { .b { left: calc(2vw / var(--at-zoom, 1)) } }',
  );
  assert.equal(zoomCss(once), once);
  // A comment between declarations sits in the same segment as the next value.
  assert.equal(
    zoomCss(".c { /* was 5vh */ top: 1vh; }"),
    ".c { /* was 5vh */ top: calc(1vh / var(--at-zoom, 1)); }",
  );
});

test("the built card styles keep no raw viewport unit and zoom the host", () => {
  const rest = style
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@(?:media|container)[^{]*\{/g, "{")
    .replaceAll(
      /calc\(-?[\d.]+(?:vmin|vmax|dvh|dvw|svh|svw|lvh|lvw|vh|vw|vi|vb) \/ var\(--at-zoom, 1\)\)/g,
      "",
    );
  assert.doesNotMatch(rest, VIEWPORT_LENGTH);
  assert.match(style, /:host \{[^}]*zoom: var\(--at-zoom, 1\);/);
});

test("print resets --at-zoom over the inline host value, so no viewport length stays divided", () => {
  assert.match(style, /@media print \{\s*:host \{\s*--at-zoom: 1 !important;\s*\}/);
});

/** A card whose host is `width` visual px wide, with a recording style. */
function sized(width, config = {}, local) {
  const card = makeCard(loadCards());
  // Stubs first: setConfig renders, and a render already applies the scale.
  const props = new Map();
  card.style = {
    setProperty: (name, value) => props.set(name, value),
    removeProperty: (name) => props.delete(name),
  };
  card.getBoundingClientRect = () => ({ top: 0, left: 0, width });
  card.setConfig({ type: "custom:mealie-atelier-card", ...config });
  if (local) card._local = local;
  card._applyDisplayScale();
  return { card, zoom: props.get("--at-zoom"), props };
}

test("the display size sets the host zoom, capped so the card never lays out below 320px", () => {
  assert.equal(sized(1024).zoom, undefined);
  assert.equal(sized(1024, { display_size: "large" }).zoom, "1.15");
  assert.equal(sized(1024, { display_size: "xlarge" }).zoom, "1.3");
  assert.equal(sized(1024, {}, { display_size: "xlarge" }).zoom, "1.3");
  assert.equal(sized(375, { display_size: "xlarge" }).zoom, "1.172");
  assert.equal(sized(300, { display_size: "xlarge" }).zoom, undefined);
  assert.equal(sized(1024, { kiosk_mode: true }).zoom, "1.15");
  assert.equal(sized(1024, { display_size: "xlarge" }).card._displayScale(), 1.3);
});

test("a card back at Normal drops the zoom property, and an unchanged scale writes nothing", () => {
  const { card, props } = sized(1024, { display_size: "xlarge" });
  assert.equal(card._applyDisplayScale(), false);
  card._local = { display_size: "normal" };
  assert.equal(card._applyDisplayScale(), true);
  assert.equal(props.has("--at-zoom"), false);
  assert.equal(card._displayScale(), 1);
});

test("the phone rail scrolls by the zoomed card's own px", () => {
  const { card } = sized(1024, { display_size: "xlarge" });
  const rail = {
    scrollLeft: 0,
    scrollWidth: 2000,
    clientWidth: 300,
    getBoundingClientRect: () => ({ left: 0, right: 390 }),
    querySelector: () => ({ getBoundingClientRect: () => ({ left: 130, right: 520 }) }),
  };
  card.shadowRoot.querySelector = (selector) => (selector === ".sidebar .nav" ? rail : null);
  card._revealActiveNav();
  assert.equal(rail.scrollLeft, 130 / 1.3 - 12);
});

test("a control under the cooking bar scrolls by the zoomed card's own px", () => {
  const { card } = makeZoomedCookCard();
  const scroller = { overflowY: "auto", scrollTop: 0, scrollHeight: 1200, clientHeight: 600 };
  card._keepFocusClearOfCookBar({
    parentElement: scroller,
    getBoundingClientRect: () => ({ top: 700, bottom: 752, height: 52 }),
  });
  // 52 visual px under the bar are 40 own px at 1.3, plus the 8px margin.
  assert.equal(scroller.scrollTop, 48);
});

function makeZoomedCookCard() {
  const card = makeCard(
    loadCards({
      globals: { getComputedStyle: (node) => ({ overflowY: node.overflowY ?? "visible" }) },
    }),
  );
  card.getBoundingClientRect = () => ({ width: 1024 });
  card.setConfig({ type: "custom:mealie-atelier-card", display_size: "xlarge" });
  card._applyDisplayScale();
  const bar = { getBoundingClientRect: () => ({ top: 700, bottom: 772 }), contains: () => false };
  card.shadowRoot.querySelector = (selector) => (selector === ".modal .cook-actions" ? bar : null);
  return { card };
}

test("a render applies the scale, and a resized host re-renders only when the scale changes", () => {
  const observers = [];
  class ResizeObserver {
    constructor(fn) {
      this.fn = fn;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
    }
    disconnect() {
      this.target = null;
    }
  }
  const card = makeCard(loadCards({ globals: { ResizeObserver } }));
  const props = new Map();
  card.style = {
    setProperty: (name, value) => props.set(name, value),
    removeProperty: (name) => props.delete(name),
  };
  let width = 1024;
  card.getBoundingClientRect = () => ({ top: 0, left: 0, width });
  card.setConfig({ type: "custom:mealie-atelier-card", display_size: "xlarge" });
  assert.equal(props.get("--at-zoom"), "1.3");
  card.connectedCallback();
  const host = observers.find((o) => o.target === card);
  assert.ok(host, "the host is observed");
  let renders = 0;
  const render = card._render;
  card._render = function () {
    renders++;
    return render.call(this);
  };
  host.fn();
  assert.equal(renders, 0);
  width = 375;
  host.fn();
  assert.equal(renders, 1);
  assert.equal(props.get("--at-zoom"), "1.172");
  card.disconnectedCallback();
  assert.equal(host.target, null);
});

test("the week strip, the book sheet and the picker list measure in the zoomed card's own px", () => {
  const { card } = sized(1024, { display_size: "xlarge" });
  // Week strip: today's column starts 260 visual px right of the strip, which is 200 own px.
  const grid = {
    scrollLeft: 0,
    scrollWidth: 2000,
    clientWidth: 300,
    getBoundingClientRect: () => ({ left: 0, right: 390 }),
    querySelector: () => ({ getBoundingClientRect: () => ({ left: 260, right: 520 }) }),
    querySelectorAll: () => [],
  };
  card.shadowRoot.querySelector = (selector) => (selector === ".week-grid" ? grid : null);
  card._revealToday();
  assert.equal(grid.scrollLeft, 200);
  // Book sheet: a 650 visual px card is 500 own px, narrow enough for the raised sheet.
  const raised = [];
  card._raiseModal = (el) => raised.push(el);
  const sheet = {};
  card.shadowRoot.querySelector = (selector) => (selector === ".book-sheet" ? sheet : null);
  card.getBoundingClientRect = () => ({ width: 650 });
  card._bookAfterRender();
  assert.deepEqual(raised, [sheet]);
  // Picker list: the active option ends 65 visual px below the list, which is 50 own px.
  const option = {
    setAttribute() {},
    toggleAttribute() {},
    getBoundingClientRect: () => ({ top: 300, bottom: 365 }),
  };
  const list = {
    scrollTop: 0,
    scrollHeight: 900,
    clientHeight: 300,
    querySelectorAll: () => [option],
    getBoundingClientRect: () => ({ top: 0, bottom: 300 }),
  };
  card.shadowRoot.querySelector = (selector) =>
    selector === '[data-combobox-list="p"]' ? list : null;
  card._comboboxPaint({ id: "p", open: true, active: 0, items: [{}] });
  assert.equal(list.scrollTop, 50);
});
