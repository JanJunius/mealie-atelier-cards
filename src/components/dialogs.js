/**
 * Safe inline Markdown for recipe text: escapes first, then renders **bold**, *italic*, _italic_,
 * [text](http(s) url) and bare http(s) URLs. Nothing but http(s) links and strong/em tags is ever emitted.
 */
function inlineMarkdown(text, links = true) {
  const raw = String(text ?? "");
  const pattern =
    /\[([^\]\n]+)\]\((https?:\/\/[^\s()<>"']+)\)|\*\*([^*\n]+?)\*\*|(?<![\w*])\*([^*\s][^*\n]*?)\*(?![\w*])|(?<!\w)_([^_\s][^_\n]*?)_(?!\w)|https?:\/\/[^\s<>"']+/g;
  const link = (url, label) =>
    `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  let out = "",
    last = 0;
  for (const m of raw.matchAll(pattern)) {
    out += esc(raw.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[2] !== undefined) {
      out += links ? link(m[2], inlineMarkdown(m[1], false)) : esc(m[0]);
    } else if (m[3] !== undefined) out += `<strong>${inlineMarkdown(m[3], links)}</strong>`;
    else if (m[4] !== undefined || m[5] !== undefined)
      out += `<em>${inlineMarkdown(m[4] ?? m[5], links)}</em>`;
    else {
      const url = m[0].replace(/[.,;:!?)\]]+$/, "");
      last = m.index + url.length;
      out += links ? link(url, esc(url)) : esc(url);
    }
  }
  return out + esc(raw.slice(last));
}
/** Cuts at the last whitespace before the limit and appends an ellipsis only when text was shortened. */
function shortenAtWord(text, limit = 110) {
  const value = String(text ?? "").trim();
  if (value.length <= limit) return value;
  const head = value.slice(0, limit);
  const cut = head.search(/\s+\S*$/);
  return `${(cut > 0 ? head.slice(0, cut) : head).trimEnd()}\u2026`;
}
/** Render modal workflows and their accessible dialog content. */
export const dialogMethods = {
  /** Locale aware number text (same rule as the unit conversion output), so 2.5 reads 2,5 in German. */
  _localeNumber(value) {
    return new Intl.NumberFormat(this._language, { maximumFractionDigits: 3 }).format(value);
  },
  _modalHtml() {
    if (!this._modal) return "";
    const closing = `<button class="icon-btn modal-close" data-action="close-modal" title="${esc(this.t("close"))}" aria-label="${esc(this.t("close"))}">${icon("close")}</button>`;
    let content = "",
      size = "";
    if (this._modal === "command") {
      size = "command";
      const permitted = MODES.filter((m) =>
        this._providerActive === "home_assistant"
          ? m === "recipes"
          : m !== "manage" || this._permissions.can_manage,
      );
      const navIcons = {
        dashboard: "home",
        today: "sun",
        discover: "spark",
        recipes: "book",
        mealplan: "calendar",
        pantry: "leaf",
        shopping: "cart",
        family: "utensils",
        cookbook: "print",
        manage: "gear",
      };
      content = `<div class="command-content"><div class="command-heading"><span class="eyebrow">ATELIER</span>${this.t("uiFindYourNextFavorite")}</div>
      <label class="command-search">${icon("search", 19)}<input data-input="command-search" type="search" placeholder="${this.t("uiSearchRecipesIngredientsOrViews")}" autocomplete="off" aria-label="${this.t("uiSearchRecipesIngredientsAndQuickActions")}"></label>
      <div class="command-hint" data-command-hint>${this.t("uiSearchYourRecipesIncludingByIngredient")} <span class="command-example">${this.t("uiSearchConversionExample")}</span></div>
      <div class="command-shortcuts"><div class="command-section">${this.t("uiYOURKITCHEN")}</div><div class="command-list" role="group" aria-label="${this.t("uiNavigation")}">
      ${permitted.map((m) => `<button class="command-item" type="button" data-action="nav" data-value="${m}">${icon(navIcons[m], 18)}<span>${esc(this.t(m))}</span><span class="command-arrow">${icon("arrow", 15)}</span></button>`).join("")}
      ${this._permissions.can_manage ? `<button class="command-item" type="button" data-action="create-form">${icon("plus", 18)}<span>${esc(this.t("create"))}</span><span class="command-arrow">${icon("arrow", 15)}</span></button>` : ""}
      <button class="command-item" type="button" data-action="refresh">${icon("refresh", 18)}<span>${esc(this.t("refresh"))}</span><span class="command-arrow">${icon("arrow", 15)}</span></button></div>
      <div class="command-empty">${this.t("uiNoMatchingViewsOrActions")}</div></div>
      <div class="command-live" data-command-live aria-live="polite" aria-busy="false"></div>
      <div class="command-footer"><span>↑ ↓ ${this.t("uiSelect")} · ↵ ${this.t("uiOpen")}</span><span>Esc ${this.t("uiClose")}</span></div></div>`;
    }
    if (this._modal === "nutrition" && this._nutrition) {
      size = "large";
      content = this._nutritionMarkup();
    }
    if (this._modal === "journal" && this._detail) {
      size = "large";
      content = this._journalMarkup();
    }
    if (this._modal === "loading")
      content = `<div class="modal-content skeleton">${esc(this.t("loading"))}</div>`;
    if (this._modal === "recipe" && this._detail) {
      const recipe = this._detail,
        ingredients = asArray(recipe.recipeIngredient),
        steps = asArray(recipe.recipeInstructions);
      const yieldText =
        recipe.recipeYieldQuantity && recipe.recipeYield
          ? `${recipe.recipeYieldQuantity} ${recipe.recipeYield}`
          : recipe.recipeYield;
      const baseYield =
        Number(recipe.recipeServings) > 0
          ? `${this._localeNumber(recipe.recipeServings)} ${this.tp("uiServing", Number(recipe.recipeServings))}`
          : yieldText;
      const servingBase = AtelierStudio.recipeServings(recipe);
      const model = this._servingsModel(recipe);
      // Scaled: the target amount (a factor shows only in the stepper, so the pill keeps the base text).
      const scaledYield =
        model?.hasIngredients && this._servingsScaled() && model.mode !== "factor"
          ? this._servingsAmount()
          : baseYield || "";
      const clockTime = AtelierStudio.formatTime(recipe.totalTime, this._language);
      // A real serving count keeps the cutlery icon; a pan or loaf text gets the neutral spark.
      const yieldIcon = servingBase ? "utensils" : "spark";
      const img = this._photo(recipe);
      const labelName = (x) => String(x?.name ?? x ?? "").trim();
      const categoryNames = asArray(recipe.recipeCategory).map(labelName).filter(Boolean),
        tagNames = asArray(recipe.tags).map(labelName).filter(Boolean);
      const recipeEyebrow = categoryNames[0] || this.t("featured");
      const labelLine = (key, names) =>
        names.length
          ? `<p class="recipe-labels"><span>${esc(this.t(key))}</span> ${esc(names.join(", "))}</p>`
          : "";
      const sourceUrl = /^https?:\/\//i.test(String(recipe.orgURL || ""))
        ? String(recipe.orgURL)
        : "";
      const sourceHost = sourceUrl
        ? sourceUrl.replace(/^https?:\/\/(www\.)?/i, "").replace(/[/?#].*$/, "")
        : "";
      const sourceLine = sourceUrl
        ? `<p class="recipe-labels"><span>${esc(this.t("uiRecipeSource"))}</span> <a class="recipe-source-link" href="${esc(sourceUrl)}" title="${esc(sourceUrl)}" target="_blank" rel="noopener noreferrer">${esc(sourceHost)} ${icon("external", 12)}</a></p>`
        : "";
      const noteBlocks = asArray(recipe.notes)
        .map((note) => ({
          title: String(note?.title || "").trim(),
          text: String(note?.text || "").trim(),
        }))
        .filter((note) => note.text || note.title);
      const notesHtml = noteBlocks.length
        ? `<section class="recipe-notes"><h3>${esc(this.t("uiRecipeNotes"))}</h3>${noteBlocks.map((note) => `<div class="recipe-note">${note.title ? `<strong>${esc(note.title)}</strong>` : ""}<p>${inlineMarkdown(note.text)}</p></div>`).join("")}</section>`
        : "";
      const stepRows = steps
        .map((step, i) => {
          const section = typeof step === "object" && step ? String(step.title || "") : "";
          const summary = typeof step === "object" && step ? String(step.summary || "") : "";
          const previous = steps[i - 1],
            previousSection =
              typeof previous === "object" && previous ? String(previous.title || "") : "";
          const sectionHeading =
            section && section !== previousSection
              ? `<h4 class="step-section">${esc(section)}</h4>`
              : "";
          const photos = instructionImages(step)
            .map(
              (src) =>
                `<img class="step-photo" src="${esc(src)}" alt="${this.t("uiRecipeStepImageAlt", { step: i + 1 })}" loading="lazy" decoding="async">`,
            )
            .join("");
          const done = this._checkedSteps.has(i);
          const peek = done && this._peekSteps.has(i);
          const current =
            !done &&
            this._checkedSteps.size > 0 &&
            i === steps.findIndex((_, k) => !this._checkedSteps.has(k));
          const firstLine = plainMarkdown(summary || instructionText(step), { links: false })
            .split(/\n/)[0]
            .trim();
          const copy =
            done && !peek
              ? `<span class="step-line">${esc(firstLine)}</span>`
              : `${summary ? `<strong class="step-summary">${inlineMarkdown(summary)}</strong>` : ""}<span class="step-text">${inlineMarkdown(instructionText(step))}</span>${photos ? `<span class="step-photos">${photos}</span>` : ""}`;
          const peekButton = done
            ? `<button class="step-peek icon-btn" type="button" data-action="step-peek" data-value="${i}" aria-expanded="${peek}" aria-controls="step-copy-${i}" aria-label="${esc(this.t("stepShowFull", { step: i + 1 }))}">${icon("chevron", 16)}</button>`
            : "";
          return `<div class="recipe-step-row" role="listitem" data-step="${i}">${sectionHeading}<div class="step${done ? " is-done" : ""}${done && !peek ? " is-collapsed" : ""}${current ? " is-current" : ""}" data-action="step-check" data-value="${i}"><button class="step-number step-toggle at-numeral" type="button" data-action="step-done" data-value="${i}" aria-pressed="${done}" aria-label="${esc(this.t("stepDoneToggle", { step: i + 1 }))}"><span class="step-num">${String(i + 1).padStart(2, "0")}</span><span class="step-check" aria-hidden="true">${icon("check", 18)}</span></button><span class="step-copy" id="step-copy-${i}">${copy}</span>${peekButton}</div></div>`;
        })
        .join("");
      size = `large recipe-modal${this._recipeView() === "full" ? " is-full" : ""}`;
      content = `<div class="modal-hero">${img || icon("utensils", 78)}</div><div class="modal-content"><div class="eyebrow">${esc(recipeEyebrow)}</div><h2 class="recipe-title">${esc(recipe.name)}</h2><p class="description">${inlineMarkdown(recipe.description || "")}</p>
        <div class="recipe-meta">${clockTime ? `<span class="pill">${icon("clock", 12)} ${esc(clockTime)}</span>` : ""}${scaledYield ? `<span class="pill">${icon(yieldIcon, 12)} ${esc(scaledYield)}</span>` : ""}</div>
        <div class="recipe-actions"><div class="toolbar recipe-actions-main"><button class="btn primary" data-action="cook-start" ${!steps.length ? "disabled" : ""}>${icon("utensils", 16)} ${esc(this.t("cookStart"))}</button>${this._permissions.can_write ? `<button class="btn" data-action="recipe-to-list-form">${icon("cart", 16)} ${esc(this.t("shoppingFromRecipe"))}</button><button class="btn" data-action="plan-form" data-value="${dateYmd(new Date())}">${icon("calendar", 16)} ${esc(this.t("addToPlan"))}</button>` : ""}</div><div class="text-actions"><button class="text-action" type="button" data-action="recipe-view-toggle" aria-pressed="${this._recipeView() === "full"}">${icon(this._recipeView() === "full" ? "shrink" : "expand", 15)} ${esc(this.t("recipeFullToggle"))}</button>${this._providerActive === "home_assistant" ? "" : `<button class="text-action" type="button" data-action="nutrition-open">${icon("leaf", 15)} ${esc(this.t("nutrition"))}</button>`}<button class="text-action" type="button" data-action="journal-open">${icon("book", 15)} ${esc(this.t("journal"))}</button><button class="text-action" type="button" data-action="print-recipe">${icon("print", 15)} ${this.t("uiPrintPDF")}</button>${this._permissions.can_manage ? `<button class="text-action" type="button" data-action="edit-form">${icon("edit", 15)} ${esc(this.t("edit"))}</button>` : ""}${(() => {
          const mealieUrl = this._mealieRecipeUrl(recipe.slug);
          return mealieUrl
            ? `<a class="text-action" data-mealie-link href="${esc(mealieUrl)}" target="_blank" rel="noopener noreferrer">${icon("external", 15)} ${esc(this.t("openInMealie"))}</a>`
            : "";
        })()}</div></div>
        ${(() => {
          const entry = this._journal[recipe.slug] || {};
          const rating = Math.max(0, Math.min(5, Math.round(Number(entry.rating) || 0)));
          if (!entry.note && !rating && entry.favorite !== true) return "";
          return `<div class="journal-hint">${entry.note ? `<span>${esc(this.t("journalNote"))}</span><strong>${esc(entry.note)}</strong>` : ""}${rating ? `<strong class="journal-rating" aria-label="${esc(`${rating}/5`)}">${"★".repeat(rating)} ${rating}/5</strong>` : ""}${entry.favorite === true ? `<span class="journal-favorite">${esc(this.t("journalFavoriteChip"))}</span>` : ""}</div>`;
        })()}
        ${
          recipe.nutrition && Object.values(recipe.nutrition).some(Boolean)
            ? `<div class="nutri-current"><span>${esc(this.t("nutrition"))} · Mealie</span>${[
                ["calories", ""],
                ["proteinContent", this.t("uiProtein"), " g"],
                ["carbohydrateContent", this.t("uiCarbs"), " g"],
                ["fatContent", this.t("uiFat"), " g"],
                ["fiberContent", this.t("printDocFiber"), " g"],
                ["sugarContent", this.t("printDocSugar"), " g"],
                ["sodiumContent", this.t("uiSodium"), " mg"],
              ]
                .filter(([k]) => recipe.nutrition[k])
                .map(([k, label, suffix = ""]) => {
                  const value = String(recipe.nutrition[k]).trim();
                  if (k === "calories")
                    return `<strong>${esc(/^[\d.,]+$/.test(value) ? `${value} kcal` : value)}</strong>`;
                  const unit = suffix && /^[\d.,]+$/.test(value) ? suffix : "";
                  return `<strong>${esc(label)} ${esc(value + unit)}</strong>`;
                })
                .join("")}</div>`
            : ""
        }
        ${labelLine("uiRecipeCategories", categoryNames)}${labelLine("uiRecipeTags", tagNames)}${sourceLine}
        <div class="detail-cols"><div><h3>${esc(this.t("ingredients"))}</h3>${this._servingsStepperHtml()}${this._servingsNoteHtml()}${ingredients.length ? ingredients.map((ing, i) => `${ing?.title && ing.title !== ingredients[i - 1]?.title ? `<h4 class="step-section">${esc(ing.title)}</h4>` : ""}<label class="ingredient"><input type="checkbox" data-input="ingredient" data-index="${i}" ${this._checkedIngredients.has(i) ? "checked" : ""}><span>${esc(this._servingsRow(ing))}</span></label>`).join("") : "—"}</div>
        <div class="detail-instructions"><h3>${esc(this.t("instructions"))}</h3>${steps.length ? `<div class="recipe-steps" role="list">${stepRows}</div>` : "—"}</div></div>${notesHtml}</div>`;
    }
    if (this._modal === "cook" && this._detail) {
      const steps = asArray(this._detail.recipeInstructions),
        n = steps.length,
        idx = Math.min(this._cookIndex, Math.max(n - 1, 0));
      const current = steps[idx] || {},
        stepTitle = typeof current === "object" && current ? String(current.title || "") : "";
      const stepSummary =
        typeof current === "object" && current ? String(current.summary || "") : "";
      const stepBody = instructionText(current || this.t("done"));
      const headingText = stepSummary || stepBody;
      const stepPhoto = instructionImages(current)[0];
      // Mealie links ingredients to a step through ingredientReferences. List them under the
      // step text in recipe order; recipes without links render exactly as before.
      const stepRefs = new Set(
        asArray(typeof current === "object" && current ? current.ingredientReferences : [])
          .map((ref) => ref?.referenceId)
          .filter(Boolean),
      );
      const stepIngredients = stepRefs.size
        ? asArray(this._detail.recipeIngredient).filter(
            (ing) => ing?.referenceId && stepRefs.has(ing.referenceId),
          )
        : [];
      const stepIngredientsHtml = stepIngredients.length
        ? `<ul class="cook-step-ingredients" aria-label="${esc(this.t("cookStepIngredients"))}">${stepIngredients.map((ing) => `<li>${esc(this._servingsRow(ing))}</li>`).join("")}</ul>`
        : "";
      const cookModel = this._servingsModel(this._detail);
      const cookBaseYield =
        Number(this._detail.recipeServings) > 0
          ? `${this._localeNumber(AtelierStudio.recipeServings(this._detail))} ${this.tp("uiServing", AtelierStudio.recipeServings(this._detail))}`
          : this._detail.recipeYieldQuantity && this._detail.recipeYield
            ? `${this._detail.recipeYieldQuantity} ${this._detail.recipeYield}`
            : this._detail.recipeYield || "";
      let cookYield = cookBaseYield;
      if (cookModel?.hasIngredients && this._servingsScaled())
        cookYield = this._servingsUnitless(cookModel)
          ? this.t("cookAmountsFactor", {
              factor: this._localeNumber(Number(this._servingsFactor().toFixed(2))),
            })
          : this.t("cookAmountsFor", {
              amount: this._servingsAmount(),
              base: this._servingsBaseAmount(),
            });
      size = "large";
      content = `<div class="cook-layout"><div class="cook-visual">${this._photo(this._detail, "cook-visual-image")}<div class="cook-brand" title="${esc(this._detail.name)}">${esc(this._detail.name)}</div></div>
        <div class="cook-content"><div class="cook-topline"><span>${esc(this.t("cooking"))}</span><span>${String(idx + 1).padStart(2, "0")} / ${String(n).padStart(2, "0")}</span></div>
        <div class="cook-track" data-bar-anchor role="progressbar" aria-valuemin="0" aria-valuemax="${n}" aria-valuenow="${idx + 1}"><div class="cook-fill" style="width:${((idx + 1) / Math.max(1, n)) * 100}%"></div></div>
        ${AtelierWakeLock.supported() ? `<label class="cook-wake"><input type="checkbox" data-input="keep-awake" ${this._design.keep_awake !== false ? "checked" : ""}> ${esc(this.t("uiKeepScreenAwake"))}</label>` : ""}
        <div class="cook-stage" data-swipe-hint="${esc(this.t("cookSwipeHint"))}">${stepTitle ? `<p class="cook-step-section">${esc(stepTitle)}</p>` : ""}<h2${headingText.length > 140 ? ` class="cook-stage--long${headingText.length > 320 ? " cook-stage--xlong" : ""}"` : ""}>${inlineMarkdown(headingText)}</h2>${stepSummary ? `<p class="cook-step-detail">${inlineMarkdown(stepBody)}</p>` : ""}${stepIngredientsHtml}${stepPhoto ? `<figure class="cook-step-figure"><img class="cook-step-photo" src="${esc(stepPhoto)}" alt="${esc(`${this._detail.name} · ${this.t("uiStep")} ${idx + 1}`)}" decoding="sync"></figure>` : ""}<p class="muted">${esc(cookYield)}</p></div>
        <div class="cook-controls"><section class="cook-utility" aria-label="${this.t("uiKitchenTimers")}"${this._timerComposeOpen ? " data-composing" : ""}>
          <header class="cook-timer-header"><span class="cook-timer-mark" aria-hidden="true">${icon("clock", 16)}</span><div><span class="cook-timer-kicker">${this.t("uiATELIERKITCHENTIMER")}</span><strong>${this.t("uiKeepEverythingInRhythm")}</strong></div><button type="button" class="cook-timer-toggle" data-action="timer-compose-toggle" aria-expanded="${this._timerComposeOpen ? "true" : "false"}" aria-controls="cook-timer-compose">${this.t("uiSetATimer")}</button><span class="cook-timer-count">${this._timers.filter((timer) => !timer.done).length} ${this.t("uiactive")}</span></header>
          <p class="cook-sr-only" role="status" aria-live="polite" aria-atomic="true" data-timer-announce>${esc(this._timerAnnouncement || "")}</p><div class="cook-timer-compose" id="cook-timer-compose"><div class="cook-timer-presets" role="group" aria-label="${this.t("uiQuickTimerPresets")}">${[5, 10, 15].map((minutes) => `<button type="button" data-action="timer-preset" data-value="${minutes}">${minutes} ${this.t("uimin")}</button>`).join("")}</div><div class="cook-timer-fields"><label><span>${this.t("uiMinutes")}</span><input type="number" data-timer-minutes min="1" max="180" value="10" inputmode="numeric" aria-label="${this.t("uiTimerDurationInMinutes")}" ${this._timerError ? 'aria-invalid="true" aria-describedby="cook-timer-err"' : ""}></label><label><span>${this.t("uiLabelOptional")}</span><input type="text" data-timer-label maxlength="40" placeholder="${this.t("uieGOven")}"></label><button class="btn primary cook-timer-start" data-action="timer-start">${icon("clock", 16)} ${this.t("uiStartTimer")}</button></div>${this._timerError ? `<p class="cook-timer-error" role="alert" id="cook-timer-err">${esc(this._timerError)}</p>` : ""}</div>
          <div class="cook-timers" aria-live="off">${
            this._timers.length
              ? // Newest first: a timer that was just started appears right under the start button.
                [...this._timers]
                  .reverse()
                  .map((timer) => {
                    const now = Date.now(),
                      remaining = timer.done
                        ? 0
                        : Math.max(0, Math.ceil((timer.deadline - now) / 1000));
                    const duration = Number(timer.durationMs) || 0,
                      progress =
                        timer.startedAt && duration
                          ? Math.min(100, Math.max(0, ((now - timer.startedAt) / duration) * 100))
                          : null;
                    const remainingText = `${String(Math.floor(remaining / 60)).padStart(2, "0")}:${String(remaining % 60).padStart(2, "0")}`;
                    const context = timer.stepIndex ? `${this.t("uiStep")} ${timer.stepIndex}` : "";
                    const timeLabel = `${timer.label} · ${this.t("uitimeRemaining")}`;
                    const durationLabel = duration
                      ? `${Math.round(duration / 60000)} ${this.tp("uiMinute", Math.round(duration / 60000))}`
                      : this.t(timer.done ? "uiTimerFinished" : "uiActiveTimer");
                    return `<article class="cook-timer-card ${timer.done ? "is-done" : ""} ${progress === null ? "is-progress-unknown" : ""}" data-cook-timer="${esc(timer.id)}"><span class="cook-timer-dial" data-timer-ring style="--timer-progress:${progress === null ? 0 : progress.toFixed(2)}%"><span><time role="timer" data-timer-remaining="${esc(timer.id)}" aria-label="${esc(timeLabel)}">${remainingText}</time></span></span><span class="cook-timer-copy"><span class="cook-timer-status">${timer.done ? this.t("uiREADY") : this.t("uiRUNNING")}</span><strong title="${esc(timer.label)}">${esc(timer.label)}</strong><small>${durationLabel}${context ? ` · ${esc(context)}` : ""}</small></span><button class="icon-btn" data-action="timer-remove" data-value="${esc(timer.id)}" aria-label="${esc(this.t("timerRemove"))}">${icon("close", 16)}</button></article>`;
                  })
                  .join("")
              : `<div class="cook-timers-empty"><span aria-hidden="true">${icon("spark", 15)}</span><span>${this.t("uiNoTimerRunningYetSetOneToKeepEverythingInRhythm")}</span></div>`
          }</div>
        </section>
        ${this._journal[this._detail.slug]?.note ? `<div class="cook-note">${icon("book", 14)} ${esc(this._journal[this._detail.slug].note)}</div>` : ""}
        <p class="cook-footnote">${this.t("uiOneStepAtATimeYouCanAlwaysReturnToTheFullRecipe")}</p>
        <div class="cook-actions"><button class="btn" data-action="cook-back" ${idx <= 0 ? "disabled" : ""}>${icon("chevron", 15)} ${esc(this.t("back"))}</button><button class="btn" data-action="cook-to-recipe">${esc(this.t("uiBackToRecipe"))}</button><button class="btn primary" data-action="${idx >= n - 1 ? "cook-finish" : "cook-next"}">${esc(this.t(idx >= n - 1 ? "done" : "next"))} ${icon("arrow", 15)}</button></div></div>
        </div></div>`;
    }
    if (this._modal === "plan") {
      size = "plan-anchored";
      const d = this._planDay || dateYmd(new Date());
      const all = asArray(this._data.mealplan).filter((m) => m.date === d);
      content = `<div class="modal-content"><div class="editor-lead"><div><div class="eyebrow">MEALIE ATELIER / ${this.t("mealplan").toUpperCase()}</div><h2>${esc(this.t("planNow"))}</h2><p>${this.t("uiPlanMealsQuicklyWithoutClutter")}</p></div></div>
        <section class="editor-card"><div class="eyebrow">01 / ${this.t("dialogYourMenu")}</div><form class="editor-form" data-form="plan">
          <div class="editor-columns"><label class="field"><span>${esc(this.t("day"))}</span><input type="date" name="date" value="${esc(d)}" required></label>
          <label class="field"><span>${esc(this.t("mealType"))}</span><select name="meal_type">${["dinner", ...this._mealTypes().filter((x) => x !== "dinner")].map((x) => `<option value="${x}">${esc(this._mealTypeLabel(x))}</option>`).join("")}</select></label></div>
          ${this._pickerMarkup()}
          ${
            // A dialog opened for one recipe plans that recipe: no second way to fill the entry.
            this._picker?.pinned
              ? ""
              : `<label class="field plan-note"><span>${esc(this.t("planNoteLabel"))}</span><input type="text" name="note_title" maxlength="120" autocomplete="off" autocapitalize="sentences" enterkeyhint="done" placeholder="${esc(this.t("planNotePlaceholder"))}" value="${esc(this._planNote || "")}" ${this._picker?.selected ? "disabled" : ""} ${this._planNoteHinted() ? 'aria-describedby="plan-note-hint"' : ""}></label><small class="picker-hint" id="plan-note-hint" ${this._planNoteHinted() ? "" : "hidden"}>${esc(this.t("planNoteKept"))}</small>`
          }
          <div class="form-actions"><button class="btn primary" type="submit" data-picker="submit" ${!this._picker?.selected && !String(this._planNote || "").trim() ? "disabled" : ""}>${icon("plus", 14)} ${esc(this.t("addToPlan"))}</button></div>
        </form></section>
        ${
          all.length
            ? `<section class="editor-card"><div class="eyebrow">02 / ${this.t("dialogPlanned")}</div>${this._sortMeals(
                all,
              )
                .map(
                  (e) =>
                    `<div class="shopping-row"><div class="shopping-name"><small>${esc(this._mealTypeLabel(e.entryType))}</small> ${esc(mealName(e))}</div><button class="btn tiny" data-action="remove-meal" data-value="${esc(e.id)}" ${String(e.id).startsWith("pending-") ? 'disabled aria-disabled="true"' : ""} aria-label="${esc(String(e.id).startsWith("pending-") ? this.t("uiSaving") : this.t("removeMeal", { name: mealName(e) || this._mealTypeLabel(e.entryType), mealType: this._mealTypeLabel(e.entryType) }))}">${icon("close", 14)}</button></div>`,
                )
                .join("")}</section>`
            : ""
        }</div>`;
    }
    if (this._modal === "create")
      content = `<div class="modal-content"><div class="editor-lead"><div><div class="eyebrow">MEALIE ATELIER / ${this.t("dialogNewRecipe")}</div><h2>${esc(this.t("create"))}</h2><p>${this.t("uiStartWithARecipeTitleAddDetailsAfterCreating")}</p></div></div>
      <section class="editor-card"><div class="eyebrow">01 / ${this.t("dialogRecipeTitle")}</div><form class="editor-form" data-form="create"><label class="field"><span>${esc(this.t("name"))} *</span><input name="name" required maxlength="120" data-autofocus placeholder="${this.t("uieGLemonPastaWithSpinach")}"></label><div class="form-actions"><button type="submit" class="btn primary">${icon("plus", 14)} ${esc(this.t("create"))}</button></div></form></section></div>`;
    if (this._modal === "import")
      content = `<div class="modal-content"><div class="editor-lead"><div><div class="eyebrow">MEALIE ATELIER / ${esc(this.t("importKicker"))}</div><h2>${esc(this.t("import"))}</h2><p>${this.t("uiPasteARecipeLinkMealieHandlesImportingIt")}</p></div></div>
      <section class="editor-card"><div class="eyebrow">01 / ${this.t("dialogSource")}</div><form class="editor-form" data-form="import"><label class="field"><span>${esc(this.t("url"))}</span><input type="url" name="url" required maxlength="2000" placeholder="https://…"></label><p class="editor-sub">${esc(this.t("importTip"))}</p><div class="form-actions"><button type="submit" class="btn primary">${icon("arrow", 14)} ${esc(this.t("import"))}</button></div></form></section></div>`;
    if (this._modal === "edit" && this._detail) {
      const rec = this._detail;
      const instructions = asArray(rec.recipeInstructions);
      size = "large";
      content = `<div class="modal-content atelier-editor">
        <div class="editor-lead"><div><div class="eyebrow">MEALIE ATELIER / ${this.t("dialogRecipeStudio")}</div><h2>${this.t("uiEditRecipe")}</h2><p class="editor-context">${esc(rec.name)}</p>
        <p>${this.t("uiDetailsIngredientsAndInstructionsInOneClearWorkflow")}</p></div></div>
        <form data-form="edit" class="editor-form" novalidate>
        ${this._editorPhotoSection()}
        <section class="editor-card"><div class="eyebrow">01 / ${this.t("dialogBasics")}</div><h3>${esc(this.t("editorNameAndDescription"))}</h3><p class="editor-sub">${this.t("uiYourRecipeTitleSummaryAndServingSize")}</p>
          <label class="field"><span>${esc(this.t("name"))} *</span><input name="name" required maxlength="120" value="${esc(rec.name)}" placeholder="${esc(this.t("name"))}"></label>
          <div class="editor-columns"><label class="field"><span>${esc(this.t("description"))}</span><textarea name="description" rows="3" maxlength="2000" placeholder="${this.t("uiWhatMakesThisSpecial")}">${esc(rec.description)}</textarea></label>
          <label class="field"><span>${esc(this.t("servingsNumber"))}</span><input type="number" min="0" max="100" step="any" name="servings" value="${Number(rec.recipeServings) > 0 ? Number(rec.recipeServings) : ""}"><span>${this.t("uiShownInRecipesAndPrint")}</span></label></div></section>
        ${this._editorIngredientsSection()}
        <section class="editor-card"><div class="eyebrow">03 / ${this.t("dialogStepByStep")}</div><h3>${esc(this.t("instructions"))}</h3>
          <p class="editor-sub">${esc(this.t("editorStepsHint"))}</p>
          <div class="editor-steps" data-steps-editor>${(instructions.length ? instructions : [{ text: "" }]).map((step, i) => this._stepEditRow(instructionText(step), i, step?.id || "")).join("")}</div>
          <button type="button" class="editor-add-step" data-action="step-add">+ ${this.t("uiAddAStep")}</button></section>
        ${this._editorHistorySection()}
        <div class="editor-footer"><small>${this.t("uiChangesAreSentToMealieOnlyWhenYouSave")}</small>
          <button type="submit" class="btn primary">${icon("check", 14)} ${esc(this.t("save"))}</button></div>
        </form></div>`;
    }
    if (this._modal === "create-list")
      content = `<div class="modal-content"><div class="editor-lead"><div><div class="eyebrow">MEALIE ATELIER / ${esc(this.t("shoppingKicker"))}</div><h2>${esc(this.t("createList"))}</h2><p>${this.t("uiGiveYourShoppingListAName")}</p></div></div>
      <section class="editor-card"><div class="eyebrow">01 / ${esc(this.t("listName"))}</div><form class="editor-form" data-form="create-list"><label class="field"><span>${esc(this.t("listName"))} *</span><input name="name" maxlength="100" required data-autofocus placeholder="${this.t("uieGWeeklyGroceries")}"></label><div class="form-actions"><button type="submit" class="btn primary">${icon("plus", 14)} ${esc(this.t("createList"))}</button></div></form></section></div>`;
    if (this._modal === "shopping-edit") {
      const item = this._offlineItems(asArray(this._data.shopping?.items)).find(
        (x) => String(x.id) === String(this._shoppingEditId),
      );
      const from = item ? this._shoppingEditFields(item) : null;
      content = from
        ? `<div class="modal-content"><div class="editor-lead"><div><div class="eyebrow">MEALIE ATELIER / ${esc(this.t("shoppingKicker"))}</div><h2>${esc(this.t("shoppingEditTitle"))}</h2><p>${esc(this.t(from.freeText ? "shoppingEditTipFreeText" : "shoppingEditTip"))}</p></div></div>
      <section class="editor-card"><div class="eyebrow">01 / ${esc(this.t("itemFallback"))}</div><form class="editor-form" data-form="shopping-edit"><label class="field"><span>${esc(this.t("shoppingItemName"))} *</span><input name="name" maxlength="250" required data-autofocus value="${esc(from.name)}"></label>
      <label class="field"><span>${esc(this.t("shoppingItemQuantity"))}</span><input name="quantity" type="number" inputmode="decimal" min="0" max="100000" step="any" value="${esc(from.quantity || "")}"></label>
      ${from.freeText ? "" : `<label class="field"><span>${esc(this.t("shoppingItemNote"))}</span><input name="note" maxlength="250" value="${esc(from.note)}"></label>`}
      <div class="form-actions"><button type="button" class="btn" data-action="close-modal">${esc(this.t("shoppingCancel"))}</button><button type="submit" class="btn primary">${icon("check", 14)} ${esc(this.t("save"))}</button></div></form></section></div>`
        : `<div class="modal-content"><p class="notice">${esc(this.t("shoppingItemGone"))}</p><div class="form-actions"><button type="button" class="btn primary" data-action="close-modal">${esc(this.t("close"))}</button></div></div>`;
    }
    if (this._modal === "shopping-clear") {
      const count = this._shoppingClearable(
        this._offlineItems(asArray(this._data.shopping?.items)).filter(
          (x) => String(x.shoppingListId) === String(this._activeList),
        ),
      );
      content = `<div class="modal-content"><div class="editor-lead"><div><div class="eyebrow">MEALIE ATELIER / ${esc(this.t("shoppingKicker"))}</div><h2>${esc(this.t("shoppingClearTitle"))}</h2><p>${esc(this.tp("shoppingClearConfirm", count))}</p></div></div>
      <section class="editor-card"><div class="form-actions"><button type="button" class="btn" data-action="close-modal" data-autofocus>${esc(this.t("shoppingCancel"))}</button><button type="button" class="btn primary" data-action="shopping-clear-confirm" ${count ? "" : "disabled"}>${icon("trash", 14)} ${esc(this.t("shoppingClearTicked"))}</button></div></section></div>`;
    }
    if (this._modal === "recipe-to-list" && this._detail) {
      const lists = asArray(this._data.shopping?.lists);
      content = `<div class="modal-content"><div class="editor-lead"><div><div class="eyebrow">MEALIE ATELIER / ${esc(this.t("shoppingKicker"))}</div><h2>${esc(this.t("shoppingFromRecipe"))}</h2><p>${esc(this.t("addFromRecipeTip"))}</p>${this._servingsListNoteHtml()}</div></div>
      <section class="editor-card"><div class="eyebrow">01 / ${this.t("shopping")}</div><form class="editor-form" data-form="recipe-to-list">
      ${lists.length ? `<label class="field"><span>${esc(this.t("selectList"))}</span><select name="list_id" required>${lists.map((l) => `<option value="${esc(l.id)}" ${String(l.id) === this._activeList ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select></label>` : `<p class="notice">${esc(this.t("addListFirst"))}</p>`}
      <div class="form-actions"><button type="button" class="btn" data-action="create-list-form">${icon("plus", 14)} ${esc(this.t("createList"))}</button>${lists.length ? `<button type="submit" class="btn primary">${icon("cart", 14)} ${esc(this.t("shoppingAddRecipe"))}</button>` : ""}</div></form></section></div>`;
    }
    if (this._modal === "print") {
      const d = this._design;
      const name =
        this._printKind === "recipe"
          ? this._detail?.name
          : this._printKind === "shopping"
            ? this.t("shopping")
            : this.t("mealplan");
      const paperIngredients =
        this._printKind === "recipe"
          ? asArray(this._detail?.recipeIngredient).map((row) => this._servingsRow(row))
          : this._printKind === "shopping"
            ? asArray(this._data.shopping?.items)
                .filter((x) => String(x.shoppingListId) === String(this._activeList))
                .filter((x) => d.print_completed === true || !x.checked)
                .map((x) => {
                  const parts = this._shoppingParts(x);
                  return parts ? { html: shoppingPartsHtml(parts) } : this._shoppingPrintText(x);
                })
            : Array.from({ length: this._config.week_days }, (_, i) => {
                const day = addDays(this._weekStart, i);
                const meals = this._plannedMeals()
                  .filter((m) => m.date === dateYmd(day))
                  .map(mealName)
                  .filter(Boolean);
                return {
                  day: dayString(this._locale, day, { weekday: "short", day: "numeric" }),
                  meals: meals.join(", "),
                };
              });
      const paperMethod =
        this._printKind === "recipe"
          ? asArray(this._detail?.recipeInstructions).map((x) => plainMarkdown(instructionText(x)))
          : this._printKind === "shopping"
            ? ["", ""]
            : [];
      // The preview follows the rules of buildPrintDocument, so what is ticked here is what gets printed.
      const printRecipe = this._printKind === "recipe" ? this._detail : null;
      const paperStyle = ["editorial", "compact", "minimal"].includes(d.print_style)
        ? d.print_style
        : "editorial";
      const paperTick =
        this._printKind !== "mealplan" && d.print_checkboxes !== false
          ? '<i class="paper-tick" aria-hidden="true"></i>'
          : "";
      const paperDekText = printRecipe
        ? String(printRecipe.description || "").trim()
        : this.t("uiPrintPreviewDescription");
      const paperDek = paperDekText ? `<p>${esc(shortenAtWord(paperDekText, 120))}</p>` : "";
      const paperImage =
        printRecipe && paperStyle !== "minimal" && d.print_image === true
          ? imageOk(printRecipe.imageUrl)
          : "";
      const paperPhoto = paperImage
        ? `<div class="paper-photo"><img src="${esc(paperImage)}" alt=""></div>`
        : "";
      const paperMacro = (label, value) => {
        const clean = String(value ?? "").trim();
        return clean ? `<div><b>${esc(clean)}</b> ${esc(label)}</div>` : "";
      };
      const paperFacts = printRecipe?.nutrition;
      const paperNutrition =
        printRecipe && d.print_nutrition === true && paperFacts && typeof paperFacts === "object"
          ? `<div class="paper-nutrition"><div class="paper-label">${esc(this.t("nutrition"))}</div><div class="paper-macros">${[
              paperMacro(this.t("printDocCalories"), paperFacts.calories),
              paperMacro(this.t("printDocProtein"), paperFacts.proteinContent),
              paperMacro(this.t("printDocCarbs"), paperFacts.carbohydrateContent),
              paperMacro(this.t("printDocFat"), paperFacts.fatContent),
            ].join("")}</div></div>`
          : "";
      const paperNotes =
        d.print_notes !== false &&
        !(printRecipe && asArray(printRecipe.recipeInstructions).length > 18)
          ? `<div class="paper-notes"><div class="paper-label">${esc(this.t(printRecipe ? "journalNote" : "printNotes"))}</div><i></i><i></i></div>`
          : "";
      size = "large";
      content = `<div class="modal-content"><div class="editor-lead"><div><div class="eyebrow">${esc(this.t("printStudioEyebrow"))}</div>
      <h2>${esc(this.t("uiPrintHeroTitle"))}</h2><p>${esc(this.t("uiPrintHeroDescription"))}</p></div></div>
      <div class="print-setup"><div><div class="eyebrow print-section-heading">01 / ${esc(this.t("uiPrintStyle"))}</div>
      ${[
        ["editorial", this.t("uiPrintEditorial"), this.t("uiPrintEditorialDescription")],
        ["compact", this.t("uiPrintCompact"), this.t("uiPrintCompactDescription")],
        ["minimal", this.t("uiPrintInkSaver"), this.t("uiPrintInkSaverDescription")],
      ]
        .map(
          ([v, title, description]) =>
            `<button type="button" data-action="print-style" data-value="${v}" aria-pressed="${d.print_style === v ? "true" : "false"}" class="print-option ${d.print_style === v ? "active" : ""}"><div class="print-symbol">${v === "editorial" ? "Aa" : v === "compact" ? "≡" : "○"}</div><div><strong>${esc(title)}</strong><span>${esc(description)}</span></div></button>`,
        )
        .join("")}
      <div class="eyebrow print-detail-heading">02 / ${esc(this.t("uiPrintDetails"))}</div>
      ${this._printKind === "recipe" ? `<label class="editor-check"><input type="checkbox" data-input="print-image" ${d.print_image ? "checked" : ""}> ${esc(this.t("uiPrintIncludePhoto"))}</label>` : ""}
      ${this._printKind === "recipe" ? `<label class="editor-check"><input type="checkbox" data-input="print-nutrition" ${d.print_nutrition === true ? "checked" : ""}> ${esc(this.t("uiPrintIncludeNutrition"))}</label>` : ""}
      ${this._printKind === "shopping" ? `<label class="editor-check"><input type="checkbox" data-input="print-completed" ${d.print_completed ? "checked" : ""}> ${esc(this.t("uiPrintIncludeCompleted"))}</label>` : ""}
      ${this._printKind !== "mealplan" ? `<label class="editor-check"><input type="checkbox" data-input="print-checkboxes" ${d.print_checkboxes !== false ? "checked" : ""}> ${esc(this.t("uiPrintIncludeCheckboxes"))}</label>` : ""}
      <label class="editor-check"><input type="checkbox" data-input="print-notes" ${d.print_notes !== false ? "checked" : ""}> ${esc(this.t("uiPrintIncludeNotes"))}</label>
      <button class="btn primary print-submit" type="button" data-action="print-now">${icon("print", 17)} ${esc(this.t("uiPrintOpenPreview"))}</button>
      <p class="print-guide">${esc(this.t("uiPrintGuide"))}${this._printKind === "mealplan" ? ` ${esc(this.t("uiPrintGuideLandscape"))}` : ""}</p></div>
      <div><div class="eyebrow print-section-heading">${esc(this.t("uiPrintPaperPreview"))}</div><div class="print-paper style-${paperStyle} kind-${this._printKind} ${this._printKind === "mealplan" ? "landscape" : ""}"><div class="paper-kicker">MEALIE / ATELIER</div>
        <h3>${esc(name || this.t("uiYourRecipe"))}</h3>${paperDek}<div class="paper-line"></div>${paperPhoto}${paperNutrition}<div class="paper-cols">
          <div class="paper-col"><div class="paper-label">${esc(this._printKind === "mealplan" ? this.t("uiPrintDayMeal") : this.t("uiPrintIngredientsItems"))}</div>${
            this._printKind === "mealplan"
              ? paperIngredients
                  .map(
                    (x) =>
                      `<div class="paper-preview-row paper-day-row"><b>${esc(x.day)}</b> ${esc(x.meals)}</div>`,
                  )
                  .join("")
              : paperIngredients
                  .slice(0, 7)
                  .map(
                    (x) =>
                      `<div class="paper-preview-row">${paperTick}<span>${x?.html ?? esc(x)}</span></div>`,
                  )
                  .join("") || '<div class="paper-preview-row">–</div>'
          }</div>
          ${
            this._printKind === "shopping"
              ? ""
              : `<div class="paper-col"><div class="paper-label">${esc(this._printKind === "mealplan" ? this.t("uiPrintNotesOnly") : this.t("uiPrintPreparationNotes"))}</div>${
                  this._printKind === "mealplan"
                    ? paperIngredients
                        .map(
                          () =>
                            '<div class="paper-preview-row paper-day-row paper-write-row">&nbsp;</div>',
                        )
                        .join("")
                    : paperMethod
                        .slice(0, 5)
                        .map(
                          (x, i) =>
                            `<div class="paper-preview-row"><b>${i + 1}.</b> ${esc(shortenAtWord(x, 110))}</div>`,
                        )
                        .join("") || '<div class="paper-preview-row">–</div>'
                }</div>`
          }</div>
          ${paperNotes}<div class="paper-foot">${esc(this.t("uiPrintDesignedForPaper"))}</div></div></div></div></div>`;
    }
    if (this._modal === "settings") {
      const d = this._design;
      const theme = this._resolvedTheme(d.theme);
      content = `<div class="modal-content"><div class="eyebrow">${esc(this.t("designSystemEyebrow"))}</div><h2 class="settings-title">${esc(this.t("settings"))}</h2>
        <div class="settings-group"><h3>${esc(this.t("theme"))}</h3><div class="range"><button class="range-option" data-action="design" data-field="theme" data-value="auto" aria-pressed="${d.theme === "auto" ? "true" : "false"}">${esc(this.t("themeAuto"))}</button><button class="range-option" data-action="design" data-field="theme" data-value="dark" aria-pressed="${d.theme === "dark" ? "true" : "false"}">${esc(this.t("dark"))}</button><button class="range-option" data-action="design" data-field="theme" data-value="light" aria-pressed="${d.theme === "light" ? "true" : "false"}">${esc(this.t("light"))}</button></div></div>
        <div class="settings-group"><h3>${esc(this.t("accent"))}</h3><div class="swatches">${COLORS.map(
          (value) => {
            // The light theme paints the default accent herb green, so that swatch must look and read herb green.
            const herb = theme === "light" && value === DEFAULTS.accent;
            const color = herb ? "#3e6b48" : value;
            const name = herb ? this.t("accentHerbLightDefault") : this.t(COLOR_NAMES[value]);
            const chosen = String(d.accent).toLowerCase() === value;
            return `<button class="swatch ${chosen ? "chosen" : ""}" style="background:${color}" data-action="design" data-field="accent" data-value="${value}" title="${esc(name)}" aria-label="${esc(`${this.t("accent")}: ${name}`)}" aria-pressed="${chosen ? "true" : "false"}"></button>`;
          },
        ).join("")}</div></div>
        <div class="settings-group"><h3>${esc(this.t("density"))}</h3><div class="range"><button class="range-option" data-action="design" data-field="density" data-value="compact" aria-pressed="${d.density === "compact" ? "true" : "false"}">${esc(this.t("compact"))}</button><button class="range-option" data-action="design" data-field="density" data-value="comfortable" aria-pressed="${d.density === "comfortable" ? "true" : "false"}">${esc(this.t("comfortable"))}</button></div></div>
        <div class="settings-group"><h3>${esc(this.t("displaySize"))}</h3><p class="settings-hint">${esc(this.t("displaySizeHint"))}</p><div class="range">${[
          ["normal", "displaySizeNormal"],
          ["large", "displaySizeLarge"],
          ["xlarge", "displaySizeXlarge"],
        ]
          .map(
            ([value, label]) =>
              `<button class="range-option" data-action="design" data-field="display_size" data-value="${value}" aria-pressed="${this._displaySize() === value ? "true" : "false"}">${esc(this.t(label))}</button>`,
          )
          .join("")}</div></div>
        <div class="settings-group"><h3>${esc(this.t("recipeView"))}</h3><p class="settings-hint">${esc(this.t("recipeViewHint"))}</p><div class="range">${[
          ["window", "recipeViewWindow"],
          ["full", "recipeViewFull"],
        ]
          .map(
            ([value, label]) =>
              `<button class="range-option" data-action="design" data-field="recipe_view" data-value="${value}" aria-pressed="${this._recipeView() === value ? "true" : "false"}">${esc(this.t(label))}</button>`,
          )
          .join("")}</div></div>
        <div class="settings-group"><label class="field"><span>${esc(this.t("columns"))}</span><select data-input="columns"><option value="2" ${Number(d.columns) === 2 ? "selected" : ""}>2</option><option value="3" ${Number(d.columns) === 3 ? "selected" : ""}>3</option><option value="4" ${Number(d.columns) === 4 ? "selected" : ""}>4</option></select></label></div>
        <div class="settings-group"><label class="field"><span>${esc(this.t("pageSize"))}</span><select data-input="page-size">${(PAGE_SIZES.includes(this._pageSize()) ? PAGE_SIZES : [...PAGE_SIZES, this._pageSize()].sort((a, b) => a - b)).map((n) => `<option value="${n}" ${n === this._pageSize() ? "selected" : ""}>${n}</option>`).join("")}</select></label></div>
        <div class="settings-group"><label class="field"><span>${esc(this.t("language"))}</span><select data-input="language" aria-label="${esc(this.t("language"))}"><option value="auto" ${(d.language || "auto") === "auto" ? "selected" : ""}>${esc(this.t("languageAuto"))}</option>${Object.keys(
          LABELS,
        )
          .map(
            (locale) =>
              `<option value="${esc(locale)}" ${d.language === locale ? "selected" : ""}>${esc(LABELS[locale].languageName || locale)}</option>`,
          )
          .join("")}</select></label></div>
        <div class="settings-group"><h3>${this.t("uiMotionTransitions")}</h3><p class="settings-hint">${this.t("uiThoughtfulMotionThatHelpsNavigationYourReducedMotionDeviceSettingAlwaysTakesPriority")}</p><div class="range">${[
          ["expressive", this.t("uiExpressive")],
          ["balanced", this.t("uiSubtle")],
          ["off", this.t("uiOff")],
        ]
          .map(
            ([v, label]) =>
              `<button class="range-option" data-action="design" data-field="motion" data-value="${v}" aria-pressed="${d.motion === v ? "true" : "false"}">${label}</button>`,
          )
          .join("")}</div></div>
        <div class="settings-group"><h3>${this.t("uiPhotoCrop")}</h3><div class="range">${[
          ["portrait", this.t("uiTall")],
          ["square", this.t("uiSquare")],
          ["landscape", this.t("uiWide")],
        ]
          .map(
            ([v, label]) =>
              `<button class="range-option" data-action="design" data-field="photo_ratio" data-value="${v}" aria-pressed="${d.photo_ratio === v ? "true" : "false"}">${label}</button>`,
          )
          .join("")}</div></div>
        <div class="settings-group"><h3>${this.t("uiCornerStyle")}</h3><div class="range">${[
          ["large", this.t("uiRound")],
          ["small", this.t("uiSoft")],
          ["square", this.t("uiSquareEckig")],
        ]
          .map(
            ([v, label]) =>
              `<button class="range-option" data-action="design" data-field="radius" data-value="${v}" aria-pressed="${(d.radius || "large") === v ? "true" : "false"}">${label}</button>`,
          )
          .join("")}</div></div>
        <div class="settings-group"><label class="field"><span><input type="checkbox" data-input="show-images" ${d.show_images !== false ? "checked" : ""}> ${esc(this.t("pictures"))}</span></label></div>
        <div class="settings-group"><label class="field"><span><input type="checkbox" data-input="shopping-parse" ${d.shopping_parse !== false ? "checked" : ""}> ${esc(this.t("shoppingParseSetting"))}</span></label></div>
        <div class="settings-group"><h3>${esc(this.t("editorPrintStudio"))}</h3><p class="settings-hint">${this.t("uiSeparateA4LayoutsForRecipesShoppingAndYourWeeklyPlan")}</p><button class="btn" data-action="print-settings">${icon("print", 14)} ${this.t("uiOpenPrintSettings")}</button></div>
        <div class="settings-group support-group"><h3>${this.t("uiEnjoyingTheAtelier")}</h3><p class="settings-hint">${this.t("uiIfItMakesYourKitchenRoutineBetterYouCanOptionallySupportItsDevelopmentOnKoFi")}</p><a class="btn support-link" href="https://ko-fi.com/allesautomatisch" target="_blank" rel="noopener noreferrer">${icon("spark", 14)} ${this.t("uiSayThanksOnKoFi")} <span aria-hidden="true">↗</span></a></div>
        <p class="settings-hint">${esc(this.t("configured"))}</p><div class="form-actions design-actions"><button class="btn" data-action="reset-design">${esc(this.t("resetDesign"))}</button><button class="btn primary" data-action="close-modal">${esc(this.t("done"))}</button></div></div>`;
    }
    const dialogTitles = {
      command: this.t("uiQuickActions"),
      nutrition: this.t("nutrition"),
      journal: this.t("journal"),
      recipe: this._detail?.name || this.t("recipes"),
      cook: this.t("cooking"),
      plan: this.t("mealplan"),
      create: this.t("create"),
      import: this.t("import"),
      edit: this.t("edit"),
      "create-list": this.t("createList"),
      "shopping-edit": this.t("shoppingEditTitle"),
      "shopping-clear": this.t("shoppingClearTitle"),
      "recipe-to-list": this.t("shoppingFromRecipe"),
      print: this.t("uiPrintStudioSettings"),
      settings: this.t("settings"),
    };
    const title = esc(dialogTitles[this._modal] || this.t("settings"));
    return `<div class="modal-backdrop${size.includes("is-full") ? " is-full" : ""}" data-action="backdrop"><div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${title}" tabindex="-1">${closing}<div class="modal-bar-title" aria-hidden="true">${title}</div>${content}</div></div>`;
  },
};
