import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { loadCards, makeCard } from "./support/card-harness.mjs";

const recipe = {
  slug: "curry",
  name: "Curry",
  recipeServings: 2,
  recipeIngredient: [],
  recipeInstructions: [
    { text: "Heat the oil" },
    { text: "**Zwiebeln** [schneiden](https://x)\nSecond line" },
    {
      text: "Simmer",
      imageUrls: ["/api/image/a.jpg"],
    },
    { text: "Serve" },
  ],
};

function setup(cards = loadCards()) {
  const card = makeCard(cards, { hass: { language: "en", callWS: async () => ({}) } });
  card._render = () => {};
  card._detail = structuredClone(recipe);
  card._modal = "recipe";
  return { card, cards };
}
const rowOf = (html, i) => {
  const start = html.indexOf(`<div class="recipe-step-row" role="listitem" data-step="${i}">`);
  assert.ok(start >= 0, `row ${i}`);
  const next = html.indexOf('<div class="recipe-step-row"', start + 1);
  return html.slice(start, next < 0 ? undefined : next);
};
const click = (card, action, value, { link = false } = {}) => {
  const el = { dataset: { action, value: String(value) } };
  return card._handleClick({
    target: { closest: (sel) => (sel === "a[href]" ? (link ? {} : null) : el) },
    preventDefault() {},
  });
};

test("a tap on an open step marks it done and folds it to its plain first line", async () => {
  const { card } = setup();
  await click(card, "step-check", 1);
  const row = rowOf(card._modalHtml(), 1);
  assert.match(row, /class="step is-done is-collapsed"/);
  assert.match(row, /<span class="step-line">Zwiebeln schneiden<\/span>/);
  assert.doesNotMatch(row, /step-photos|step-text/);
  assert.match(row, /data-action="step-done"[^>]*aria-pressed="true"/);
  const peek = row.match(
    /class="step-peek icon-btn"[^>]*aria-expanded="false" aria-controls="(step-copy-1)"/,
  );
  assert.ok(peek);
  assert.match(row, /<span class="step-copy" id="step-copy-1">/);
});

test("a folded step with photos drops them until it is expanded", async () => {
  const { card } = setup();
  await click(card, "step-check", 2);
  assert.doesNotMatch(rowOf(card._modalHtml(), 2), /step-photo/);
  await click(card, "step-check", 2);
  assert.match(rowOf(card._modalHtml(), 2), /step-photo/);
});

test("tapping again expands the done step and a third tap folds it", async () => {
  const { card } = setup();
  await click(card, "step-check", 1);
  await click(card, "step-check", 1);
  let row = rowOf(card._modalHtml(), 1);
  assert.match(row, /class="step is-done"/);
  assert.match(row, /aria-expanded="true"/);
  assert.match(row, /step-text/);
  await click(card, "step-check", 1);
  row = rowOf(card._modalHtml(), 1);
  assert.match(row, /is-collapsed/);
  assert.ok(card._checkedSteps.has(1));
});

test("the number button unticks a done step expanded and ticks an open step folded", async () => {
  const { card } = setup();
  await click(card, "step-done", 0);
  assert.match(rowOf(card._modalHtml(), 0), /is-done is-collapsed/);
  await click(card, "step-done", 0);
  const row = rowOf(card._modalHtml(), 0);
  assert.doesNotMatch(row, /is-done|is-collapsed/);
  assert.match(row, /aria-pressed="false"/);
  assert.match(row, /step-text/);
});

test("the chevron toggles the expansion of a done step only", async () => {
  const { card } = setup();
  await click(card, "step-peek", 0);
  assert.equal(card._peekSteps.has(0), false);
  await click(card, "step-done", 0);
  await click(card, "step-peek", 0);
  assert.match(rowOf(card._modalHtml(), 0), /class="step is-done"/);
  await click(card, "step-peek", 0);
  assert.match(rowOf(card._modalHtml(), 0), /is-collapsed/);
});

test("the current step is the first open one, and only while a step is done", async () => {
  const { card } = setup();
  assert.doesNotMatch(card._modalHtml(), /is-current/);
  await click(card, "step-done", 0);
  await click(card, "step-done", 1);
  const html = card._modalHtml();
  assert.equal(html.match(/is-current/g).length, 1);
  assert.match(rowOf(html, 2), /is-current/);
  assert.doesNotMatch(rowOf(html, 3), /is-current/);
});

test("a tap on a link inside an expanded step changes nothing", async () => {
  const { card } = setup();
  await click(card, "step-check", 1);
  await click(card, "step-check", 1);
  await click(card, "step-check", 1, { link: true });
  assert.ok(card._peekSteps.has(1));
  assert.ok(card._checkedSteps.has(1));
});

test("selecting step text does not fold the step", async () => {
  const { card } = setup(
    loadCards({ globals: { getSelection: () => ({ toString: () => "Heat" }) } }),
  );
  await click(card, "step-check", 0);
  assert.equal(card._checkedSteps.has(0), false);
});

test("opening another recipe clears the expanded steps and the resume entry keeps the done ones", async () => {
  const { card, cards } = setup();
  card._recipeResumeTried = true;
  card._ws = async () => structuredClone(recipe);
  card._loadFeedback = async () => {};
  card._render = function () {
    this._recipeRemember();
  };
  await card._openRecipe("curry");
  await click(card, "step-check", 1);
  await click(card, "step-check", 1);
  const saved = JSON.parse(cards.storage.get("mealie-atelier:open-recipe"));
  assert.deepEqual(saved.steps, [1]);
  assert.equal(JSON.stringify(saved).includes("peek"), false);
  await card._openRecipe("curry");
  assert.equal(card._peekSteps.size, 0);
  assert.equal(card._checkedSteps.size, 0);
});

test("the step anchor moves the scroller by the row shift divided by the display scale", () => {
  const { card } = setup(
    loadCards({ globals: { getComputedStyle: () => ({ overflowY: "auto" }) } }),
  );
  const scroller = {
    scrollTop: 500,
    scrollHeight: 2000,
    clientHeight: 600,
    getBoundingClientRect: () => ({ top: 0, bottom: 600, height: 600 }),
  };
  const tops = [400, 160];
  const row = {
    parentElement: scroller,
    getBoundingClientRect: () => ({ top: tops.shift(), bottom: 300, height: 100 }),
  };
  scroller.parentElement = card.shadowRoot;
  card.shadowRoot.querySelector = (sel) => (sel.includes('data-step="1"') ? row : null);
  card._zoomScale = 1.3;
  card._keepStepAnchor(1, () => {}, null);
  assert.equal(scroller.scrollTop, 500 - 240 / 1.3);
});

test("the anchor scrolls a row into view only when the scroller clamped", () => {
  const { card } = setup(
    loadCards({ globals: { getComputedStyle: () => ({ overflowY: "auto" }) } }),
  );
  const make = (max) => {
    let top = 1270;
    const scroller = {
      scrollHeight: 2000,
      clientHeight: 300,
      getBoundingClientRect: () => ({ top: 0, bottom: 300, height: 300 }),
      get scrollTop() {
        return top;
      },
      set scrollTop(v) {
        top = Math.min(max, Math.max(0, v));
      },
    };
    scroller.parentElement = card.shadowRoot;
    const tops = [100, 140];
    const calls = [];
    const row = {
      parentElement: scroller,
      getBoundingClientRect: () => ({
        top: tops.length ? tops.shift() : 100,
        bottom: 360,
        height: 260,
      }),
      scrollIntoView: (opts) => calls.push(opts),
    };
    card.shadowRoot.querySelector = (sel) => (sel.includes('data-step="0"') ? row : null);
    card._zoomScale = 1;
    card._keepStepAnchor(0, () => {}, null);
    return { scroller, calls };
  };
  const free = make(1700);
  assert.equal(free.scroller.scrollTop, 1310);
  assert.equal(free.calls.length, 0, "an expanded row that sticks out below keeps its top");
  const end = make(1280);
  assert.equal(end.scroller.scrollTop, 1280);
  assert.equal(end.calls.length, 1, "a clamped scroller still brings the row into view");
});

test("an unclamped scroller is left alone when the row did not move", () => {
  const { card } = setup(
    loadCards({ globals: { getComputedStyle: () => ({ overflowY: "auto" }) } }),
  );
  const scroller = {
    scrollTop: 90,
    scrollHeight: 2000,
    clientHeight: 600,
    parentElement: card.shadowRoot,
  };
  const row = { parentElement: scroller, getBoundingClientRect: () => ({ top: 200 }) };
  card.shadowRoot.querySelector = () => row;
  card._keepStepAnchor(0, () => {}, null);
  assert.equal(scroller.scrollTop, 90);
});

test("the anchor gives focus back to the activated button without scrolling", () => {
  const { card } = setup();
  const calls = [];
  const button = { focus: (opts) => calls.push(opts) };
  card.shadowRoot.querySelector = (sel) => (sel.startsWith("[data-action") ? button : null);
  card._keepStepAnchor(0, () => {}, '[data-action="step-done"][data-value="0"]');
  assert.equal(JSON.stringify(calls), '[{"preventScroll":true}]');
});

test("the print document keeps link targets while the step line drops them", () => {
  const { buildPrintDocument } = loadCards();
  const html = buildPrintDocument("recipe", {
    recipe: { name: "Curry", recipeInstructions: [{ text: "Cut [onions](https://x.y/z)" }] },
    translate: (key) => key,
    locale: "en",
  });
  assert.match(html, /Cut onions \(https:\/\/x\.y\/z\)/);
});

test("a step summary is preferred for the folded line", async () => {
  const { card } = setup();
  card._detail.recipeInstructions = [{ summary: "**Prep** it", text: "Long text" }];
  await click(card, "step-check", 0);
  assert.match(rowOf(card._modalHtml(), 0), /<span class="step-line">Prep it<\/span>/);
});
