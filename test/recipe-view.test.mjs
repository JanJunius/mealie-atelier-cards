import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadCards, makeCard } from "./support/card-harness.mjs";

const json = (name) =>
  JSON.parse(readFileSync(new URL(`../src/i18n/${name}.json`, import.meta.url), "utf8"));

function open(config = {}, local, language = "en") {
  const cards = loadCards();
  const c = makeCard(cards, { hass: { language, callWS: async () => ({}) } });
  c.setConfig({ type: "custom:mealie-atelier-card", ...config });
  if (local) c._local = local;
  c._detail = {
    slug: "x",
    name: "Test",
    recipeServings: 0,
    recipeIngredient: [],
    recipeInstructions: [{ text: "Do it" }],
  };
  c._data = { recipes: { items: [] }, mealplan: [], shopping: { lists: [], items: [] } };
  c._modal = "recipe";
  return { c, cards };
}

const click = (c, action) =>
  c._handleClick({
    target: { closest: () => ({ dataset: { action } }) },
    preventDefault() {},
  });

test("the recipe dialog is recipe-modal in window view and also is-full in full view", () => {
  const window = open().c._modalHtml();
  assert.match(window, /<div class="modal-backdrop" data-action="backdrop">/);
  assert.match(window, /<div class="modal large recipe-modal"/);
  assert.doesNotMatch(window, /is-full/);
  const full = open({}, { recipe_view: "full" }).c._modalHtml();
  assert.match(full, /<div class="modal-backdrop is-full" data-action="backdrop">/);
  assert.match(full, /<div class="modal large recipe-modal is-full"/);
});

test("the toggle is one text action with a fixed name and the state in aria-pressed", () => {
  for (const language of ["de", "en"]) {
    const label = json(language).recipeFullToggle;
    for (const [local, pressed] of [
      [undefined, "false"],
      [{ recipe_view: "full" }, "true"],
    ]) {
      const html = open({}, local, language).c._modalHtml();
      const buttons =
        html.match(
          /<button class="text-action" type="button" data-action="recipe-view-toggle"[^>]*>/g,
        ) || [];
      assert.equal(buttons.length, 1);
      assert.ok(buttons[0].includes(`aria-pressed="${pressed}"`));
      assert.ok(html.includes(`</svg> ${label}</button>`));
      assert.ok(html.indexOf('data-action="recipe-view-toggle"') < html.indexOf("journal-open"));
    }
  }
});

test("clicking the toggle flips the view, stores it on the device and flips back", async () => {
  const { c, cards } = open();
  await click(c, "recipe-view-toggle");
  assert.equal(c._local.recipe_view, "full");
  assert.equal(JSON.parse(cards.storage.get("mealie-atelier:design")).recipe_view, "full");
  assert.match(c._modalHtml(), /modal large recipe-modal is-full/);
  await click(c, "recipe-view-toggle");
  assert.equal(c._local.recipe_view, "window");
  assert.doesNotMatch(c._modalHtml(), /is-full/);
});

test("the config opens recipes full and the device setting wins", () => {
  assert.match(open({ recipe_view: "full" }).c._modalHtml(), /recipe-modal is-full/);
  const device = open({ recipe_view: "full" }, { recipe_view: "window" }).c._modalHtml();
  assert.doesNotMatch(device, /is-full/);
  assert.match(open({}, { recipe_view: "full" }).c._modalHtml(), /recipe-modal is-full/);
});

test("other dialogs never carry recipe-modal or is-full", () => {
  for (const modal of ["settings", "cook", "create", "plan", "loading"]) {
    const { c } = open({}, { recipe_view: "full" });
    c._modal = modal;
    const html = c._modalHtml();
    assert.doesNotMatch(html, /recipe-modal|is-full/, modal);
  }
});

test("the dialog keeps its stable marker when the backdrop is full", () => {
  const compiled = readFileSync(
    new URL("../dist/mealie-atelier-cards.js", import.meta.url),
    "utf8",
  );
  assert.ok(
    compiled.includes(`.replace('class="modal-backdrop', 'class="modal-backdrop modal-stable')`),
  );
});

test("every recipe dialog rule is scoped to the dialog or the full backdrop", () => {
  const compiled = readFileSync(
    new URL("../dist/mealie-atelier-cards.js", import.meta.url),
    "utf8",
  );
  const source = readFileSync(
    new URL("../src/design-system/recipe-dialog.css", import.meta.url),
    "utf8",
  ).trim();
  assert.ok(compiled.includes(source.split("\n").slice(0, 3).join("\n")));
  const css = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const selectors = [...css.matchAll(/(?:^|[{}])\s*([^{};@]+)\{/g)].map((m) => m[1].trim());
  assert.ok(selectors.length > 20);
  for (const selector of selectors)
    assert.match(selector, /^\.atelier \.modal(-backdrop\.is-full)?\b/, selector);
});
