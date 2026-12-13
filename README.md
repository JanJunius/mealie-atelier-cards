<p align="center"><img width="112" alt="Mealie Atelier Cards icon: a cream plate with seven day sections and a card grid" src="https://raw.githubusercontent.com/mealie-atelier/mealie-atelier-cards/main/brand/icon-512.png"></p>

<h1 align="center">Mealie Atelier Cards</h1>

<p align="center"><strong>Your Mealie kitchen, beautifully at home in Home Assistant.</strong><br>Recipes, meal plans, shopping lists and a calm step-by-step cooking mode as dashboard cards, in light and dark, on the wall tablet and on the phone.</p>

<p align="center">
<a href="https://github.com/mealie-atelier/mealie-atelier-cards/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/mealie-atelier/mealie-atelier-cards?style=flat-square&color=3e6b48"></a>
<a href="https://github.com/mealie-atelier/mealie-atelier-cards/actions/workflows/validate.yml"><img alt="Validate" src="https://img.shields.io/github/actions/workflow/status/mealie-atelier/mealie-atelier-cards/validate.yml?branch=main&style=flat-square&label=validate"></a>
<a href="https://hacs.xyz"><img alt="HACS default catalog: Dashboard" src="https://img.shields.io/badge/HACS-default%20%C2%B7%20Dashboard-41BDF5?style=flat-square"></a>
<img alt="Home Assistant 2026.10 or newer" src="https://img.shields.io/badge/Home%20Assistant-2026.10%2B-41BDF5?style=flat-square">
<a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/mealie-atelier/mealie-atelier-cards?style=flat-square"></a>
<br>
<a href="https://github.com/mealie-atelier/mealie-atelier-cards/commits/main"><img alt="Last commit" src="https://img.shields.io/github/last-commit/mealie-atelier/mealie-atelier-cards?style=flat-square&color=3e6b48"></a>
<a href="https://github.com/mealie-recipes/mealie"><img alt="Mealie 3.x" src="https://img.shields.io/badge/Mealie-3.x-E58325?style=flat-square"></a>
<img alt="Languages: German and English" src="https://img.shields.io/badge/languages-DE%20%C2%B7%20EN-555?style=flat-square">
<a href="https://www.youtube.com/watch?v=YHDY8Vc9wKk"><img alt="Setup video, 30 minutes, German" src="https://img.shields.io/badge/video-30%20min-FF0000?style=flat-square&logo=youtube&logoColor=white"></a>
<a href="https://ko-fi.com/allesautomatisch"><img alt="Support on Ko-fi" src="https://img.shields.io/badge/Ko--fi-support-FF5E5B?style=flat-square&logo=kofi&logoColor=white"></a>
<a href="https://www.youtube.com/@alles-automatisch/join"><img alt="Join the YouTube channel" src="https://img.shields.io/badge/YouTube-join-FF0000?style=flat-square&logo=youtube&logoColor=white"></a>
</p>

<p align="center">
<a href="https://mealie.alles-automatisch.de"><strong>Try the live demo</strong></a> ·
<a href="https://alles-automatisch.de/lernen/mealie-atelier">Documentation</a> ·
<a href="https://github.com/mealie-atelier/mealie-atelier-bridge">Mealie Atelier Bridge</a> ·
<a href="https://github.com/orgs/mealie-atelier/discussions">Discussions</a>
</p>

<p align="center"><img width="900" alt="Mealie Atelier kitchen overview in a Home Assistant dashboard, light theme" src="https://raw.githubusercontent.com/mealie-atelier/mealie-atelier-cards/main/assets/screens/dashboard-light.webp"></p>

<p align="center"><sub><a href="#why-mealie-atelier">Why</a> · <a href="#screenshots">Screenshots</a> · <a href="#videos">Videos</a> · <a href="#install">Install</a> · <a href="#card-types">Card types</a> · <a href="#configuration-reference">Configuration</a> · <a href="#features-in-detail">Features</a> · <a href="#standalone-web-app-and-demo">Standalone app</a> · <a href="#documentation">Docs</a> · <a href="#support-the-project">Support</a></sub></p>

## Why Mealie Atelier

[Mealie](https://mealie.io) is a wonderful self-hosted recipe manager. Mealie Atelier brings it into the place your household already looks every day: the Home Assistant dashboard.

- **Cook without the clutter.** A full-screen cooking mode with one step at a time, kitchen timers, step photos and a screen that stays awake. Ingredient amounts follow the servings you cook for, in the recipe, in cooking mode, in print and on the shopping list.
- **Plan the week at a glance.** A weekly planner with a searchable recipe picker; the complete card shows three weeks below each other (with the default seven days). Drag entries to another day (or Alt plus arrow keys) or remove them.
- **Shop together.** Tick items on the phone, even with a weak signal: edits wait on the device and are sent in order when the connection is back.
- **Feels native.** A visual card editor, ten focused card types, German and English, light and dark, compact and comfortable density, three display sizes, your accent color.
- **Safe by design.** Your Mealie token stays on the server, writes respect per-user grants and an optional read-only mode, and every recipe edit is backed up first.

## Screenshots

<p align="center"><img width="400" alt="Recipe collection with photos, dark theme" src="https://raw.githubusercontent.com/mealie-atelier/mealie-atelier-cards/main/assets/screens/recipes-dark.webp"> <img width="400" alt="Recipe details with cooking, nutrition and print actions, light theme" src="https://raw.githubusercontent.com/mealie-atelier/mealie-atelier-cards/main/assets/screens/recipe-light.webp"></p>
<p align="center"><img width="400" alt="Cooking mode with step, timer and photo, dark theme" src="https://raw.githubusercontent.com/mealie-atelier/mealie-atelier-cards/main/assets/screens/cook-dark.webp"> <img width="400" alt="Weekly meal planner, light theme" src="https://raw.githubusercontent.com/mealie-atelier/mealie-atelier-cards/main/assets/screens/mealplan-light.webp"></p>
<p align="center"><img width="400" alt="Shopping list with ticked items, dark theme" src="https://raw.githubusercontent.com/mealie-atelier/mealie-atelier-cards/main/assets/screens/shopping-dark.webp"> <img width="400" alt="Discover questionnaire, light theme" src="https://raw.githubusercontent.com/mealie-atelier/mealie-atelier-cards/main/assets/screens/discover-light.webp"></p>
<p align="center"><img width="820" alt="Four phone screens: overview, recipe, cooking mode and shopping list" src="https://raw.githubusercontent.com/mealie-atelier/mealie-atelier-cards/main/assets/screens/phones.webp"></p>

<sub>All screenshots show fictional sample recipes in a disposable Home Assistant 2026.11 test instance. Photos are credited in the [demo catalog](demo/data/recipes.json).</sub>

## Videos

Mealie Atelier has its own video on the Alles Automatisch YouTube channel: install the cards and the Bridge, connect Mealie, set up every card. The videos are in German; every step is also written up on the guide page below each one.

<p align="center"><a href="https://www.youtube.com/watch?v=YHDY8Vc9wKk"><img width="760" alt="Video on YouTube, 30:23, German: Mealie Atelier einrichten" src="https://raw.githubusercontent.com/mealie-atelier/mealie-atelier-cards/main/assets/videos/video-atelier-setup.webp"></a><br><sub><b>The Mealie Atelier walkthrough</b> · <a href="https://www.youtube.com/watch?v=YHDY8Vc9wKk">watch on YouTube</a> · <a href="https://alles-automatisch.de/videos/mealie-atelier-home-assistant">written guide</a></sub></p>

<table align="center"><tr>
<td align="center" valign="top" width="50%"><a href="https://www.youtube.com/watch?v=pcqunIQbKbs"><img width="380" alt="Video on YouTube, 23:40, German: Mealie selbst hosten: Rezepte, Essensplan, Home Assistant" src="https://raw.githubusercontent.com/mealie-atelier/mealie-atelier-cards/main/assets/videos/video-mealie-hosting.webp"></a><br><sub><b>Mealie itself</b>: hosting it, importing recipes from a photo, the core integration · <a href="https://alles-automatisch.de/videos/mealie-rezeptverwaltung-home-assistant">written guide</a></sub></td>
<td align="center" valign="top" width="50%"><a href="https://www.youtube.com/watch?v=rS3B3l6ugLk"><img width="380" alt="Video on YouTube, 17:39, German: HACS Erweiterungen 2026: 5 Neuheiten direkt im Marketplace" src="https://raw.githubusercontent.com/mealie-atelier/mealie-atelier-cards/main/assets/videos/video-marketplace.webp"></a><br><sub><b>The Marketplace</b>: Mealie Atelier among five new extensions, installed and started · <a href="https://alles-automatisch.de/videos/marketplace-erweiterungen-home-assistant">written guide</a></sub></td>
</tr></table>

## Install

### 1. Install the cards

Mealie Atelier Cards is listed in the default catalog (`hacs/default`) that the Home Assistant Marketplace and HACS both read. Pick one route:

- **Home Assistant Marketplace** (Home Assistant 2026.11 and newer): open **Settings → Marketplace**, tab **Browse** (route `/marketplace/browse`), search for **Mealie Atelier Cards**, open it and choose **Install**.
- **HACS** (classic): search for **Mealie Atelier Cards** in HACS, open it and choose **Download**.
- **Manual**: download `mealie-atelier-cards.js` from the [latest release](https://github.com/mealie-atelier/mealie-atelier-cards/releases/latest) and copy it to the `www/community/mealie-atelier-cards/` folder of your Home Assistant config. Then register it as a resource, either [in the UI](#ui-resource) or [in YAML](#yaml-resource).

The button below opens the cards in your Home Assistant.

[![Open the repository in HACS](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=mealie-atelier&repository=mealie-atelier-cards&category=plugin)

The Marketplace and HACS install the bundle to `/local/community/mealie-atelier-cards/` and register the dashboard resource for you on UI-managed dashboards. Reload the browser when Home Assistant asks.

### 2. Connect Mealie

You need a Mealie server that Home Assistant can reach: Mealie 3.x (tested with v3.31). Pick one connection:

| Connection                                                                                         | What you get                                                                                                                                  |
| -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [Mealie Atelier Bridge](https://github.com/mealie-atelier/mealie-atelier-bridge) (recommended)     | Everything: photos, shopping and meal plan writes, recipe editing, timers, offline shopping, per-user grants.                                 |
| Home Assistant's built-in [Mealie integration](https://www.home-assistant.io/integrations/mealie/) | Recipe browsing, cooking mode, the meal plan and the shopping lists (read), and ticking shopping items on or off. No photos, no other writes. |

Editing, deleting and clearing ticked shopping items (Cards 0.11 and newer) need Bridge 0.11 or newer. With an older Bridge those buttons fail. Moving meal plan entries by drag and drop needs Bridge 0.12.8 or newer; with an older Bridge the entries cannot be moved.

### 3. Add a card

Open **Edit dashboard → Add card**, switch to the **By card** tab (the cards create no entities, so **By entity** finds nothing), search for **Mealie Atelier** and pick **Complete kitchen** or a focused card. The visual editor finds your Mealie connection and walks you through view and appearance. No YAML needed.

Step-by-step guides in German: [setup](https://alles-automatisch.de/lernen/mealie-atelier-einrichten) and [troubleshooting](https://alles-automatisch.de/lernen/mealie-atelier-fehlerbehebung). Answers to common questions are in the [FAQ](docs/FAQ.md).

<a id="ui-resource"></a>

### Manual install on UI-managed dashboards

Open **Settings → Dashboards**, choose the three dots → **Resources**, add `/local/community/mealie-atelier-cards/mealie-atelier-cards.js` as a **JavaScript module** and hard-reload the browser. A `lovelace: resources:` block in `configuration.yaml` is ignored on UI-managed dashboards.

<a id="yaml-resource"></a>

<details>
<summary>Dashboards in YAML mode (resource_mode: yaml)</summary>

Only for dashboards in YAML mode, add the module resource yourself:

```yaml
lovelace:
  resources:
    - url: /local/community/mealie-atelier-cards/mealie-atelier-cards.js
      type: module
```

</details>

## Card types

| Card type                        | Purpose                                                   |
| -------------------------------- | --------------------------------------------------------- |
| `custom:mealie-atelier-card`     | Recipes, meal plan, shopping and management in one card   |
| `custom:mealie-atelier-today`    | Today's meals and open groceries on one screen            |
| `custom:mealie-atelier-recipes`  | Recipe gallery with search, details and cooking mode      |
| `custom:mealie-atelier-mealplan` | Weekly planner with a searchable recipe picker            |
| `custom:mealie-atelier-shopping` | Shopping lists to tick off, add to and edit, also offline |
| `custom:mealie-atelier-discover` | Discover recipes and a proposed seven-day menu            |
| `custom:mealie-atelier-pantry`   | Pantry and staples for grocery planning                   |
| `custom:mealie-atelier-family`   | Shared cooking sessions with helper tasks                 |
| `custom:mealie-atelier-cookbook` | A print-ready A4 cookbook                                 |
| `custom:mealie-atelier-manage`   | Create, import and edit recipes with a structured editor  |

Most options are in the visual editor. The YAML equivalent looks like this:

```yaml
type: custom:mealie-atelier-card
mode: dashboard # or recipes, mealplan, shopping, discover, ...
theme: auto # auto, light or dark
language: en # auto, en or de
accent: "#9dcbb2"
density: comfortable # or compact
show_images: true
```

## Configuration reference

<details>
<summary>All card options (YAML)</summary>

Most options are available in the visual editor; `keep_awake` has no field in the card editor: toggle it in cooking mode or set it in YAML. YAML is otherwise only needed if you prefer it. Colors and layout set here are defaults. Choices made in the Design Studio of a card are stored in that browser and take priority on that device.

| Option                                                                                 | Values                                                                                                        | Default                                       | Purpose                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mode`                                                                                 | `dashboard`, `today`, `discover`, `recipes`, `mealplan`, `pantry`, `shopping`, `family`, `cookbook`, `manage` | `dashboard`                                   | Start view. `dashboard` shows the navigation to every view; any other value shows only that view without navigation.                                                                            |
| `theme`                                                                                | `auto`, `light`, `dark`                                                                                       | `auto`                                        | Color scheme. `auto` follows the Home Assistant light or dark mode.                                                                                                                             |
| `language`                                                                             | `auto`, `en`, `de`                                                                                            | `auto`                                        | `auto` follows the Home Assistant language and falls back to English.                                                                                                                           |
| `accent`                                                                               | `#rrggbb`                                                                                                     | `#9dcbb2`                                     | Accent color. In the dark theme the surfaces take its hue too.                                                                                                                                  |
| `density`                                                                              | `comfortable`, `compact`                                                                                      | `comfortable`                                 | Spacing.                                                                                                                                                                                        |
| `motion`                                                                               | `expressive`, `balanced`, `off`                                                                               | `expressive`                                  | Animation level. The operating system's reduced-motion setting always wins.                                                                                                                     |
| `radius`                                                                               | `large`, `small`, `square`                                                                                    | `large`                                       | Corner rounding.                                                                                                                                                                                |
| `columns`                                                                              | `2` to `4`                                                                                                    | `3`                                           | Recipe grid columns.                                                                                                                                                                            |
| `photo_ratio`                                                                          | `portrait`, `square`, `landscape`                                                                             | `portrait`                                    | Recipe photo shape.                                                                                                                                                                             |
| `show_images`                                                                          | `true`, `false`                                                                                               | `true`                                        | Show recipe photos.                                                                                                                                                                             |
| `week_start`                                                                           | `monday`, `sunday`, `today`                                                                                   | `monday`                                      |
| `week_days`                                                                            | `1` to `14`                                                                                                   | `7`                                           |
| `entry_types`                                                                          | list of `breakfast`, `lunch`, `dinner`, `side`, `snack`, `drink`, `dessert`; empty shows all                  | empty                                         |
| `keep_awake`                                                                           | `true`, `false`                                                                                               | `true`                                        | Keep the screen awake in cooking mode (not in the card editor; toggle it in cooking mode or set it in YAML).                                                                                    |
| `display_size`                                                                         | `normal`, `large`, `xlarge`                                                                                   | not set (`normal`, `large` with `kiosk_mode`) | Grows text, photos and buttons of the whole card. Each device can override it in the Design Studio.                                                                                             |
| `recipe_view`                                                                          | `window`, `full`                                                                                              | `window`                                      | `full` opens recipes across the whole screen.                                                                                                                                                   |
| `page_size`                                                                            | `1` to `60`                                                                                                   | `24`                                          | Recipes per page in the collection. The editor offers 12, 24, 36, 48 and 60, YAML accepts 1 to 60.                                                                                                                                                            |
| `kiosk_mode`                                                                           | `true`, `false`                                                                                               | `false`                                       | Tablet layout: navigation along the top, no card frame, larger cooking text; implies `display_size: large` unless set.                                                                          |
| `shopping_parse`                                                                       | `true`, `false`                                                                                               | `true`                                        | Typed shopping items such as "250 g pasta" are split into amount, unit and food by Mealie's parser when the result accounts for the whole line (Bridge or web app; offline they stay as typed). |
| `provider`                                                                             | `auto`, `atelier`, `home_assistant`                                                                           | `auto`                                        | Data source. `auto` prefers the Bridge and falls back to the built-in Mealie integration (recipes, meal plan and shopping lists, with ticking items as the only write).                         |
| `entry_id`                                                                             | Bridge config entry ID                                                                                        | first entry                                   | Choose a Bridge connection if you have several.                                                                                                                                                 |
| `mealie_entry_id`                                                                      | built-in Mealie config entry ID                                                                               | first entry                                   | Choose a built-in Mealie connection if you have several.                                                                                                                                        |
| `print_style`                                                                          | `editorial`, `compact`, `minimal`                                                                             | `editorial`                                   | Print Studio layout (`minimal` is the black-ink "Ink saver").                                                                                                                                   |
| `print_image`, `print_checkboxes`, `print_notes`, `print_completed`, `print_nutrition` | `true`, `false`                                                                                               | `false`, `true`, `true`, `false`, `false`     | What a printed recipe or list includes.                                                                                                                                                         |
| `cooking_scene`                                                                        | `scene.*` entity ID                                                                                           | none                                          | Optional scene to turn on from cooking mode.                                                                                                                                                    |
| `cooking_media_player`                                                                 | `media_player.*` entity ID                                                                                    | none                                          | Optional speaker for the quiet-kitchen and read-aloud actions.                                                                                                                                  |
| `cooking_volume`                                                                       | `0` to `1`                                                                                                    | `0.18`                                        | Volume set by the quiet-kitchen action. The editor offers presets (10, 18, 30, 50 %); YAML accepts any value.                                                                                   |
| `cooking_tts_engine`                                                                   | `tts.*` entity ID                                                                                             | none                                          | Optional text-to-speech engine for reading a step aloud.                                                                                                                                        |
| `mealie_url`                                                                           | `http` or `https` address, no path                                                                            | none                                          | Adds an **Open in Mealie** link to the recipe dialog. In the web app the server can supply it (`ATELIER_MEALIE_PUBLIC_URL`).                                                                    |
| `mealie_group`                                                                         | Mealie group slug                                                                                             | `home`                                        | Group used in the **Open in Mealie** link.                                                                                                                                                      |

The cooking actions only run when you press them. Nothing triggers automatically.

**Tap and hold on recipe tiles.** The Recipes, Today and Meal plan cards accept `tap_action` and `hold_action` (not the complete card). Use a Home Assistant action object (`navigate`, `url`, `more-info`, `call-service`, `perform-action` or `none`) or the card's own `open-recipe`. Tapping defaults to `open-recipe`, holding defaults to `none`. A hold takes 500 ms and is cancelled by moving more than 10 px or by scrolling; it never also taps. `navigation_path` and `url_path` may contain `{slug}`, which becomes the URL-encoded recipe slug. The editor offers open recipe, nothing, navigate and URL; the other actions are YAML only. Keyboard activation (Enter or Space on a focused tile) runs the tap action.

```yaml
type: custom:mealie-atelier-recipes
tap_action:
  action: navigate
  navigation_path: /dashboard-kitchen/recipe?slug={slug}
hold_action:
  action: url
  url_path: https://mealie.example.com/g/home/r/{slug}
```

</details>

## Features in detail

- **Recipes:** search, a heart for your Mealie favorites (Bridge 0.15 or newer, or the web app), the number of recipes and matches, 12 to 60 recipes per page, and a place badge such as 07 / 32 on each tile across pages. Open a recipe in a window or across the whole screen, and tap a recipe step to mark it done and fold it. An open recipe comes back after the phone locks.
- **Cooking mode:** one step per screen with swipe and keyboard navigation, step photos, kitchen timers that can notify after the browser closes (Bridge), personal notes and ratings, screen wake lock.
- **Recipe editor:** structured ingredients with food and unit lookup, a review step with scaled preview, cover and step photo upload, and a version history with restore. Every write is backed up first.
- **Meal plan:** drag entries to another day or remove them (moving needs Bridge 0.12.8 or newer), choose the start day, number of days and meal types with `week_start`, `week_days` and `entry_types`, and get a week proposal in Discover that respects your saved cookbooks and tells you when nothing fits.
- **Print Studio:** A4 layouts for recipes, shopping lists, the week plan and a whole cookbook, in Editorial, Compact or Ink saver style.
- **Nutrition Lab:** match ingredients against USDA data, confirm grams and store per-serving values in Mealie. AI name suggestions are optional and off by default.
- **Smart Shopping Sync:** rule-based sync from a Mealie list to a Bring! list, with a preview before the first batch. Bring! sync works without Home Assistant: the [standalone web app](web/README.md#smart-shopping-sync-to-bring) connects a Bring! account directly. In Home Assistant it targets a To-do list through the Bridge.
- **Amounts on the shopping list:** a typed item such as "250 g pasta" is split into amount, unit and food by Mealie's own parser when the result accounts for every word and number you typed and the food and unit exist in Mealie ("100 g butter, softened" keeps "softened" as the note, "1,5 kg" works); anything ambiguous such as "2-3 onions" stays exactly as typed, and so does every item added offline. Amount and unit read light, the food bold, as in Mealie. Switch it off with `shopping_parse: false`. Needs Bridge 0.14 or newer; an older Bridge adds the text as before.
- **Offline shopping:** ticks, new items, edits, deletions and "clear done" made without a connection are kept on the device and replayed in order, exactly once, when the connection returns. Editing, deleting and clearing ticked items need Bridge 0.11 or newer.
- **Accessibility:** keyboard navigation and focus management in every dialog, screen reader labels and reduced motion support.

## Standalone web app and demo

The cards also run without Home Assistant. The [standalone web app](web/README.md) is a small Node server with accounts and roles that keeps the Mealie token on the server and installs as a PWA. On wide screens only the content scrolls while the menu and footer stay visible. It also sends your Mealie shopping list to Bring! without Home Assistant: an administrator connects the account in the [shopping sync dialog](web/README.md#smart-shopping-sync-to-bring) and the password is used for one login only. The [live demo](https://mealie.alles-automatisch.de) runs the same cards with ten fictional recipes entirely in your browser; nothing is sent anywhere.

Build the demo locally with `npm run build:demo` and serve `demo/public-site/`.

## Uninstall

1. Remove every Mealie Atelier card from your dashboards first. Leftover cards show a bare "Configuration error" once the files are gone.
2. If you use the Bridge, delete its entry under **Settings → Devices & services**. This also deletes its backups and outbox.
3. Uninstall the cards in the Marketplace (**Settings → Marketplace**) or HACS, or remove the resource (**Settings → Dashboards → Resources**) and delete the `mealie-atelier-cards` folder from `www/community/`.
4. Restart Home Assistant and hard-reload the browser.

## Documentation

- **Questions and answers:** [FAQ](docs/FAQ.md)
- **Standalone web app (Docker, accounts, environment variables):** [web/README.md](web/README.md)
- **Architecture and security boundaries:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- **Design system and control rules:** [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md), [docs/CONTROL_SYSTEM.md](docs/CONTROL_SYSTEM.md)
- **Repository layout and releases:** [docs/REPOSITORY_MAP.md](docs/REPOSITORY_MAP.md), [docs/MARKETPLACE.md](docs/MARKETPLACE.md)
- **Home Assistant integration (Bridge):** [Bridge README](https://github.com/mealie-atelier/mealie-atelier-bridge#readme), [installation guide](https://github.com/mealie-atelier/mealie-atelier-bridge/blob/main/docs/INSTALLATION.md)
- **Guides (German):** [alles-automatisch.de/lernen/mealie-atelier](https://alles-automatisch.de/lernen/mealie-atelier)

## Development

```sh
npm ci
npm run build && npm test && npm run check
node --test web/test/*.test.mjs
```

The product page screens are real captures of the public demo and of a disposable Home Assistant test instance, with fictional data only. `npm run check:hero` (after `npm run build:demo`) loads the built page in headless Chromium at 390, 768, 1024, 1180 and 1440 pixels in both locales, with and without reduced motion, and checks that both hero screens decode, the picked file is the smallest crisp one, nothing scrolls sideways, the layout does not shift, the entrance timings hold and the phone tab rail of the live card rests on a tab edge after swipes. It needs [uv](https://docs.astral.sh/uv/) and a Playwright Chromium (`uv run --with playwright playwright install chromium`). Pictures are never retouched.

Changes are in the [changelog](CHANGELOG.md), contribution rules in [CONTRIBUTING.md](CONTRIBUTING.md). Live acceptance tests against disposable Mealie and Home Assistant containers live in the [Bridge repository](https://github.com/mealie-atelier/mealie-atelier-bridge/tree/main/tests/live).

## Support the project

Mealie Atelier is free, open source and independent. If it makes your kitchen a little calmer:

- [Buy me a coffee on Ko-fi](https://ko-fi.com/allesautomatisch)
- [Become a member of the Alles Automatisch YouTube channel](https://www.youtube.com/@alles-automatisch/join)
- Star the repository and share your dashboard in [Show and tell](https://github.com/orgs/mealie-atelier/discussions/categories/show-and-tell)

## License

[MIT](LICENSE). Mealie Atelier is an unofficial companion and is not affiliated with Mealie or Home Assistant.

<p align="center"><sub>Made with love by Daniel Boberg · <a href="https://alles-automatisch.de">alles-automatisch.de</a></sub></p>
