import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadCards, makeCard } from "./support/card-harness.mjs";

const json = (name) =>
  JSON.parse(readFileSync(new URL(`../src/i18n/${name}.json`, import.meta.url), "utf8"));

function card(config = {}, local) {
  const cards = loadCards();
  const c = makeCard(cards);
  c.setConfig({ type: "custom:mealie-atelier-card", ...config });
  if (local) c._local = local;
  return { c, cards };
}

function studio(config, local, language = "en") {
  const { c, cards } = card(config, local);
  c._hass = { language, callWS: async () => ({}) };
  c._modal = "settings";
  c._render();
  return cards.document.markup;
}

test("setConfig rejects invalid display size, recipe view and page size", () => {
  const { c } = card();
  const set = (extra) => c.setConfig({ type: "custom:mealie-atelier-card", ...extra });
  for (const bad of [{ display_size: "huge" }, { recipe_view: "popup" }])
    assert.throws(() => set(bad), /Invalid option/);
  for (const page_size of [0, 61, 2.5, "x"])
    assert.throws(() => set({ page_size }), /Invalid option page_size/);
  for (const display_size of ["normal", "large", "xlarge", ""]) set({ display_size });
  for (const recipe_view of ["window", "full"]) set({ recipe_view });
  for (const page_size of [1, 60]) set({ page_size });
});

test("the display size follows local, config, tablet layout and then normal", () => {
  assert.equal(card().c._displaySize(), "normal");
  assert.equal(card({ kiosk_mode: true }).c._displaySize(), "large");
  assert.equal(card({ kiosk_mode: true, display_size: "normal" }).c._displaySize(), "normal");
  assert.equal(
    card({ display_size: "large" }, { display_size: "xlarge" }).c._displaySize(),
    "xlarge",
  );
  assert.equal(card().c._displayScale(), 1);
});

test("the page size defaults to 24 and keeps a YAML value outside the list", () => {
  assert.equal(card().c._pageSize(), 24);
  assert.equal(card({ page_size: 36 }).c._pageSize(), 36);
  assert.equal(card({ page_size: 36 }, { page_size: 60 }).c._pageSize(), 60);
  assert.equal(card({ page_size: 7 }).c._pageSize(), 7);
  assert.equal(card({}, { page_size: "junk" }).c._pageSize(), 24);
});

test("_setDesign validates the new fields and stores them on the device", () => {
  const { c, cards } = card();
  c._setDesign("page_size", 13);
  assert.equal(c._local.page_size, undefined);
  c._setDesign("page_size", 48);
  assert.equal(JSON.parse(cards.storage.get("mealie-atelier:design")).page_size, 48);
  c._setDesign("display_size", "huge");
  c._setDesign("recipe_view", "popup");
  assert.equal(c._local.display_size, undefined);
  assert.equal(c._local.recipe_view, undefined);
  c._setDesign("display_size", "large");
  c._setDesign("recipe_view", "full");
  assert.equal(c._displaySize(), "large");
  assert.equal(c._recipeView(), "full");
});

const stub = (value) => ({
  dataset: { input: "page-size" },
  value,
  hasAttribute: () => false,
  closest: () => null,
  matches: () => false,
});

test("the page size input resets to page one and ignores an unchanged value", () => {
  const { c } = card();
  let searches = 0;
  c._searchRecipes = async () => (searches += 1);
  c._render = () => {};
  c._page = 3;
  c._handleInput({ target: stub("24") });
  assert.equal(c._page, 3);
  c._handleInput({ target: stub("48") });
  assert.equal(c._page, 1);
  assert.equal(c._pageSize(), 48);
  assert.equal(searches, 1);
});

test("the Design Studio offers display size, recipe view and recipes per page", () => {
  const html = studio({ display_size: "large", recipe_view: "full", page_size: 36 });
  const pressed = (field, value) =>
    new RegExp(`data-field="${field}" data-value="${value}" aria-pressed="true"`).test(html);
  assert.ok(pressed("display_size", "large"));
  assert.ok(!pressed("display_size", "normal"));
  assert.ok(pressed("recipe_view", "full"));
  assert.match(html, /<h3>Display size<\/h3>/);
  assert.match(html, /<h3>Recipe view<\/h3>/);
  assert.match(html, /<option value="36" selected>36<\/option>/);
  assert.ok(pressed("display_size", "large"));
  const kiosk = studio({ kiosk_mode: true });
  assert.match(kiosk, /data-field="display_size" data-value="large" aria-pressed="true"/);
  const odd = studio({ page_size: 7 });
  assert.match(odd, /<option value="7" selected>7<\/option>/);
  assert.doesNotMatch(odd, /<option value="24" selected/);
});

function renderEditor(config, language) {
  const cards = loadCards();
  const editor = new (cards.registry.get("mealie-atelier-card-editor"))();
  Object.defineProperty(editor, "isConnected", { value: true });
  editor._hass = { language };
  editor._wizardMode = false;
  editor._detectNativeEntries();
  editor.setConfig({ type: "custom:mealie-atelier-card", ...config });
  return editor.shadowRoot.innerHTML;
}

test("the card editor has the three new controls and the renamed tablet option", () => {
  const html = renderEditor({ kiosk_mode: true }, "en");
  assert.match(html, /<select id="atelier-display_size"[^>]*>.*?<option value="large" selected >/s);
  assert.match(html, /<select id="atelier-recipe_view"/);
  assert.match(html, /<select id="atelier-page_size"[^>]*>.*?<option value="24" selected >/s);
  assert.ok(html.includes(json("en").editorTabletLayout));
  assert.ok(html.includes(json("en").editorTabletLayoutHint));
  assert.ok(renderEditor({}, "de").includes(json("de").editorTabletLayout));
  assert.match(renderEditor({ display_size: "xlarge" }, "en"), /<option value="xlarge" selected >/);
  assert.equal("editorUseEnlargedTabletLayout" in json("en"), false);
  assert.equal("editorUseEnlargedTabletLayout" in json("de"), false);
});
