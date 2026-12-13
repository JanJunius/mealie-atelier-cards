import assert from "node:assert/strict";
import test from "node:test";
import { loadCards, makeCard } from "./support/card-harness.mjs";

const item = (n) => ({ id: `id-${n}`, slug: `r-${n}`, name: `Recipe ${n}` });
const items = (from, count) => Array.from({ length: count }, (_, i) => item(from + i));
const plain = (value) => JSON.parse(JSON.stringify(value));

/** A card whose recipes endpoint is scripted; `calls` records every recipes request. */
function setup({
  features = { recipe_list_filters: true },
  language = "en",
  config = {},
  respond,
} = {}) {
  const calls = [];
  const cards = loadCards();
  const card = makeCard(cards, {
    permissions: { can_write: true, can_manage: true, features },
    hass: {
      language,
      callWS: async (message) => {
        const { type, ...opts } = message;
        if (type === "mealie_atelier/recipes") {
          calls.push(plain(opts));
          return respond
            ? respond(opts, calls.length)
            : { items: [], total: 0, page: 1, per_page: 24 };
        }
        return {};
      },
    },
  });
  card.setConfig({ type: "custom:mealie-atelier-card", ...config });
  card._providerActive = "atelier";
  card._render = () => {};
  return { card, calls };
}

const badges = (html) => [...html.matchAll(/class="photo-index"[^>]*>([^<]*)</g)].map((m) => m[1]);

test("the recipes request carries the configured page size", async () => {
  const { card, calls } = setup({ config: { page_size: 36 } });
  await card._searchRecipes();
  assert.equal(calls[0].per_page, 36);
  assert.equal("favorites_only" in calls[0], false);
});

test("the heart adds favorites_only to the request", async () => {
  const { card, calls } = setup();
  card._favoritesOnly = true;
  await card._searchRecipes();
  assert.equal(calls[0].favorites_only, true);
});

test("without the feature flag there is no heart and no favorites_only", async () => {
  const { card, calls } = setup({ features: {} });
  card._favoritesOnly = true;
  assert.doesNotMatch(card._recipeTools(), /recipe-fav-filter/);
  await card._searchRecipes();
  assert.equal("favorites_only" in calls[0], false);
});

test("the heart is a pressed-state icon button next to the search", () => {
  const { card } = setup();
  const off = card._recipeTools();
  assert.match(
    off,
    /<div class="search-row"><label class="search">.*<\/label><button class="icon-btn recipe-fav-filter"/s,
  );
  assert.match(off, /aria-pressed="false" aria-label="Show favorites only"/);
  card._favoritesOnly = true;
  assert.match(card._recipeTools(), /aria-pressed="true"/);
});

test("the native provider has no heart", () => {
  const { card } = setup();
  card._providerActive = "home_assistant";
  assert.doesNotMatch(card._recipeTools(), /recipe-fav-filter/);
});

test("badge counts across pages and against the total", () => {
  const { card } = setup();
  card._data = { recipes: { items: items(1, 24), total: 32, page: 1, per_page: 24 } };
  assert.equal(badges(card._recipes())[6], "07 / 32");
  card._data = { recipes: { items: items(25, 8), total: 32, page: 2, per_page: 24 } };
  assert.equal(badges(card._recipes())[0], "25 / 32");
  card._data = { recipes: { items: items(1, 24), total: 120, page: 1, per_page: 24 } };
  assert.equal(badges(card._recipes())[6], "007 / 120");
  card._data = { recipes: { items: items(1, 8) } };
  assert.equal(badges(card._recipes())[6], "07");
  card._query = "x";
  card._data = { recipes: { items: items(1, 5), total: 5, page: 1, per_page: 24 } };
  assert.equal(badges(card._recipes())[0], "01 / 05");
  assert.match(card._recipes(), /<div class="photo-index" aria-hidden="true">/);
});

test("featured lists number against the collection total only while unfiltered", () => {
  const { card } = setup();
  card._data = { recipes: { items: items(1, 10), total: 10 } };
  card._recipesTotal = 10;
  assert.equal(badges(card._recipes(6))[2], "03 / 10");
  card._query = "a";
  assert.equal(badges(card._recipes(6))[2], "03");
});

test("featured lists drop the total when the held answer is not the first page", () => {
  const { card } = setup();
  card._data = { recipes: { items: items(25, 6), total: 32, page: 2, per_page: 24 } };
  card._recipesTotal = 32;
  card._page = 2;
  assert.equal(badges(card._recipes(6))[0], "01");
});

const countFor = (language, total, extra = {}) => {
  const { card } = setup({ language });
  card._data = { recipes: { items: items(1, 3), total, page: 1, per_page: 24 } };
  Object.assign(card, extra);
  return card._recipeCount();
};

test("count line in German", () => {
  assert.equal(countFor("de", 32), "32 Rezepte");
  assert.equal(countFor("de", 1), "1 Rezept");
  assert.equal(countFor("de", 5, { _query: "a", _recipesTotal: 32 }), "5 von 32 Rezepten");
  assert.equal(countFor("de", 1, { _query: "a", _recipesTotal: 32 }), "1 von 32 Rezepten");
  assert.equal(countFor("de", 5, { _query: "a" }), "5 Treffer");
  assert.equal(countFor("de", 1, { _query: "a" }), "1 Treffer");
  assert.equal(countFor("de", 1200), "1.200 Rezepte");
});

test("count line in English", () => {
  assert.equal(countFor("en", 32), "32 recipes");
  assert.equal(countFor("en", 1), "1 recipe");
  assert.equal(countFor("en", 5, { _query: "a", _recipesTotal: 32 }), "5 of 32 recipes");
  assert.equal(countFor("en", 1, { _query: "a", _recipesTotal: 32 }), "1 of 32 recipes");
  assert.equal(countFor("en", 5, { _favoritesOnly: true }), "5 matches");
  assert.equal(countFor("en", 1, { _query: "a" }), "1 match");
  assert.equal(countFor("en", 1200), "1,200 recipes");
});

test("the count line is absent while loading and after a failure", () => {
  const { card } = setup();
  assert.equal(card._recipeCountLine(), "");
  card._data = { recipes: { items: items(1, 3), total: 3 } };
  assert.match(
    card._recipeCountLine(),
    /<p class="recipe-count" aria-live="polite">3 recipes<\/p>/,
  );
  card._loadFailed = true;
  assert.equal(card._recipeCountLine(), "");
  card._loadFailed = false;
  card._failedParts = new Set(["recipes"]);
  assert.equal(card._recipeCountLine(), "");
});

test("the dashboard stat keeps the collection total during a search", async () => {
  const { card } = setup({
    respond: (opts) =>
      opts.search
        ? { items: items(1, 2), total: 2, page: 1, per_page: 24 }
        : { items: items(1, 24), total: 32, page: 1, per_page: 24 },
  });
  await card._searchRecipes();
  card._query = "a";
  await card._searchRecipes();
  assert.equal(card._data.recipes.total, 2);
  assert.match(card._stats(), /<strong>32<\/strong>|>32</);
});

test("toggling the heart flips the state, resets the page and requests again", async () => {
  const { card, calls } = setup();
  card._page = 3;
  const click = () =>
    card._handleClick({ target: { closest: () => ({ dataset: { action: "recipe-favorites" } }) } });
  await click();
  assert.equal(card._favoritesOnly, true);
  assert.equal(card._page, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].favorites_only, true);
  await click();
  assert.equal(card._favoritesOnly, false);
  assert.equal("favorites_only" in calls[1], false);
});

test("a cookbook filter combined with the heart keeps only favorite slugs", async () => {
  const { card, calls } = setup({
    respond: () => ({ items: [item(2), item(4)], total: 2, page: 1, per_page: 60 }),
  });
  card._studioCookbooks = [
    {
      slug: "b",
      queryFilter: {
        parts: [{ attributeName: "tags.id", relationalOperator: "IN", value: ["t1"] }],
      },
    },
  ];
  card._cookbookFilter = "b";
  card._fullCatalog = items(1, 5).map((r) => ({ ...r, tags: [{ id: "t1" }] }));
  assert.equal(card._bookFilterList().length, 5);
  const click = () =>
    card._handleClick({ target: { closest: () => ({ dataset: { action: "recipe-favorites" } }) } });
  await click();
  assert.equal(calls[0].favorites_only, true);
  assert.equal(calls[0].per_page, 60);
  assert.deepEqual([...card._favoriteSlugs], ["r-2", "r-4"]);
  assert.deepEqual(
    card._bookFilterList().map((r) => r.slug),
    ["r-2", "r-4"],
  );
});

test("a favorite write clears the favorite id cache", async () => {
  const { card } = setup({ features: { recipe_feedback: true } });
  card._feedback = { slug: "r-1", rating: 0, favorite: false };
  card._favoriteIds = new Set(["id-1"]);
  card._favoriteSlugs = new Set(["r-1"]);
  assert.equal(await card._pushFeedback("r-1", 0, true), true);
  assert.equal(card._favoriteIds, null);
  assert.equal(card._favoriteSlugs, null);
});

test("a page past the end refetches the last page once", async () => {
  const { card, calls } = setup({
    respond: (opts) =>
      opts.page === 3
        ? { items: [], total: 30, page: 3, per_page: 24 }
        : { items: items(25, 6), total: 30, page: 2, per_page: 24 },
  });
  card._page = 3;
  await card._searchRecipes();
  assert.deepEqual(
    calls.map((c) => c.page),
    [3, 2],
  );
  assert.equal(card._page, 2);
  assert.equal(card._data.recipes.items.length, 6);
});

test("the native provider slices by the page size and counts across pages", () => {
  const { card } = setup({ config: { page_size: 12 } });
  card._providerActive = "home_assistant";
  card._data = { recipes: { items: items(1, 30), total: 30 } };
  assert.equal(card._recipes().match(/class="recipe-tile"/g).length, 12);
  assert.equal(badges(card._recipes())[0], "01 / 30");
  card._page = 3;
  assert.equal(card._recipes().match(/class="recipe-tile"/g).length, 6);
  assert.equal(badges(card._recipes())[0], "25 / 30");
  card._page = 9;
  assert.equal(badges(card._recipes())[0], "25 / 30");
  assert.equal(card._page, 3);
});

test("the favorites empty state names the journal action", () => {
  const { card } = setup();
  card._favoritesOnly = true;
  card._data = { recipes: { items: [], total: 0, page: 1, per_page: 24 } };
  assert.match(card._recipes(), /No favorites yet\. Open a recipe, tap “My cooking notes”/);
  card._query = "kuchen";
  assert.match(card._recipes(), /No favorites found for “kuchen”/);
});
