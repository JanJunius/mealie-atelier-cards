/* Add kitchen workflows to the card while routing remote calls through the shared bridge client. */
const _atOriginalBody = MealieAtelierCard.prototype._body;
const _atOriginalRefresh = MealieAtelierCard.prototype._refresh;
const _atOriginalClick = MealieAtelierCard.prototype._handleClick;
const _atOriginalSubmit = MealieAtelierCard.prototype._handleSubmit;
const _atOriginalModal = MealieAtelierCard.prototype._modalHtml;
const _atOriginalOpenRecipe = MealieAtelierCard.prototype._openRecipe;
const _atOriginalTick = MealieAtelierCard.prototype._tickTimers;
const _atOriginalConnected = MealieAtelierCard.prototype.connectedCallback;
const _atOriginalDisconnected = MealieAtelierCard.prototype.disconnectedCallback;
// Date-only values are read as local calendar days (never UTC) so no timezone shifts them by one day.
const atParseDay = (d) => {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d));
  return day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(d);
};
// The year appears only when it is not the current one; spaces are non-breaking so a date never wraps.
const atDate = (d, locale = "en-US") => {
  const x = atParseDay(d);
  if (Number.isNaN(x.getTime())) return "";
  const options = { day: "numeric", month: "short" };
  if (x.getFullYear() !== new Date().getFullYear()) options.year = "numeric";
  return x.toLocaleDateString(locale, options).replace(/ /g, "\u00a0");
};
// "expired" when the day has passed, "soon" within the next three days, otherwise "".
const atExpiry = (d) => {
  const x = atParseDay(d);
  if (!d || Number.isNaN(x.getTime())) return "";
  const today = new Date();
  const days = Math.round(
    (x - new Date(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000,
  );
  return days < 0 ? "expired" : days < 4 ? "soon" : "";
};
// The discover draft starts from the saved profile. A draft built from the placeholder state (before the first
// studio_state, revision 0) that the user has not touched is rebuilt once the real state arrives.
const atDiscoverDraft = (studio, existing) => {
  const real = Number(studio?.revision) > 0;
  if (existing && !(existing.placeholder && real && !existing.touched)) return existing;
  const p = studio?.profile || {};
  return {
    step: existing?.step || 0,
    placeholder: !real,
    touched: false,
    mealStyle:
      p.mealStyle ||
      (p.diets?.includes("vegan")
        ? "vegan"
        : p.diets?.includes("vegetarian")
          ? "vegetarian"
          : "any"),
    cookbooks: [...(p.cookbooks || [])],
    kidFriendly: p.kidFriendly === true,
    people: Number(p.people) || 2,
    maxMinutes: AtelierStudio.discoverMinutes(p.maxMinutes),
    usePantry: p.usePantry !== false,
    exclude: [...(p.exclude || [])],
  };
};
const atQty = (n, locale = "en-US") =>
  n == null ? "?" : Number(n).toLocaleString(locale, { maximumFractionDigits: 1 });
const atInitially = () => ({
  revision: 0,
  profile: { people: 2, maxMinutes: 40, diets: [], exclude: [], quietHours: false },
  pantry: [],
  journal: {},
  family: { members: [], session: null },
});
// Core results carry translation keys; resolve them in the active locale.
const atMessage = (t, item) => t(item.key, item.values);
const atAisleKeys = {
  chilled: "studioAisleChilled",
  pantry: "studioAislePantry",
  spices: "studioAisleSpices",
  protein: "studioAisleProtein",
  produce: "studioAisleProduce",
};
function atGroup(rows) {
  return [...new Set(rows.map((x) => x.category))].map((k) => ({
    category: k,
    rows: rows.filter((x) => x.category === k),
  }));
}
const STUDIO_POLL_FAST_MS = 3000;
const STUDIO_POLL_SLOW_MS = 12000;
Object.assign(MealieAtelierCard.prototype, {
  async _studioRefresh({ silent = false } = {}) {
    try {
      const v = await this._ws("studio_state");
      if (v && Number.isInteger(v.revision)) {
        const prev = this._studio?.revision;
        const cookBefore = this._cookIndex;
        this._studio = v;
        this._journal = v.journal || {};
        const servingsMoved = this._servingsAfterStudio(v.family?.session);
        // While this card still sends its own step, the server's older step must not win.
        if (
          this._modal === "cook" &&
          this._detail &&
          !this._cookStepSync &&
          v.family?.session?.slug === this._detail.slug &&
          !this._cookSessionDone(v.family.session, v.journal)
        ) {
          const steps = asArray(this._detail.recipeInstructions);
          this._cookIndex = Math.min(
            Math.max(0, Number(v.family.session.step) || 0),
            Math.max(0, steps.length - 1),
          );
        }
        if (this._cookIndex !== cookBefore && this._readSpeaking) this._stopReading();
        const stepMoved = this._cookIndex !== cookBefore;
        // The displayed step must always match the internal one, even when the revision is unchanged.
        if (
          !silent ||
          this._cookIndex !== cookBefore ||
          ((prev !== v.revision || servingsMoved) &&
            !this.shadowRoot.activeElement?.matches?.("input,textarea,select"))
        )
          this._render();
        // A step moved by another device opens at the top, like the local buttons.
        if (stepMoved) this._resetCookScroll();
        return true;
      }
    } catch (error) {
      this._studioError = error?.message || this.t("studioConnectionFailed");
      if (!silent) this._render();
    }
    return false;
  },
  /**
   * The Bridge reports a person who still has tasks as a bare `invalid_request` with an English
   * message. That one message is mapped to its translated text; every other error keeps `_errorText`.
   */
  _studioErrorText(error) {
    if (error?.code === "invalid_request" && /still has cooking tasks/i.test(error.message || ""))
      return this.t("errMemberHasTasks");
    return this._errorText(error);
  },
  async _studioWrite(action, payload) {
    // The personal journal needs no write grant; only a read-only kitchen blocks it.
    const allowed = action === "journal_set" ? this._canJournal : this._permissions.can_write;
    if (!allowed) {
      this._error = this._noWriteGrant ? this._noWriteGrantText : this.t("readOnlyHint");
      this._render();
      return false;
    }
    try {
      const next = await this._ws("studio_update", {
        action,
        payload,
        expected_revision: this._studio?.revision ?? 0,
      });
      this._studio = next;
      this._journal = next.journal || {};
      this._servingsAfterStudio(next.family?.session);
      this._studioError = next.alarmWarnings?.join("; ") || "";
      this._render();
      return true;
    } catch (error) {
      this._studioError = error?.code
        ? this._studioErrorText(error)
        : error?.message || this.t("studioSaveFailed");
      await this._studioRefresh();
      await this._recoverPermissions(error);
      return false;
    }
  },
  /** Adopts the shared amount after a studio state arrived; stops a queued write for a session that is gone. */
  _servingsAfterStudio(session) {
    if (!session || session.slug !== this._detail?.slug) this._servingsCancelWrite();
    return this._servingsFollowSession(session);
  },
  _servingsCancelWrite() {
    clearTimeout(this._servingsTimer);
    this._servingsTimer = null;
    this._servingsWritePending = false;
  },
  /** Hook of the servings stepper: share the new amount with the running session after 400 ms idle. */
  _servingsDidChange() {
    const session = this._studio?.family?.session;
    if (
      !session ||
      session.slug !== this._detail?.slug ||
      this._permissions.features?.session_servings !== true ||
      !this._permissions.can_write ||
      this._kidView
    )
      return;
    this._servingsWritePending = true;
    clearTimeout(this._servingsTimer);
    const slug = session.slug;
    this._servingsTimer = setTimeout(async () => {
      this._servingsTimer = null;
      const live = this._studio?.family?.session;
      try {
        const fields = this._servingsSessionFields();
        if (live && live.slug === slug && this._detail?.slug === slug && "servings" in fields)
          await this._studioWrite("session_servings", { session_id: live.id, ...fields });
      } finally {
        if (!this._servingsTimer) this._servingsWritePending = false;
      }
    }, 400);
  },
  /** Voice next/back: same effects as the cook-next/cook-back buttons (render, scroll, shared step). */
  _voiceStep(delta) {
    const last = Math.max(0, asArray(this._detail?.recipeInstructions).length - 1);
    this._cookIndex = Math.min(last, Math.max(0, this._cookIndex + delta));
    this._render();
    this._resetCookScroll();
    const session = this._studio?.family?.session;
    if (session && session.slug === this._detail?.slug && this._permissions?.can_write)
      return this._studioSyncStep(session.id, this._cookIndex);
  },
  /**
   * Send the shared cooking step. Quick clicks are sent one after another and only the newest
   * step that is still waiting goes out, so an older answer never moves the dialog back. A failed
   * write drops what is waiting and shows the step the shared session really has.
   */
  _studioSyncStep(sessionId, step) {
    this._cookStepWanted = { sessionId, step };
    if (!this._cookStepSync)
      this._cookStepSync = (async () => {
        let failed = false;
        try {
          while (this._cookStepWanted) {
            const wanted = this._cookStepWanted;
            this._cookStepWanted = null;
            failed = !(await this._studioWrite("session_step", {
              session_id: wanted.sessionId,
              step: wanted.step,
            }));
            if (failed) this._cookStepWanted = null;
          }
        } finally {
          this._cookStepSync = null;
        }
        if (failed) await this._studioRefresh();
      })();
    return this._cookStepSync;
  },
  /**
   * A shared session that sits on the last step of its recipe after the cooking was finished is
   * done, even when the session_end write failed or this user may not write. The journal stamp
   * (`lastCooked`) is not older than the session start, or this device finished that session.
   */
  _cookSessionDone(session, journal = this._studio?.journal) {
    if (!session || this._detail?.slug !== session.slug) return false;
    const last = Math.max(0, asArray(this._detail.recipeInstructions).length - 1);
    if (!(Number(session.step) >= last)) return false;
    if (this._cookDoneSessions?.has(session.id)) return true;
    const finished = Date.parse(journal?.[session.slug]?.lastCooked);
    const started = Date.parse(session.started);
    return Number.isFinite(finished) && (!Number.isFinite(started) || finished >= started);
  },
  /** Step count of the shared session's recipe, or null while it is not known yet. */
  _sessionStepTotal(session) {
    if (!session?.slug) return null;
    if (this._detail?.slug === session.slug) {
      const count = asArray(this._detail.recipeInstructions).length;
      if (count) return count;
    }
    return this._sessionStepTotals?.[session.slug] || null;
  },
  /** Look up and remember the step count of the session's recipe (once per recipe). */
  async _studioLoadStepTotal(session) {
    if (!session?.slug || this._sessionStepTotal(session)) return;
    this._sessionStepTotals ||= {};
    this._sessionStepLoading ||= new Set();
    if (this._sessionStepLoading.has(session.slug)) return;
    this._sessionStepLoading.add(session.slug);
    try {
      const recipe = await this._ws("recipe", { slug: session.slug });
      const count = asArray(recipe?.recipeInstructions).length;
      if (count) this._sessionStepTotals[session.slug] = count;
    } catch {
      // Without a count the step stays unbounded, as before.
    } finally {
      this._sessionStepLoading.delete(session.slug);
    }
  },
  // The cookbook step comes before any catalog load, so its choices cannot wait for one.
  async _studioLoadCookbooks() {
    if (this._cookbooksRequested) return;
    this._cookbooksRequested = true;
    try {
      const metadata = await this._ws("metadata");
      this._studioCookbooks = AtelierStudio.supportedCookbooks(asArray(metadata?.cookbooks));
      this._render();
    } catch {
      this._cookbooksRequested = false;
    }
  },
  async _studioCatalog() {
    if (this._fullCatalog?.length) return this._fullCatalog;
    if (this._catalogLoading) return [];
    this._catalogLoading = true;
    this._catalogProgress = { loaded: 0, total: null };
    this._render();
    this._revealLoader();
    this._catalogLimited = false;
    this._render();
    try {
      const metadataRequest = this._ws("metadata").catch(() => null);
      const all = [];
      const pageSize = 60;
      const maxRecipes = 600;
      for (let page = 1; page <= Math.ceil(maxRecipes / pageSize); page++) {
        const data = await this._ws("recipes", { page, per_page: 60, search: "" });
        const items = asArray(data?.items);
        const total = Number(data?.total);
        if (Number.isFinite(total) && total >= 0) {
          this._catalogProgress.total = total;
          this._catalogTotal = total;
        }
        all.push(...items);
        this._catalogProgress.loaded = all.length;
        this._paintCatalogProgress();
        if (
          items.length < pageSize ||
          all.length >= maxRecipes ||
          (Number.isFinite(total) && all.length >= total)
        )
          break;
      }
      const metadata = await metadataRequest;
      this._studioCookbooks = AtelierStudio.supportedCookbooks(asArray(metadata?.cookbooks));
      const next = Array.from(new Map(all.map((x) => [x.slug, x])).values()).filter((x) => x.slug);
      const full = [];
      const batchSize = 8;
      for (let i = 0; i < next.length; i += batchSize) {
        const resolved = await Promise.allSettled(
          next.slice(i, i + batchSize).map((r) => this._ws("recipe", { slug: r.slug })),
        );
        resolved.forEach((v, j) => {
          if (v.status === "fulfilled") full.push(v.value);
          else full.push(next[i + j]);
        });
        this._catalogProgress.details = full.length;
        this._paintCatalogProgress();
      }
      this._fullCatalog = full;
      this._catalogLimited =
        this._catalogProgress.total !== null
          ? this._catalogProgress.total > all.length
          : all.length >= maxRecipes;
      this._studioError = "";
    } catch (error) {
      this._studioError = error?.message || this.t("studioAnalysisFailed");
    } finally {
      this._catalogLoading = false;
      this._catalogProgress = null;
      this._render();
    }
    return this._fullCatalog || [];
  },
  /** Bring the Kochinspo wizard back into view only when its top has scrolled out above. */
  _studioLoaderState() {
    const progress = this._catalogProgress;
    const text = progress
      ? progress.details
        ? this.t("studioCatalogDetails", { loaded: progress.details, total: progress.loaded })
        : progress.total
          ? this.t("studioCatalogLoading", { loaded: progress.loaded, total: progress.total })
          : this.t("studioCatalogLoadingCount", { loaded: progress.loaded })
      : this.t("studioDetailsLoading");
    const ratio =
      progress?.details && progress.loaded
        ? 0.1 + 0.9 * Math.min(1, progress.details / progress.loaded)
        : progress?.total
          ? 0.1 * Math.min(1, progress.loaded / progress.total)
          : 0.02;
    return { text, percent: Math.round(ratio * 100) };
  },
  /** The kitchen scene shown while the recipe collection loads. */
  _studioLoader() {
    const { text, percent } = this._studioLoaderState();
    // A foreign re-render rebuilds the scene: the wall-clock phase (loop length 2 x --ds-motion-loading) keeps it seamless.
    const phase = Date.now() % 3600;
    const drop = (x, index, art) =>
      `<g transform="translate(${x} 14)"><g class="studio-loader-drop d${index}">${art}</g></g>`;
    const wisp = (x, index) =>
      `<path class="studio-loader-steam s${index}" d="M${x} 72c-9-10 9-19 0-30s9-19 0-30"/>`;
    const flame = (x, index) =>
      `<path class="studio-loader-flame f${index}" d="M${x} 170c-6-5-5-10 0-16 5 6 6 11 0 16Z"/>`;
    return `<section class="studio-loader" role="status" style="--loader-phase:${phase}ms">
      <svg class="studio-loader-scene" viewBox="0 0 260 186" aria-hidden="true">
        ${wisp(104, 1)}${wisp(130, 2)}${wisp(156, 3)}
        ${drop(
          110,
          1,
          '<path class="studio-loader-leaf" d="M0-12C9-8 11 3 0 12-11 3-9-8 0-12Z"/><path class="studio-loader-vein" d="M0-7V12"/>',
        )}
        ${drop(
          132,
          2,
          '<circle class="studio-loader-tomato" r="10"/><path class="studio-loader-vein" d="M-4-9 0-6l4-3"/>',
        )}
        ${drop(
          152,
          3,
          '<circle class="studio-loader-carrot" r="8"/><circle class="studio-loader-vein" r="3.5"/>',
        )}
        <g class="studio-loader-pot">
          <path class="studio-loader-line" d="M72 112H62a7 7 0 0 0 0 14h10M188 112h10a7 7 0 0 1 0 14h-10"/>
          <rect class="studio-loader-body" x="72" y="94" width="116" height="56" rx="16"/>
          <path class="studio-loader-shine" d="M88 136c8 3 20 4 32 3"/>
        </g>
        <g class="studio-loader-lid">
          <path class="studio-loader-knob" d="M119 84a11 8 0 0 1 22 0"/>
          <rect class="studio-loader-body" x="64" y="84" width="132" height="9" rx="4.5"/>
        </g>
        ${flame(106, 1)}${flame(130, 2)}${flame(154, 3)}
        <path class="studio-loader-line" d="M52 172h156"/>
      </svg>
      <h2>${this.t("studioLoaderTitle")}</h2>
      <p class="studio-loader-hint">${this.t("studioLoaderHint")}</p>
      <div class="studio-loader-track" role="progressbar" aria-label="${esc(this.t("studioLoaderTitle"))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}" style="--done:${percent / 100}"><i></i></div>
      <p class="studio-loader-status">${esc(text)}</p>
    </section>`;
  },
  /** Progress updates touch only the bar and its line: a full render would restart the animation on every batch. */
  _paintCatalogProgress() {
    const loader = this.shadowRoot?.querySelector?.(".studio-loader");
    if (!loader) {
      this._render();
      return;
    }
    const { text, percent } = this._studioLoaderState();
    loader.querySelector(".studio-loader-status").textContent = text;
    const track = loader.querySelector(".studio-loader-track");
    track.setAttribute("aria-valuenow", String(percent));
    track.style.setProperty("--done", String(percent / 100));
  },
  _revealLoader() {
    requestAnimationFrame(() => {
      const loader = this.shadowRoot?.querySelector?.(".studio-loader");
      if (loader && loader.getBoundingClientRect().top < 0)
        loader.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  },
  /** Wait briefly until the next photo is decoded, so the swap never shows an empty frame. */
  async _studioPreloadPhoto(recipe) {
    const src = imageOk(recipe?.imageUrl);
    if (!src || typeof Image !== "function") return;
    const image = new Image();
    image.src = src;
    await Promise.race([
      image.decode?.().catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 700)),
    ]);
  },
  _revealDiscover() {
    requestAnimationFrame(() => {
      const layout = this.shadowRoot.querySelector(".studio-discover-layout");
      // A wizard top that is still on screen is left where it is: nudging by a few pixels reads as a jump.
      if (layout && layout.getBoundingClientRect().top < 0)
        layout.scrollIntoView({ block: "start", behavior: "smooth" });
    });
  },
  /** Scroll to the pantry form only when it is entirely off screen; a visible form keeps the page still. */
  _revealPantryForm(form) {
    const box = form.getBoundingClientRect();
    if (box.bottom > 0 && box.top < window.innerHeight) return;
    form.scrollIntoView({ block: "nearest", behavior: "smooth" });
  },
  _studioSuggestions() {
    return AtelierStudio.suggest(
      this._fullCatalog || asArray(this._data.recipes?.items),
      this._studio.profile,
      this._studio.pantry,
      this._studio.journal,
      this._studioCookbooks || [],
    );
  },
  // Units are stored as "g", "ml" and "stück"; only the piece unit needs a translated label.
  _studioUnit(unit, amount) {
    if (unit !== "stück") return unit || "";
    return amount === 1 ? this.t("studioPieceUnitOne") : this.t("studioPieceUnit");
  },
  // The shopping note keeps the amount the recipe asked for when the row cannot be summed (spoons, cups).
  _studioNoteAmount(item) {
    const de = this._language === "de";
    if (item.needed != null)
      return [this._studioNumber(item.needed), this._studioUnit(item.unit, item.needed)];
    if (item.quantity == null) return ["?", ""];
    const plural = item.quantity > 1;
    const label = {
      el: de ? "EL" : "tbsp",
      tl: de ? "TL" : "tsp",
      cup: de ? (plural ? "Tassen" : "Tasse") : plural ? "cups" : "cup",
    }[item.unit];
    const unit = label || this._studioUnit(item.unit);
    return [this._studioNumber(item.quantity), unit];
  },
  _studioNumber(value) {
    return typeof value === "number"
      ? value.toLocaleString(this._language === "de" ? "de-DE" : "en-US", {
          maximumFractionDigits: 2,
        })
      : value;
  },
  _studioShell(title, lead, content, kicker = this.t("studioKicker")) {
    const limitCopy = `${this.t("studioCatalogLimit")}${this._catalogTotal ? ` ${this.t("studioCatalogTotal", { total: this._catalogTotal })}` : ""}`;
    return `${AtelierUI.pageHeader({ title, description: lead, kicker })}${this._studioError ? `<div class="studio-warning" role="status">${esc(this._studioError)}</div>` : ""}${this._catalogLoading || this._discoverSearching ? this._studioLoader() : `${this._catalogLimited ? `<p class="studio-muted">${esc(limitCopy)}</p>` : ""}${content}`}`;
  },
  _atelierDialog({
    title,
    body = "",
    kind = "confirm",
    confirmLabel = "",
    initialValue = "",
    secondaryLabel = "",
    cancelLabel = "",
    focusCancel = false,
  } = {}) {
    return new Promise((resolve) => {
      const dlg = document.createElement("dialog");
      dlg.className = "at-premium-dialog";
      dlg.setAttribute("aria-labelledby", "at-dialog-title");
      dlg.setAttribute("aria-describedby", "at-dialog-description");
      const copy = String(body).slice(0, 2400);
      const input =
        kind === "prompt"
          ? `<label class="at-prompt-label">${esc(this.t("studioDialogPromptLabel"))}<input type="text" class="at-prompt-input" maxlength="160" value="${esc(initialValue)}" placeholder="${esc(this.t("studioDialogPromptPlaceholder"))}" required></label>`
          : "";
      dlg.innerHTML = `<form method="dialog" class="at-dialog-panel"><span class="eyebrow">${esc(this.t("studioDialogLabel"))}</span><h2 id="at-dialog-title">${esc(title || this.t("studioConfirm"))}</h2><p id="at-dialog-description">${esc(copy).replace(/\n/g, "<br>")}</p>${input}<div class="at-dialog-actions">${kind === "info" ? "" : `<button class="btn" type="submit" value="cancel" formnovalidate>${esc(cancelLabel || this.t("studioCancel"))}</button>`}${secondaryLabel && kind !== "info" ? `<button class="btn" type="submit" value="secondary">${esc(secondaryLabel)}</button>` : ""}<button class="btn primary" type="submit" value="confirm">${esc(kind === "info" ? this.t("studioClose") : confirmLabel || this.t("studioConfirm"))}</button></div></form>`;
      const previous = this.shadowRoot.activeElement;
      const surface = this.shadowRoot.querySelector(".atelier");
      if (surface) {
        const current = getComputedStyle(surface);
        for (const token of [
          "--at-ink",
          "--at-sub",
          "--at-accent",
          "--at-accent-ink",
          "--ds-brand-text",
          "--at-line",
          "--at-surface",
          "--at-panel",
          "--at-panel2",
          ...TINT_KEYS.map((key) => `--at-t-${key}`),
        ]) {
          const value = current.getPropertyValue(token);
          if (value) dlg.style.setProperty(token, value);
        }
      }
      this.shadowRoot.appendChild(dlg);
      // The Cancel button comes first in the form, so Enter would submit it. Confirm instead.
      dlg.querySelector(".at-prompt-input")?.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.isComposing) return;
        event.preventDefault();
        const form = dlg.querySelector("form");
        const confirm = dlg.querySelector('button[value="confirm"]');
        if (form?.requestSubmit) form.requestSubmit(confirm);
        else confirm?.click();
      });
      dlg.addEventListener(
        "close",
        () => {
          const result = dlg.returnValue === "confirm";
          const value =
            kind === "prompt" && result
              ? dlg.querySelector("input")?.value.trim() || ""
              : dlg.returnValue === "secondary"
                ? "secondary"
                : result;
          dlg.remove();
          if (previous?.isConnected) previous.focus?.({ preventScroll: true });
          resolve(value);
        },
        { once: true },
      );
      try {
        dlg.showModal();
        if (input) dlg.querySelector("input")?.focus();
        else if (focusCancel && kind !== "info")
          dlg.querySelector('button[value="cancel"]')?.focus();
        else dlg.querySelector(".btn.primary")?.focus();
      } catch {
        dlg.remove();
        resolve(kind === "prompt" ? "" : false);
      }
    });
  },
  _studioDiagnosticsPanel() {
    const p = this._permissions || {},
      records = this._diagnostics || [];
    const display = records
      .map(
        (r) =>
          `<div class="studio-diagnostic-row"><span>${esc(r.name)}</span><span class="studio-diagnostic-status ${r.ok ? "ok" : "fail"}">${r.ok ? this.t("studioDiagnosticsReachable") : this.t("studioDiagnosticsCheck")}</span>${r.detail ? `<small>${esc(r.detail)}</small>` : ""}</div>`,
      )
      .join("");
    return `<section class="studio-panel studio-diagnostics" aria-labelledby="atelier-system-title">
      ${AtelierUI.sectionHeading({ id: "atelier-system-title", kicker: this.t("studioDiagnosticsKicker"), title: this.t(records.length && records.every((r) => r.ok) ? "studioDiagnosticsPassed" : "studioDiagnosticsTitle"), description: this.t("studioDiagnosticsDescription") })}
      <div class="studio-actions"><button class="btn primary" data-action="studio-check-health" ${this._diagnosticsBusy ? "disabled" : ""}>${icon("refresh", 14)} ${this._diagnosticsBusy ? this.t("studioDiagnosticsRunning") : this.t("studioDiagnosticsCheck")}</button><button class="btn" data-action="studio-export">${icon("download", 14)} ${this.t("studioDiagnosticsExport")}</button></div>
      <div class="studio-diagnostic-grid" role="status" aria-live="polite">${display || `<p class="studio-muted">${esc(this.t("studioDiagnosticsEmpty"))}</p>`}</div>
      <p class="studio-muted studio-diagnostic-footer">Status: ${p.can_manage ? this.t("studioDiagnosticsAdmin") : p.can_write ? this.t("studioDiagnosticsEdit") : this.t("studioDiagnosticsReadOnly")} · ${this.t("version")} ${esc(this._status?.version || "—")} · ${this.t("studioDiagnosticsBackup")}</p>
    </section>`;
  },
  async _studioDiagnostics() {
    if (this._diagnosticsBusy) return;
    this._diagnosticsBusy = true;
    this._diagnostics = [];
    this._render();
    const checks = [
      // The web app has no Bridge: its status call only proves the Mealie connection.
      [this.t(this._isWebApp ? "studioMealieConnection" : "studioBridge"), "status", {}],
      [this.t("recipes"), "recipes", { page: 1, per_page: 1, search: "" }],
      [this.t("shopping"), "shopping", {}],
      [
        this.t("mealplan"),
        "mealplan",
        { start: dateYmd(new Date()), end: dateYmd(addDays(new Date(), 6)) },
      ],
      [this.t("studioStorage"), "studio_state", {}],
    ];
    const results = [];
    for (const [name, type, args] of checks) {
      try {
        const result = await this._ws(type, args);
        const valid = result !== undefined && result !== null;
        results.push({
          name,
          ok: valid,
          detail: valid ? "" : this.t("studioDiagnosticsNoData"),
        });
      } catch (error) {
        results.push({
          name,
          ok: false,
          detail: String(error?.message || error || this.t("studioDiagnosticsError")).slice(0, 140),
        });
      }
    }
    this._diagnostics = results;
    this._diagnosticsBusy = false;
    this._render();
    this._flash(
      results.every((x) => x.ok)
        ? this.t("studioDiagnosticsPassed")
        : this.tp("studioDiagnosticsFailed", results.filter((x) => !x.ok).length),
    );
  },
  _studioExport() {
    try {
      const state = structuredClone(this._studio || {});
      const snapshot = {
        format: "mealie-atelier-studio-snapshot",
        schema: 1,
        exported_at: new Date().toISOString(),
        note: this.t("studioExportNote"),
        state,
      };
      const data = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
      const address = URL.createObjectURL(data);
      const link = document.createElement("a");
      link.href = address;
      link.download = `mealie-atelier-profile-${dateYmd(new Date())}.json`;
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(address), 1000);
      this._flash(this.t("studioExportDownloaded"));
    } catch (error) {
      this._flash(this.t("studioExportFailed", { error: String(error?.message || error) }));
    }
  },
  _studioOverview() {
    const h = new Date().getHours();
    const morning = h < 11,
      evening = h >= 17;
    const greeting = morning
      ? this.t("studioDailyMorning")
      : evening
        ? this.t("studioDailyEvening")
        : this.t("studioDailyAnytime");
    const soon = this._studio.pantry.filter(
      (p) => p.expires && (Date.parse(p.expires + "T12:00:00Z") - Date.now()) / 86400000 < 4,
    ).length;
    return `<section class="studio-daily ds-surface"><div><span class="eyebrow">${this.t("studioDailyEyebrow")} · ${morning ? this.t("studioDailyMorningLabel") : evening ? this.t("studioDailyEveningLabel") : this.t("studioDailyOverviewLabel")}</span><h2>${esc(greeting)}</h2><p>${soon ? this.t(soon === 1 ? "studioDailyExpiringOne" : "studioDailyExpiring", { count: soon }) : this.t("studioDailyDiscover")}</p></div><div class="studio-daily-actions"><button class="btn primary" data-action="nav" data-value="discover">${icon("spark", 15)} ${this.t("discover")}</button><button class="btn" data-action="nav" data-value="pantry">${icon("cart", 15)} ${this.t("studioDailyPantry")}</button></div></section>`;
  },
  // Only the count takes the UI face: the serif's old-style zero reads as the letter o.
  _bookCountHtml(count) {
    return esc(this.tp("cookbookSelected", count)).replace(
      /\d+/,
      (n) => `<span class="at-numeral">${n}</span>`,
    );
  },
  _studioDiscover() {
    const p = this._studio.profile || {};
    const d = (this._discoverDraft = atDiscoverDraft(this._studio, this._discoverDraft));
    const choices = [
      ["any", this.t("studioDiscoverAny")],
      ["vegetarian", this.t("studioDiscoverVegetarian")],
      ["vegan", this.t("studioDiscoverVegan")],
      ["meat", this.t("studioDiscoverMeat")],
      ["fish", this.t("studioDiscoverFish")],
    ];
    if (!this._studioCookbooks) this._studioLoadCookbooks();
    const cookbooks = this._studioCookbooks || [];
    const ingredients = [
      ["Pilze", this.t("ingredientMushrooms")],
      ["Oliven", this.t("ingredientOlives")],
      ["Koriander", this.t("ingredientCilantro")],
      ["Paprika", this.t("ingredientBellPepper")],
      ["Schärfe", this.t("ingredientHeat")],
    ];
    const selected = this._discoverResults
      ? this._discoverCandidates ||
        AtelierStudio.suggest(
          this._fullCatalog || [],
          { ...d, diets: [] },
          this._studio.pantry,
          this._studio.journal,
        )
      : [];
    const hero = selected.find((x) => x.slug === this._discoverSelected) || selected[0];
    const heroBooks = hero
      ? cookbooks
          .filter(
            (book) =>
              d.cookbooks.includes(book.slug) && AtelierStudio.matchesCookbook(hero.recipe, book),
          )
          .map((book) => book.name)
      : [];
    const alternatives = selected.filter((x) => x.slug !== hero?.slug).slice(0, 3);
    const upcoming = this._weekProposal || [];
    const planRecipes = new Map(asArray(this._fullCatalog).map((recipe) => [recipe.slug, recipe]));
    const step = Math.max(0, Math.min(3, Number(d.step) || 0));
    const stepName = [
      this.t("studioDiscoverStep0"),
      this.t("studioDiscoverStep1"),
      this.t("studioDiscoverStep2"),
      this.t("studioDiscoverStep3"),
    ][step];
    const isSelected = (key, value) =>
      key === "cookbooks" && value === "all"
        ? !d.cookbooks.length
        : Array.isArray(d[key])
          ? d[key].includes(value)
          : d[key] === value;
    const selectedClass = (key, value) => (isSelected(key, value) ? " is-selected" : "");
    const chip = (key, value, label) =>
      `<button class="studio-choice${selectedClass(key, value)}" type="button" data-action="studio-discover-choice" data-key="${key}" data-value="${value}" aria-pressed="${isSelected(key, value)}">${label}</button>`;
    const lead = this.t("studioDiscoverLead");
    const flow = `<div class="studio-discover-layout ${this._discoverResults ? "has-results" : ""}">
      ${
        !this._discoverResults
          ? `${AtelierUI.surfaceStart()}<div class="studio-discover-top"><span class="eyebrow">${this.t("studioDiscoverCompass")}</span><span class="studio-discover-stepcount">0${step + 1} <i>/</i> 04</span></div><div class="studio-discover-progress" role="progressbar" aria-label="${this.t("studioDiscoverStepProgress", { step: step + 1 })}" aria-valuemin="1" aria-valuemax="4" aria-valuenow="${step + 1}"><span style="--discover-progress:${((step + 1) / 4) * 100}%"></span></div>
      <div class="studio-discover-prompt"><h2>${stepName}</h2><p>${[this.t("studioDiscoverQuestion0"), this.t("studioDiscoverCookbooksHint"), this.t("studioDiscoverQuestion2"), this.t("studioDiscoverQuestion3")][step]}</p></div>
      ${step === 0 ? `<div class="studio-choice-grid" role="group" aria-label="${this.t("studioDiscoverDiet")}">${choices.map(([value, label]) => chip("mealStyle", value, label)).join("")}</div><p class="studio-muted studio-discover-note">${this.t("studioDiscoverDietHint")}</p>` : ""}
      ${step === 1 ? `<div class="studio-choice-grid studio-cookbook-choices" role="group" aria-label="${this.t("studioDiscoverCookbooksAria")}">${chip("cookbooks", "all", this.t("studioDiscoverAllRecipes"))}${cookbooks.map((book) => chip("cookbooks", book.slug, esc(book.name))).join("")}</div>${!cookbooks.length ? `<p class="studio-muted studio-discover-note">${this.t("studioDiscoverNoCookbooks")}</p>` : ""}` : ""}
      ${
        step === 2
          ? `<div class="studio-discover-household"><div class="studio-discover-counter"><div><span class="studio-discover-label">${this.t("studioDiscoverPeople")}</span><small>${this.t("studioDiscoverPeopleHint")}</small></div><div class="studio-counter"><button type="button" data-action="studio-discover-choice" data-key="people" data-value="-1" aria-label="${this.t("studioDiscoverOneLess")}">−</button><output aria-live="polite">${d.people}</output><button type="button" data-action="studio-discover-choice" data-key="people" data-value="1" aria-label="${this.t("studioDiscoverOneMore")}">+</button></div></div><div class="studio-discover-counter"><div><span class="studio-discover-label">${this.t("studioDiscoverKidFriendly")}</span><small>${this.t("studioDiscoverMild")}</small></div><div class="studio-choice-grid studio-choice-grid--compact">${chip("kidFriendly", false, this.t("studioDiscoverAnyPreference"))}${chip("kidFriendly", true, this.t("studioDiscoverWithKids"))}</div></div></div><div class="studio-choice-grid studio-time-choices" role="group" aria-label="${this.t("studioDiscoverTime")}">${AtelierStudio.DISCOVER_MINUTES.map(
              (value, index, all) =>
                chip(
                  "maxMinutes",
                  value,
                  index === all.length - 1 ? this.t("studioDiscoverRelaxed") : `${value} min`,
                ),
            ).join("")}</div>`
          : ""
      }
      ${step === 3 ? `<div class="studio-discover-preferences"><div class="studio-choice-grid studio-choice-grid--compact" role="group" aria-label="${this.t("studioDiscoverPantry")}">${chip("usePantry", true, this.t("studioDiscoverUsePantry"))}${chip("usePantry", false, this.t("studioDiscoverNoPreference"))}</div><div class="studio-discover-label-block"><span class="studio-discover-label">${this.t("studioDiscoverExclude")}</span><small>${this.t("studioDiscoverOptional")}</small></div><div class="studio-choice-grid studio-choice-grid--compact studio-exclude-choices">${ingredients.map(([value, label]) => chip("exclude", value, value === "Schärfe" ? "🌶️ " + label : label)).join("")}</div></div><p class="studio-muted studio-discover-note">${this.t("studioDiscoverIngredientHint")}</p>` : ""}
      <div class="studio-discover-actions">${step > 0 ? `<button class="btn" data-action="studio-discover-back">${this.t("studioDiscoverBack")}</button>` : ""}<button class="btn primary" data-action="studio-discover-next" ${this._catalogLoading ? "disabled" : ""}>${step < 3 ? this.t("studioDiscoverNext") : this.t("studioDiscoverFind")} ${icon(step < 3 ? "arrow" : "spark", 15)}</button></div></section>`
          : `${AtelierUI.surfaceStart()}<div class="studio-discover-result-head"><div><span class="eyebrow">${this.t("studioDiscoverResult")}</span><h2>${this.t("studioDiscoverResultTitle")}</h2></div><button class="btn tiny" data-action="studio-discover-edit">${icon("edit", 14)} ${this.t("studioDiscoverEdit")}</button></div>
      ${
        hero
          ? `<article class="studio-discover-hero${this._discoverHeroMotion ? ` is-${this._discoverHeroMotion}` : ""}"${this._discoverHeroHeight ? ` style="min-height:${Math.ceil(this._discoverHeroHeight)}px"` : ""}><div class="studio-discover-hero-photo">${this._photo(hero.recipe)}</div><div class="studio-discover-hero-copy"><span class="studio-discover-match">${icon("spark", 13)} ${heroBooks.length ? this.t("studioDiscoverFromCookbooks") : this.t("studioDiscoverFromRecipes")}</span><h3>${esc(hero.name)}</h3>${heroBooks.length ? `<p class="studio-discover-book-match">${heroBooks.map(esc).join(" · ")}</p>` : ""}<div class="studio-discover-meta"><span>${icon("clock", 14)} ${esc(hero.timeLabel || this.t("studioDiscoverTimeOpen"))}</span><span>${icon("utensils", 14)} ${hero.servings ? this.tp("studioDiscoverRecipeBase", hero.servings, { servings: hero.servings }) : this.tp("studioDiscoverForPeople", hero.people, { people: hero.people })}</span></div><p>${esc(
              hero.reasons
                // The meta row already states the recipe base and the time, so the reason
                // line skips the base and words the time budget without the minutes. The
                // "servings not set" reason is dropped too: the meta row then shows the
                // people count and the two lines would contradict each other.
                .filter(
                  (r) =>
                    r.key !== "studioReasonServingsBase" && r.key !== "studioReasonServingsOpen",
                )
                .map((r) =>
                  r.key === "studioReasonWithinBudget" || r.key === "studioReasonOverBudget"
                    ? { key: `${r.key}Hero` }
                    : r,
                )
                .slice(0, 3)
                .map((r) =>
                  r.plural ? this.tp(r.key, r.values.count, r.values) : this.t(r.key, r.values),
                )
                .join(" · ") || this.t("studioDiscoverGoodIdea"),
            )}</p><div class="studio-discover-hero-actions"><button class="btn primary" data-action="open-recipe" data-value="${esc(hero.slug)}">${this.t("studioDiscoverOpenRecipe")} ${icon("arrow", 15)}</button>${selected.length > 1 ? `<button class="btn" data-action="studio-discover-next-idea">${this.t("studioDiscoverAnother")} ${icon("refresh", 14)}</button>` : ""}</div></div></article>
      ${alternatives.length ? `<div class="studio-discover-alternatives"><div class="studio-discover-alt-heading"><span class="eyebrow">${this.t("studioDiscoverAlsoGood")}</span><small>${this.tp("studioDiscoverMoreIdeas", alternatives.length)}</small></div><div class="studio-discover-alt-grid">${alternatives.map((x) => `<button class="studio-discover-alt" data-action="studio-discover-pick" data-value="${esc(x.slug)}"><span class="studio-discover-alt-photo">${this._photo(x.recipe)}</span><span class="studio-discover-alt-copy"><strong>${esc(x.name)}</strong><small>${esc(x.timeLabel || this.t("studioDiscoverTimeOpen"))}${x.servings ? ` · ${x.servings} ${this.tp("uiServing", Number(x.servings))}` : ""}</small></span>${icon("chevron", 15)}</button>`).join("")}</div></div>` : ""}</article>`
          : `<div class="studio-discover-empty"><span>✦</span><h3>${this.t("studioDiscoverEmptyTitle")}</h3><p>${this.t("studioDiscoverEmpty")}</p><button class="btn" data-action="studio-discover-edit">${this.t("studioDiscoverAdjust")}</button><button class="btn" data-action="studio-analyze" ${this._catalogLoading ? "disabled" : ""}>${icon("refresh", 14)} ${this.t("studioDiscoverReload")}</button></div>`
      }</section>`
      }
      </div>`;
    const planner = this._discoverResults
      ? `${AtelierUI.surfaceStart()}<div class="studio-head ds-surface-header"><span class="eyebrow">${this.t("studioPlanKicker")}</span><h2>${this.t("studioPlanTitle")}</h2><p>${this.t("studioPlanDescription")}</p></div>
      <div class="studio-actions"><button class="btn primary" data-action="studio-plan-preview" ${this._catalogLoading ? "disabled" : ""}>${icon("spark", 15)} ${this.t("studioPlanPreview")}</button>${upcoming.length && this._permissions.can_write ? `<button class="btn" data-action="studio-plan-commit">${icon("check", 15)} ${this.t("studioPlanCommit")}</button>` : ""}</div>
      ${upcoming.length ? `<div class="studio-plan-list">${upcoming.map((x) => `<div class="studio-plan-row"><span class="studio-plan-date"><strong>${esc(atDate(x.date, this._locale))}</strong> <small>${x.meal_type === "lunch" ? this.t("studioLunch") : this.t("studioDinner")}</small></span><div class="studio-plan-photo">${this._photo(planRecipes.get(x.slug) || x)}</div><div class="studio-plan-copy"><b>${esc(x.leftovers ? this.t("studioLeftoversName", { name: x.name }) : x.name)}</b><p>${esc(x.reasons.map((r) => (r.plural ? this.tp(r.key, r.values.count, r.values) : this.t(r.key, r.values))).join(" · "))}</p></div></div>`).join("")}</div><p class="studio-muted">${this.t("studioPlanOnlyMissing")}</p>` : `<p class="studio-muted${this._weekProposalNote ? " studio-plan-note" : ""}" role="status">${this.t(this._weekProposalNote || "studioPlanCreatePreview")}</p>`}</section>`
      : "";
    return this._studioShell(this.t("studioDiscoverTitle"), lead, `${flow}${planner}`);
  },
  _studioPantry() {
    const p = this._studio.pantry || [],
      needs = this._grocery || [],
      stored = p.find((x) => x.id === this._pantryEdit),
      // Values typed during an edit survive a re-render (a poll, a language change).
      editing =
        stored && this._pantryDraft?.id === stored.id
          ? { ...stored, ...this._pantryDraft }
          : stored,
      field = (value) => (value == null ? "" : ` value="${esc(value)}"`);
    return this._studioShell(
      this.t("studioPantryTitle"),
      this.t("studioPantryLead"),
      `
      <div class="studio-grid studio-grid-main ds-grid ds-grid--split">${AtelierUI.surfaceStart()}<div class="studio-head ds-surface-header"><span class="eyebrow">${this.t("studioPantryKicker")}</span><h2>${this.t("studioPantryQuestion")}</h2></div>
      ${
        !this._permissions.can_write
          ? ""
          : `<form class="studio-form" data-form="studio-pantry"><div class="studio-formline"><label>${this.t("studioIngredient")}<input name="name" required maxlength="120" placeholder="${this.t("ingredientTomatoes")}"${field(editing?.name)}></label><label>${this.t("studioAmount")}<input type="number" name="amount" min="0.01" max="100000" step="any" required${field(editing?.amount)}></label></div>
      <div class="studio-formline"><label>${this.t("studioUnit")}<select name="unit">${[
        ["g", "studioGrams"],
        ["ml", "studioMilliliters"],
        ["stück", "studioPieces"],
      ]
        .map(
          ([unit, key]) =>
            `<option value="${unit}"${editing?.unit === unit ? " selected" : ""}>${this.t(key)}</option>`,
        )
        .join(
          "",
        )}</select></label><label>${this.t("studioBestBefore")}<input type="date" name="expires"${field(editing?.expires)}></label></div>
      <label class="studio-inline"><input type="checkbox" name="staple"${editing?.staple ? " checked" : ""}><span>${this.t("studioStaple")}</span></label>
      <div class="studio-actions"><button class="btn primary" type="submit">${editing ? icon("check", 15) + " " + this.t("save") : icon("plus", 15) + " " + this.t("studioAdd")}</button>${editing ? `<button class="btn" type="button" data-action="studio-pantry-edit-cancel">${this.t("studioCancel")}</button>` : ""}</div></form>`
      }
      <div class="studio-pantry-list">${p.map((x) => `<div class="studio-pantry-row"><div><strong>${esc(x.name)}</strong><small>${esc(atQty(x.amount, this._locale))} ${esc(this._studioUnit(x.unit, x.amount))} ${x.staple ? "· " + this.t("studioStapleLabel") : ""} ${x.expires ? "· " + this.t("studioUntil", { date: atDate(x.expires, this._locale) }) : ""}${atExpiry(x.expires) ? ` · <b class="studio-expiry studio-expiry--${atExpiry(x.expires)}">${this.t(atExpiry(x.expires) === "expired" ? "studioExpired" : "studioExpiresSoon")}</b>` : ""}</small></div>${this._permissions.can_write ? `<div><button class="btn tiny" data-action="studio-pantry-edit" data-id="${esc(x.id)}">${this.t("edit")}</button><button class="icon-btn" data-action="studio-pantry-delete" data-id="${esc(x.id)}" aria-label="${this.t("studioRemove")}">${icon("close", 14)}</button></div>` : ""}</div>`).join("") || `<p class="studio-muted">${this.t("studioPantryEmpty")}</p>`}</div></section>
      ${AtelierUI.surfaceStart()}<div class="studio-head ds-surface-header"><span class="eyebrow">${this.t("studioGroceryKicker")}</span><h2>${this.t("studioGroceryTitle")}</h2><p>${this.t("studioGroceryDescription")}</p></div>
      <div class="studio-actions"><button class="btn primary" data-action="studio-grocery-build">${icon("refresh", 14)} ${this.t("studioGroceryCalculate")}</button>${needs.length && this._permissions.can_write ? `<button class="btn" data-action="studio-grocery-send">${icon("cart", 14)} ${this.t("studioGrocerySend")}</button>` : ""}</div>
      ${
        needs.length
          ? atGroup(needs)
              .map(
                (g) =>
                  `<div class="studio-group"><h3>${esc(this.t(atAisleKeys[g.category] || "studioAisleProduce"))}</h3>${g.rows.map((x) => `<div class="studio-grocery-line"><span>${esc(x.name)}</span><strong>${x.needed == null ? this.t("studioQuantityCheck") : esc(atQty(x.needed, this._locale)) + " " + esc(this._studioUnit(x.unit, x.needed))}${x.uncertain ? " ⚠" : ""}</strong></div>`).join("")}</div>`,
              )
              .join("")
          : `<p class="studio-muted">${this.t("studioGroceryPreview")}</p>`
      }
      <p class="studio-muted">${this.t("studioUnclearUnits")}</p></section></div>`,
    );
  },
  _studioFamily() {
    const family = this._studio.family || { members: [], session: null },
      session = family.session;
    const people = family.members || [];
    const kid = Boolean(this._kidView);
    const stepTotal = this._sessionStepTotal(session);
    const sharedStep = stepTotal ? Math.min(session.step, stepTotal - 1) : session?.step;
    if (session?.slug && !stepTotal)
      this._studioLoadStepTotal(session).then(() => {
        if (this._sessionStepTotal(session)) this._render();
      });
    return this._studioShell(
      this.t("familyTitle"),
      this.t("familyLead"),
      `
     <div class="studio-actions"><button class="btn ${kid ? "primary" : ""}" data-action="studio-kid-toggle">${kid ? this.t("familyAdultMode") : this.t("familyHelperMode")}</button><button class="btn" data-action="studio-sync">${icon("refresh", 14)} ${this.t("familySync")}</button></div>
     <div class="studio-grid studio-grid-main ds-grid ds-grid--split">${AtelierUI.surfaceStart()}<div class="studio-head ds-surface-header"><span class="eyebrow">${this.t("familyTeam")}</span><h2>${this.t("familyWhoHelps")}</h2></div>
     ${!kid && this._permissions.can_manage ? `<form data-form="studio-member" class="studio-form"><label>${this.t("familyName")}<input name="name" required maxlength="60" placeholder="${this.t("familyName")}"></label><label class="studio-inline"><input type="checkbox" name="child"><span>${this.t("familyChild")}</span></label><button class="btn" type="submit">${icon("plus", 14)} ${this.t("familyAddMember")}</button></form>` : ""}
     <div class="studio-member-list">${people.map((x) => `<div class="studio-member"><span>${icon("utensils", 17)} ${esc(x.name)} ${x.child ? `<small>${this.t("familyHelper")}</small>` : ""}</span>${!kid && this._permissions.can_manage ? `<button class="icon-btn" data-action="studio-member-remove" data-id="${esc(x.id)}" aria-label="${this.t("familyRemoveMember")}">${icon("close", 14)}</button>` : ""}</div>`).join("") || `<p class="studio-muted">${this.t("familyNoMembers")}</p>`}</div></section>
     ${AtelierUI.surfaceStart()}<div class="studio-head ds-surface-header"><span class="eyebrow">${this.t("familySession")}</span><h2>${esc(session?.name || this.t("familyNoSession"))}</h2></div>
     ${
       session
         ? `<p class="studio-step-badge">${this.t("familyStep", { step: sharedStep + 1, total: stepTotal || "?", date: esc(atDate(session.started, this._locale)) })}</p><div class="studio-actions">${!kid && this._permissions.can_write ? `<button class="btn" data-action="studio-session-prev" ${session.step <= 0 ? "disabled" : ""}>${this.t("familyBack")}</button><button class="btn primary" data-action="studio-session-next" ${stepTotal && sharedStep >= stepTotal - 1 ? "disabled" : ""}>${this.t("familyNext")}</button><button class="btn" data-action="studio-session-end">${this.t("familyEnd")}</button>` : ""}<button class="btn" data-action="studio-session-open">${this.t("familyOpenCook")}</button></div>
     <h3>${this.t("familyTimers")}</h3><div>${session.timers.map((x) => `<div class="studio-timer-row${x.deadline <= Date.now() ? " is-done" : ""}"><span>${esc(x.name)}</span><b data-shared-timer="${esc(x.id)}">${sharedTimerText(x)}</b><small class="cook-timer-status" data-shared-timer-status>${x.deadline <= Date.now() ? this.t("uiREADY") : this.t("uiRUNNING")}</small>${!kid && this._permissions.can_write ? `<button class="icon-btn" data-action="studio-timer-remove" data-id="${esc(x.id)}" aria-label="${this.t("studioRemove")}">${icon("close", 14)}</button>` : ""}</div>`).join("") || `<p class="studio-muted">${this.t("familyNoTimers")}</p>`}</div>
     ${!kid && this._permissions.can_write ? `<form class="studio-form studio-formline" data-form="studio-timer"><label>${this.t("familyTimerName")}<input name="name" value="${this.t("studioOven")}" maxlength="70" required></label><label>${this.t("familyMinutes")}<input type="number" name="minutes" value="10" min="1" max="240" required></label><button class="btn" type="submit">${this.t("familySetTimer")}</button></form>` : ""}
     <h3>${this.t("familyTasks")}</h3>${session.tasks.map((t) => `<div class="studio-task"><button type="button" class="studio-check ${t.done ? "done" : ""}" role="checkbox" aria-checked="${t.done ? "true" : "false"}" aria-label="${esc(this.t(t.done ? "familyMarkOpen" : "familyMarkDone", { task: t.text }))}" data-action="studio-task-done" data-id="${esc(t.id)}" ${this._permissions.can_write ? "" : 'disabled aria-disabled="true"'}>${icon("check", 16)}</button><span>${esc(t.text)}</span><small>${esc(people.find((x) => x.id === t.memberId)?.name || "")}</small>${!kid && this._permissions.can_write ? `<button class="icon-btn" data-action="studio-task-remove" data-id="${esc(t.id)}" aria-label="${esc(this.t("studioRemove"))}">${icon("close", 14)}</button>` : ""}</div>`).join("") || `<p class="studio-muted">${this.t("familyNoTasks")}</p>`}
     ${!kid && this._permissions.can_manage && people.length ? `<form class="studio-form" data-form="studio-task"><label>${this.t("familyTask")}<input name="text" maxlength="300" required placeholder="${this.t("familyTaskPlaceholder")}"></label><label>${this.t("familyAssign")}<select name="memberId">${people.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("")}</select></label><label class="studio-inline"><input type="checkbox" name="adultApproved"><span>${this.t("familyApproval")}</span></label><button class="btn" type="submit">${this.t("familyAssignTask")}</button></form>` : ""}
     <p class="studio-muted">${this.t("familySafety")}</p>`
         : `<p class="studio-muted">${this.t("familyStartHint")}</p><div class="studio-actions studio-actions--after-text"><button class="btn primary" data-action="nav" data-value="recipes">${this.t("familyBrowse")}</button></div>`
     }</section></div>`,
    );
  },
  /** Every supported Mealie cookbook as a toggle; unsupported rules are dropped by supportedCookbooks. */
  _studioBookShelf() {
    if (!this._studioCookbooks) this._studioLoadCookbooks();
    const books = this._studioCookbooks || [],
      picked = this._bookPicked || new Set(),
      catalog = this._fullCatalog || [];
    if (!books.length) return "";
    return `<div class="studio-book-shelf"><h3 class="studio-book-shelf-title">${this.t("cookbookShelf")}</h3><div class="studio-book-shelf-list" role="group" aria-label="${esc(this.t("cookbookShelf"))}">${books
      .map((book) => {
        const count = catalog.length
          ? catalog.filter((r) => AtelierStudio.matchesCookbook(r, book)).length
          : null;
        return `<button class="studio-book-pick" type="button" data-action="studio-book-pick" data-value="${esc(book.slug)}" aria-pressed="${picked.has(book.slug)}"><span class="studio-book-pick-name">${esc(book.name)}</span>${count == null ? "" : `<span class="studio-book-pick-count">${esc(this.tp("cookbookRecipeCount", count))}</span>`}</button>`;
      })
      .join("")}</div></div>`;
  },
  _studioCookbook() {
    const candidates = this._fullCatalog || asArray(this._data.recipes?.items),
      selected = this._bookSelected || new Set();
    return this._studioShell(
      this.t("cookbookTitle"),
      this.t("cookbookLead"),
      `
      <div class="studio-grid studio-grid-main ds-grid ds-grid--split">${AtelierUI.surfaceStart()}<div class="studio-head ds-surface-header"><span class="eyebrow">${this.t("cookbookSelectKicker")}</span><h2>${this.t("cookbookCollection")}</h2></div>
      <div class="text-actions studio-book-actions"><button class="text-action" type="button" data-action="studio-book-all">${this.t("cookbookSelectAll")}</button><button class="text-action" type="button" data-action="studio-book-clear" ${selected.size || this._bookPicked?.size ? "" : "disabled"}>${this.t("cookbookClear")}</button>${this._fullCatalog?.length ? "" : `<button class="text-action" type="button" data-action="studio-analyze">${icon("refresh", 14)} ${this.t("cookbookLoad")}</button>`}</div>
      ${this._studioBookShelf()}
      <div class="studio-book-list">${
        candidates
          .map(
            (r) =>
              `<label class="studio-book-row"><input type="checkbox" data-book="${esc(r.slug)}" ${selected.has(r.slug) ? "checked" : ""}>${this._photo(r, "studio-book-photo") || '<span class="studio-book-photo studio-book-photo--empty" aria-hidden="true"></span>'}<span>${esc(r.name)}</span></label>`,
          )
          .join("") ||
        AtelierUI.empty({ title: this.t("cookbookEmpty"), description: this.t("cookbookLoadHint") })
      }</div></section>
      ${AtelierUI.surfaceStart()}<div class="studio-head ds-surface-header"><span class="eyebrow">${this.t("cookbookBookKicker")}</span><h2 data-book-selected-count>${this._bookCountHtml(selected.size)}</h2></div>
      <form class="studio-form" data-form="studio-book"><label>${this.t("cookbookTitleLabel")}<input name="title" maxlength="100" value="${this.t("cookbookTitleDefault")}" required></label><label>${this.t("cookbookSubtitleLabel")}<input name="subtitle" maxlength="160" value="${this.t("cookbookSubtitleDefault")}"></label>
      <label class="studio-inline"><input type="checkbox" name="photos"> ${this.t("cookbookPhotos")}</label>
      <button class="btn primary" type="submit" ${!selected.size ? "disabled" : ""}>${icon("print", 15)} ${this.t("cookbookPrint")}</button></form>
      <p class="studio-muted">${this.t("cookbookPrintHint")}</p></section></div>`,
    );
  },
  async _studioGenerateShopping() {
    if (!this._fullCatalog?.length) await this._studioCatalog();
    const bySlug = new Map((this._fullCatalog || []).map((x) => [x.slug, x]));
    const dates = asArray(this._data.mealplan);
    const recipes = [];
    const sorted = [...dates].sort((a, b) => a.date.localeCompare(b.date));
    for (const e of sorted) {
      const r = bySlug.get(e.recipe?.slug) || e.recipe;
      if (!r?.recipeIngredient?.length) continue;
      // A matching next-day lunch with >=2 household portions may be leftovers.
      // Do not double-purchase ingredients for that likely leftover serving.
      const prev = new Date(e.date + "T12:00:00");
      prev.setDate(prev.getDate() - 1);
      const prevDate = dateYmd(prev);
      const likelyLeftover =
        e.entryType === "lunch" &&
        Number(r.recipeServings) >= Number(this._studio.profile.people || 2) * 2 &&
        sorted.some(
          (x) => x.date === prevDate && x.entryType === "dinner" && x.recipe?.slug === r.slug,
        );
      if (!likelyLeftover) recipes.push(r);
    }
    this._grocery = AtelierStudio.shoppingNeeds(recipes, this._studio.pantry, {
      ...this._studio.profile,
      locale: this._language,
    });
    this._view = "pantry";
    this._render();
    if (!recipes.length) this._flash(this.t("studioNoPlannedIngredients"));
  },
  async _studioCommitWeek() {
    if (!this._weekProposal?.length || !this._permissions.can_write) return;
    if (
      !(await this._atelierDialog({
        title: this.t("studioWeekConfirmTitle"),
        body: this.tp("studioWeekConfirmBody", this._weekProposal.length),
        confirmLabel: this.t("studioWeekConfirmAction"),
      }))
    )
      return;
    const proposed = this._weekProposal.slice();
    let success = 0,
      refused = null,
      failed = [];
    for (const entry of proposed) {
      try {
        await this._ws("mutate", {
          action: "mealplan_add",
          payload: { date: entry.date, meal_type: entry.meal_type, recipe_id: entry.recipe_id },
        });
        success++;
      } catch (error) {
        failed.push(`${entry.date}: ${this._errorText(error)}`);
        refused ||= error;
      }
    }
    await this._recoverPermissions(refused);
    this._weekProposal = failed.length
      ? proposed.filter((x) => failed.some((f) => f.startsWith(x.date + ":")))
      : [];
    await this._loadMealplan();
    this._flash(
      `${this.tp("studioWeekSuccess", success)}${failed.length ? " " + this.t("studioWeekFailure", { errors: failed.join("; ") }) : ""}`,
    );
  },
  async _studioSendGroceries() {
    const items = this._grocery || [];
    if (!items.length) return;
    const list = this._activeList || String(this._data.shopping?.lists?.[0]?.id || "");
    if (!list) {
      this._flash(this.t("studioCreateShoppingListFirst"));
      return;
    }
    if (
      !(await this._atelierDialog({
        title: this.t("studioShoppingTransferTitle"),
        body: this.tp("studioShoppingTransferBody", items.length),
        confirmLabel: this.t("studioShoppingTransferConfirm"),
      }))
    )
      return;
    let count = 0,
      refused = null;
    const errors = [];
    for (const item of items) {
      const [amount, unit] = this._studioNoteAmount(item);
      const note =
        `${[amount, unit, item.name].filter(Boolean).join(" ")}${item.uncertain ? " (" + this.t("studioShoppingUncertain") + ")" : ""}`
          .trim()
          .slice(0, 250);
      try {
        await this._ws("mutate", { action: "shopping_add", payload: { list_id: list, note } });
        count++;
      } catch (err) {
        errors.push(item.name);
        refused ||= err;
      }
    }
    await this._recoverPermissions(refused);
    await this._loadShopping();
    this._flash(
      `${this.tp("studioShoppingSuccess", count)}${errors.length ? " " + this.t("studioShoppingFailure", { items: errors.join(", ") }) : ""}`,
    );
  },
  async _studioPrintBook({ title, subtitle, photos }) {
    const popup = window.open("", "_blank");
    if (!popup) {
      this._flash(this.t("studioPopupBlocked"));
      return;
    }
    popup.document.write(
      `<!doctype html><title>${esc(this.t("printDocumentTitle"))}</title><p>${esc(this.t("printPreparing"))}</p>`,
    );
    const chosen = [...(this._bookSelected || [])];
    const from = this._fullCatalog || [];
    const results = [],
      skipped = [];
    for (const slug of chosen.slice(0, 120)) {
      let recipe = from.find((x) => x.slug === slug);
      if (!recipe?.recipeInstructions) {
        try {
          recipe = await this._ws("recipe", { slug });
        } catch {
          // Keep processing the remaining recipes and report the skipped ones afterwards.
          skipped.push(recipe?.name || slug);
          recipe = null;
        }
      }
      if (recipe) results.push(recipe);
    }
    if (skipped.length)
      this._flash(
        this.tp("studioRecipeFetchFailed", skipped.length, { names: skipped.join(", ") }),
        "error",
      );
    const toc = results
      .map((r, i) => `<li><span>${esc(r.name)}</span><b>${i + 1}</b></li>`)
      .join("");
    const chapters = results
      .map(
        (r, i) =>
          `<article class="chapter"><span class="eyebrow">${esc(this.t("printRecipe", { number: String(i + 1).padStart(2, "0"), total: results.length }))}</span><h2>${esc(r.name)}</h2>${photos && imageOk(r.imageUrl) ? `<img class="chapter-image" src="${esc(imageOk(r.imageUrl))}" alt="">` : ""}<div class="meta">${r.recipe?.totalTime ? esc(AtelierStudio.formatTime(r.recipe.totalTime, this._language)) + " · " : ""}${esc(AtelierStudio.recipeServings(r) ? this.tp("printServings", AtelierStudio.recipeServings(r)) : r.recipeYieldQuantity && r.recipeYield ? `${r.recipeYieldQuantity} ${r.recipeYield}` : "—")}</div><div class="cols"><section><h3>${this.t("printIngredients")}</h3>${asArray(
            r.recipeIngredient,
          )
            .map(
              (x) => `<div class="ingredient">□ &nbsp; ${esc(AtelierStudio.ingredient(x))}</div>`,
            )
            .join("")}</section><section><h3>${this.t("printPreparation")}</h3>${asArray(
            r.recipeInstructions,
          )
            .map(
              (x, j) =>
                `<p class="method"><b>${String(j + 1).padStart(2, "0")}</b>${esc(plainMarkdown(instructionText(x)))}</p>`,
            )
            .join("")}</section></div></article>`,
      )
      .join("");
    const html = `<!doctype html><html lang="${esc(this._locale || "en")}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>
      *{box-sizing:border-box}body{margin:0;background:#e9ece9;color:#26382f;font:12px/1.7 Arial,sans-serif}${PRINT_TOOLBAR_CSS}.page,.chapter{width:210mm;min-height:297mm;background:#fff;margin:20px auto;padding:19mm 18mm;box-shadow:0 7px 30px #0002}.cover{display:flex;flex-direction:column;justify-content:space-between;background:#203c2c;color:#fff}.cover .kicker{letter-spacing:4px;color:#b0d0b6;font-size:12px}.cover h1{font:normal 68px/1.05 Georgia,serif;max-width:130mm}.cover .subtitle{font-size:17px;color:#d3e2d3}.toc h2,.chapter h2{font:normal 38px/1.15 Georgia,serif;margin:15px 0 28px}.toc li{display:flex;justify-content:space-between;padding:12px 0;border-bottom:1px solid #d8e2d9;gap:10px}.toc ul{padding:0;list-style:none}.eyebrow,h3{letter-spacing:2px;font-size:10px;font-weight:800;color:#618772}.chapter-image{width:100%;max-height:80mm;object-fit:cover;display:block;margin:10mm 0}.meta{color:#758578;margin-bottom:26px}.cols{display:grid;grid-template-columns:37% 1fr;gap:28px}.ingredient{padding:7px 0;border-bottom:1px solid #e2e9e3;break-inside:avoid}.method{display:grid;grid-template-columns:23px 1fr;gap:10px;break-inside:avoid;margin:0 0 18px}.method b{font:normal 22px Georgia,serif;color:#7da48a}@page{size:A4 portrait;margin:0}@media screen and (max-width:840px){.page,.chapter{width:auto;min-height:0;margin:12px;padding:24px 18px}.cover{min-height:70vh}.cover h1{font-size:40px;max-width:none;overflow-wrap:anywhere}.toc h2,.chapter h2{font-size:28px;margin:12px 0 20px}.cols{grid-template-columns:1fr;gap:18px}}@media print{body{background:#fff}.print-toolbar{display:none}.page,.chapter{box-shadow:none;margin:0;break-after:page;page-break-after:always;width:auto;min-height:297mm}.chapter:last-child{break-after:auto}.cover{background:#fff!important;color:#203c2c!important;border:1mm solid #203c2c}.cover .kicker{color:#486d55!important}.cover .subtitle,.cover small{color:#304339!important}}
      </style></head><body>${printToolbar(this.t("printSavePdf"), this.t("close"))}<section class="page cover"><div class="kicker">MEALIE ATELIER · ${this.t("printCollection")}</div><div><h1>${esc(title)}</h1><p class="subtitle">${esc(subtitle)}</p></div><small>${this.t("printMadeWithLove")}</small></section><section class="page toc"><div class="eyebrow">${this.t("printContents")}</div><h2>${this.t("printRecipes")}</h2><ul>${toc}</ul></section>${chapters}</body></html>`;
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    wirePrintToolbar(popup);
  },
});
MealieAtelierCard.prototype._refresh = async function () {
  await _atOriginalRefresh.call(this);
  await this._studioRefresh();
  try {
    const payload = await this._ws("alarms");
    // The Bridge arms an alarm under each shared timer's id for notifications. The shared card already
    // shows that timer, so the alarm must not come back as a second local card.
    const sharedIds = new Set(
      (this._studio?.family?.session?.timers || []).map((timer) => String(timer.id)),
    );
    const remote = (payload?.alarms || []).filter(
      (x) => ["scheduled", "retry", "sending"].includes(x.status) && !sharedIds.has(String(x.id)),
    );
    const local = this._timers.filter((x) => !x.serverArmed);
    const previous = new Map(this._timers.map((timer) => [String(timer.id), timer]));
    this._timers = [
      ...local,
      ...remote.map((x) => ({
        ...previous.get(String(x.id)),
        id: x.id,
        label: x.label,
        deadline: x.deadline,
        done: previous.get(String(x.id))?.done ?? false,
        serverArmed: true,
      })),
    ];
    this._persistTimers();
  } catch {} // Older companion/HA versions keep local timers; never pretend they are server-armed.
};
MealieAtelierCard.prototype._body = function () {
  if (this._providerActive === "home_assistant" && this._view !== "recipes")
    return `<section class="ds-surface"><span class="eyebrow">${this.t("providerEyebrow")}</span><h2>${this.t("providerTitle")}</h2><p>${this.t("providerDescription")}</p><button class="btn primary" type="button" data-action="nav" data-value="recipes">${this.t("providerBrowse")}</button></section>`;
  if (!this._studio) this._studio = atInitially();
  if (this._view === "discover") return this._studioDiscover();
  if (this._view === "pantry") return this._studioPantry();
  if (this._view === "family") return this._studioFamily();
  if (this._view === "cookbook") return this._studioCookbook();
  const base = _atOriginalBody.call(this);
  return this._view === "dashboard"
    ? this._studioOverview() + base
    : this._view === "manage"
      ? base + this._studioDiagnosticsPanel()
      : base;
};
MealieAtelierCard.prototype._openRecipe = async function (slug) {
  this._aiAudit = null;
  this._aiSwap = null;
  if (slug !== this._detail?.slug) this._servingsCancelWrite();
  await _atOriginalOpenRecipe.call(this, slug);
  if (this._detail?.slug) {
    this._catalogDetail = this._detail;
  }
};
// AI availability as the Bridge or the web server reports it. An older Bridge says nothing, so the
// optional AI helpers stay available there and the server answers with its own "not configured" error.
MealieAtelierCard.prototype._aiInfo = function () {
  const entry = this._statusEntry || {};
  const flag = [entry.ai_enabled, entry.features?.ai, this._status?.ai_enabled].find(
    (v) => typeof v === "boolean",
  );
  const named = [entry.ai_provider, this._status?.ai_provider].find((v) => typeof v === "string");
  const provider = { openai: "OpenAI", anthropic: "Anthropic" }[named];
  const enabled = named === "none" ? false : (flag ?? true);
  return { enabled, provider: enabled ? provider || "" : "" };
};
// Bridges before 0.11 reject unknown websocket keys, so the card language is sent only when the
// status entry shows a Bridge that reports AI state (and therefore accepts `language`).
MealieAtelierCard.prototype._aiLanguageField = function () {
  const entry = this._statusEntry || {};
  const reports =
    typeof entry.ai_enabled === "boolean" ||
    typeof entry.ai_provider === "string" ||
    typeof entry.features?.ai === "boolean" ||
    typeof this._status?.ai_enabled === "boolean" ||
    typeof this._status?.ai_provider === "string";
  return reports && this._language ? { language: this._language } : {};
};
// A coded server error uses its translated text; an uncoded "not configured" message uses the AI key hint.
MealieAtelierCard.prototype._aiErrorText = function (error) {
  const translated = this._errorText(error);
  if (translated !== error?.message) return translated;
  return /not configured/i.test(error?.message || "")
    ? this.t("studioAiNotConfigured")
    : error?.message || "";
};
/** MM:SS text of a shared timer; an expired one stays at 00:00. */
function sharedTimerText(timer) {
  const sec = Math.max(0, Math.ceil((timer.deadline - Date.now()) / 1000));
  return `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
}
/** A shared timer in cooking mode: same card as a local timer, with status and a remove button for writers. */
MealieAtelierCard.prototype._sharedTimerCard = function (timer) {
  const done = timer.deadline <= Date.now();
  const canRemove = !this._kidView && this._permissions.can_write;
  return `<article class="cook-timer-card is-progress-unknown ${done ? "is-done" : ""}" data-shared-timer-card="${esc(timer.id)}"><span class="cook-timer-dial" data-timer-ring style="--timer-progress:0%"><span><time role="timer" data-shared-timer="${esc(timer.id)}">${sharedTimerText(timer)}</time></span></span><span class="cook-timer-copy"><span class="cook-timer-status" data-shared-timer-status>${done ? this.t("uiREADY") : this.t("uiRUNNING")}</span><strong title="${esc(timer.name)}">${esc(timer.name)}</strong><small>${this.t("studioSharedTimer")}</small></span>${canRemove ? `<button class="icon-btn" data-action="studio-timer-remove" data-id="${esc(timer.id)}" aria-label="${esc(this.t("studioRemove"))}">${icon("close", 16)}</button>` : ""}</article>`;
};
/**
 * Label of a toggle button in the cooking tools. Idle and active text share one grid cell, the one that does not apply
 * is invisible and hidden from assistive technology, so the button always has the width of the longer label (nothing
 * reflows when the state flips) and its accessible name is exactly the visible label.
 */
function toolLabel(active, idle, busy) {
  const part = (text, on) =>
    `<span class="studio-tool-text"${on ? "" : ' aria-hidden="true" data-reserve'}>${esc(text)}</span>`;
  return `<span class="studio-tool-label">${part(idle, !active)}${part(busy, active)}</span>`;
}
MealieAtelierCard.prototype._modalHtml = function () {
  let html = _atOriginalModal.call(this);
  if (this._modal === "cook" && this._detail) {
    const session = this._studio?.family?.session;
    const connected = session?.slug === this._detail.slug;
    const voice = `<div class="studio-cook-tools"><button class="btn${this._readSpeaking ? " is-active" : ""}" data-action="studio-read-step" aria-pressed="${this._readSpeaking ? "true" : "false"}">${icon("book", 14)} ${toolLabel(this._readSpeaking, this.t("studioReadStepLabel"), this.t("studioReadSpeaking"))}</button><button class="btn${this._voiceListening ? " is-active" : ""}" data-action="studio-voice-command" aria-pressed="${this._voiceListening ? "true" : "false"}">${icon("spark", 14)} ${toolLabel(this._voiceListening, this.t("studioVoiceCommandLabel"), this.t("studioVoiceListening"))}</button><button class="btn" data-action="studio-replacement">${icon("refresh", 14)} ${this.t("studioReplacementLabel")}</button>${this._hass?.callService && /^scene\.[a-z0-9_]+$/i.test(this._config.cooking_scene || "") ? `<button class="btn" data-action="studio-ha-scene">${icon("sun", 14)} ${this.t("studioCookingLight")}</button>` : ""}${this._hass?.callService && /^media_player\.[a-z0-9_]+$/i.test(this._config.cooking_media_player || "") ? `<button class="btn" data-action="studio-ha-quiet">${icon("volume", 14)} ${this.t("studioLowerMusic")}</button>` : ""}${this._hass?.callService && /^tts\.[a-z0-9_]+$/i.test(this._config.cooking_tts_engine || "") && /^media_player\.[a-z0-9_]+$/i.test(this._config.cooking_media_player || "") ? `<button class="btn" data-action="studio-ha-tts">${icon("volume", 14)} ${this.t("studioSpeakerLabel")}</button>` : ""}${connected ? `<span class="studio-shared-note">● ${this.t("studioSharedFamily")}</span>` : ""}</div>${this._aiSwap ? `<div class="studio-swap">${esc(this._aiSwap)}</div>` : ""}`;
    html = html.replace(/<section class="cook-utility"[^>]*>/, (open) => open + voice);
    if (connected && session.timers.length) {
      html = html.replace(/<div class="cook-timers-empty">.*?<\/div>/s, "");
      html = html.replace(
        /<div class="cook-timers"[^>]*>/,
        (open) => `${open}${session.timers.map((x) => this._sharedTimerCard(x, session)).join("")}`,
      );
      // The badge counts the shared timers that still run next to the local ones.
      html = html.replace(
        /(<span class="cook-timer-count">)(\d+)/,
        (_m, open) => `${open}${activeTimerCount(this._timers, session)}`,
      );
    }
  }
  if (this._modal === "journal" && this._detail)
    html = html.replace(this.t("studioJournalLocal"), this.t("studioJournalShared"));
  if (this._modal === "recipe" && this._detail) {
    const audit = AtelierStudio.audit(this._detail);
    html = html.replace(
      '<div class="detail-cols">',
      `<div class="studio-audit"><strong>${this.t("studioRecipeAuditTitle", { score: audit.score })}</strong><span>${
        audit.problems.length
          ? audit.problems
              .map((x) => esc(atMessage(this.t.bind(this), x)))
              .slice(0, 3)
              .join(" · ")
          : this.t("studioRecipeAuditNone")
      }</span><button class="btn tiny" data-action="studio-recipe-audit">${this.t("studioRecipeAuditAll")}</button>${!this._aiInfo().enabled ? "" : this._providerActive === "home_assistant" ? "" : `<button class="btn tiny" data-action="studio-ai-audit">${icon("spark", 13)} ${this.t("studioAICheck")}</button>`}</div>${this._aiAudit ? `<div class="studio-audit-details"><strong>${this.t("studioAiSuggestionTitle")}</strong>${this._aiAudit.issues.map((x) => `<p><b>${esc(x.issue)}:</b> ${esc(x.suggestion)}</p>`).join("")}<small>${esc(this._aiAudit.disclaimer)}</small></div>` : ""}<div class="detail-cols">`,
    );
  }
  return html;
};
/** Shared timers of the session that still run. */
/** Active timers in the cook badge, counting every timer id once (local plus shared). */
function activeTimerCount(timers, session, now = Date.now()) {
  const ids = new Set();
  for (const timer of timers || []) if (!timer.done) ids.add(String(timer.id));
  for (const timer of session?.timers || []) if (timer.deadline > now) ids.add(String(timer.id));
  return ids.size;
}
MealieAtelierCard.prototype._tickTimers = function () {
  _atOriginalTick.call(this);
  const badge = this.shadowRoot.querySelector(".cook-timer-count");
  if (badge && this._modal === "cook") {
    const session = this._studio?.family?.session;
    const count = activeTimerCount(
      this._timers,
      session?.slug === this._detail?.slug ? session : null,
    );
    badge.textContent = `${count} ${this.t("uiactive")}`;
  }
  for (const span of this.shadowRoot.querySelectorAll("[data-shared-timer]")) {
    const timer = this._studio?.family?.session?.timers.find(
      (x) => x.id === span.dataset.sharedTimer,
    );
    if (timer) {
      span.textContent = sharedTimerText(timer);
      const card = span.closest(".cook-timer-card, .studio-timer-row");
      if (card) {
        const done = timer.deadline <= Date.now();
        card.classList.toggle("is-done", done);
        const status = card.querySelector("[data-shared-timer-status]");
        if (status) status.textContent = this.t(done ? "uiREADY" : "uiRUNNING");
      }
    }
  }
};
MealieAtelierCard.prototype.connectedCallback = function () {
  _atOriginalConnected.call(this);
  // A short tick keeps an open cooking mode close to the other cooks; other views poll every 12 s.
  this._studioPollAt = 0;
  this._studioPoll = setInterval(() => {
    const now = Date.now();
    const cooking = this._modal === "cook";
    const fast = cooking && this._studio?.family?.session && document.visibilityState !== "hidden";
    const slowDue = now - this._studioPollAt >= STUDIO_POLL_SLOW_MS - STUDIO_POLL_FAST_MS / 2;
    if (!fast && !slowDue) return;
    // An open recipe of the shared session adopts a servings amount changed on another device.
    const sharedRecipe =
      this._modal === "recipe" &&
      !!this._detail?.slug &&
      this._detail.slug === this._studio?.family?.session?.slug;
    if (["family", "discover", "pantry"].includes(this._view) || cooking || sharedRecipe) {
      this._studioPollAt = now;
      this._studioRefresh({ silent: true });
    }
  }, STUDIO_POLL_FAST_MS);
};
MealieAtelierCard.prototype.disconnectedCallback = function () {
  _atOriginalDisconnected.call(this);
  if (this._studioPoll) clearInterval(this._studioPoll);
  this._servingsCancelWrite();
};
const STUDIO_READ_STOPPERS = new Set([
  "cook-next",
  "cook-back",
  "cook-to-recipe",
  "close-modal",
  "backdrop",
  "cook-finish",
]);
/** Silence the step narration and reset the read-aloud button (no render, callers render). */
MealieAtelierCard.prototype._stopReading = function () {
  if (typeof speechSynthesis !== "undefined" && "speechSynthesis" in window)
    speechSynthesis.cancel();
  this._readSpeaking = false;
  this._readStep = null;
};
MealieAtelierCard.prototype._handleClick = async function (event) {
  const el = event.target?.closest?.("[data-action]");
  const action = el?.dataset?.action;
  // Reading aloud never outlives its step: any move or exit silences it and resets the button.
  if (STUDIO_READ_STOPPERS.has(action) && (this._readSpeaking || this._readStep != null))
    this._stopReading();
  if (action?.startsWith("studio-")) {
    event.preventDefault();
    const value = el.dataset.value || "",
      session = this._studio?.family?.session;
    if (action === "studio-discover-choice") {
      const draft = this._discoverDraft;
      if (!draft) return;
      draft.touched = true;
      const key = el.dataset.key;
      if (key === "people")
        draft.people = Math.max(1, Math.min(20, Number(draft.people || 2) + Number(value)));
      else if (key === "maxMinutes") draft.maxMinutes = Number(value);
      else if (key === "kidFriendly" || key === "usePantry") draft[key] = value === "true";
      else if (key === "exclude") {
        draft.exclude = draft.exclude.includes(value)
          ? draft.exclude.filter((x) => x !== value)
          : [...draft.exclude, value];
      } else if (key === "cookbooks")
        draft.cookbooks =
          value === "all"
            ? []
            : draft.cookbooks.includes(value)
              ? draft.cookbooks.filter((x) => x !== value)
              : [...draft.cookbooks, value];
      else if (key === "mealStyle") draft.mealStyle = value;
      this._render();
      return;
    }
    if (action === "studio-discover-back") {
      this._discoverDraft.step = Math.max(0, this._discoverDraft.step - 1);
      this._render();
      this._revealDiscover();
      return;
    }
    if (action === "studio-discover-edit") {
      this._discoverResults = false;
      this._discoverDraft.step = 0;
      this._render();
      this._revealDiscover();
      return;
    }
    if (action === "studio-discover-next") {
      if (this._discoverDraft.step < 3) {
        this._discoverDraft.step++;
        this._render();
        this._revealDiscover();
        return;
      }
      const d = this._discoverDraft,
        style = d.mealStyle || "any";
      const profile = {
        people: d.people,
        maxMinutes: d.maxMinutes,
        mealStyle: style,
        kidFriendly: d.kidFriendly,
        usePantry: d.usePantry,
        diets: style === "vegan" ? ["vegan"] : style === "vegetarian" ? ["vegetarian"] : [],
        exclude: d.exclude,
        cookbooks: d.cookbooks,
      };
      // Keeps the kitchen scene up between the end of the catalog load and the first result.
      const needsCatalog = !this._fullCatalog?.length;
      this._discoverSearching = needsCatalog;
      try {
        if (needsCatalog) await this._studioCatalog();
        // Placeholder values never reach profile_set: only a draft from real state or a touched one is saved.
        if (this._permissions.can_write && !(d.placeholder && !d.touched))
          await this._studioWrite("profile_set", profile);
      } catch (error) {
        this._discoverSearching = false;
        this._render();
        throw error;
      }
      this._discoverSearching = false;
      this._discoverCandidates = AtelierStudio.suggest(
        this._fullCatalog || asArray(this._data.recipes?.items),
        profile,
        this._studio.pantry,
        this._studio.journal,
        this._studioCookbooks || [],
      );
      this._discoverSelected = this._discoverCandidates[0]?.slug || "";
      this._discoverResults = true;
      this._discoverHeroHeight = 0;
      this._discoverHeroMotion = "entering";
      this._render();
      this._discoverHeroMotion = "";
      this._revealDiscover();
      return;
    }
    if (action === "studio-discover-pick") {
      this._discoverSelected = value;
      this._render();
      return;
    }
    if (action === "studio-discover-next-idea") {
      const rows = this._discoverCandidates || [],
        index = rows.findIndex((x) => x.slug === this._discoverSelected);
      if (!rows.length) return;
      const next = rows[(index + 1) % rows.length];
      // The hero keeps its tallest height so the page below it never moves between ideas.
      const hero = this.shadowRoot?.querySelector?.(".studio-discover-hero");
      this._discoverHeroHeight = Math.max(
        this._discoverHeroHeight || 0,
        // Visual px to the zoomed card's own px: the height becomes a CSS min-height.
        (hero?.getBoundingClientRect?.().height || 0) / (this._displayScale?.() || 1),
      );
      await this._studioPreloadPhoto(next.recipe);
      this._discoverSelected = next.slug;
      this._discoverHeroMotion = "swapping";
      this._render();
      this._discoverHeroMotion = "";
      return;
    }
    if (action === "studio-check-health") {
      await this._studioDiagnostics();
      return;
    }
    if (action === "studio-export") {
      this._studioExport();
      return;
    }
    if (action === "studio-analyze") {
      this._fullCatalog = null;
      await this._studioCatalog();
      return;
    }
    if (action === "studio-plan-preview") {
      if (!this._fullCatalog?.length) await this._studioCatalog();
      const now = new Date();
      // Days already gone are never planned. Mealie itself says which evenings are free.
      const start = this._weekStart > now ? this._weekStart : now;
      const existing = await this._ws("mealplan", {
        start: dateYmd(start),
        end: dateYmd(addDays(start, 6)),
      }).catch(() => this._data.mealplan);
      const catalog = this._fullCatalog || [],
        cookbooks = this._studioCookbooks || [],
        { profile, pantry, journal } = this._studio;
      this._weekProposal = AtelierStudio.planWeek(
        catalog,
        profile,
        pantry,
        journal,
        asArray(existing),
        start,
        cookbooks,
      );
      // An empty proposal always says why: a button without any reaction reads as broken.
      this._weekProposalNote = this._weekProposal.length
        ? ""
        : AtelierStudio.suggest(catalog, profile, pantry, journal, cookbooks).length
          ? "studioPlanAllPlanned"
          : "studioPlanNoMatch";
      this._render();
      return;
    }
    if (action === "studio-plan-commit") {
      await this._studioCommitWeek();
      return;
    }
    if (action === "studio-grocery-build") {
      await this._studioGenerateShopping();
      return;
    }
    if (action === "studio-grocery-send") {
      await this._studioSendGroceries();
      return;
    }
    if (action === "studio-sync") {
      if (await this._studioRefresh()) this._flash(this.t("studioSynced"));
      return;
    }
    if (action === "studio-kid-toggle") {
      this._kidView = !this._kidView;
      this._render();
      return;
    }
    if (action === "studio-pantry-delete") {
      if (
        await this._atelierDialog({
          title: this.t("studioDeletePantryTitle"),
          body: this.t("studioDeletePantryBody"),
          confirmLabel: this.t("studioRemove"),
          focusCancel: true,
        })
      ) {
        const removed = el.dataset.id;
        if (await this._studioWrite("pantry_delete", { id: removed })) {
          // Deleting the row under edit must not leave a stale edit target that a later submit would reuse.
          if (this._pantryEdit === removed) {
            this._pantryEdit = null;
            this._pantryDraft = null;
            this._render();
          }
        }
      }
      return;
    }
    if (action === "studio-pantry-edit") {
      const v = this._studio.pantry.find((x) => x.id === el.dataset.id);
      if (!v) return;
      this._pantryEdit = v.id;
      this._pantryDraft = null;
      this._render();
      const form = this.shadowRoot.querySelector('[data-form="studio-pantry"]');
      if (form) this._revealPantryForm(form);
      return;
    }
    if (action === "studio-pantry-edit-cancel") {
      this._pantryEdit = null;
      this._pantryDraft = null;
      this._render();
      return;
    }
    if (action === "studio-member-remove") {
      if (
        await this._atelierDialog({
          title: this.t("familyRemoveConfirmTitle"),
          body: this.t("familyRemoveConfirmBody"),
          confirmLabel: this.t("familyRemoveMember"),
          focusCancel: true,
        })
      )
        await this._studioWrite("family_member", { id: el.dataset.id, remove: true });
      return;
    }
    if (action === "studio-session-prev" || action === "studio-session-next") {
      if (session) {
        await this._studioLoadStepTotal(session);
        const total = this._sessionStepTotal(session);
        const last = total ? total - 1 : Infinity;
        const step = Math.max(0, Math.min(last, session.step + (action.endsWith("next") ? 1 : -1)));
        if (step !== session.step)
          await this._studioWrite("session_step", { session_id: session.id, step });
      }
      return;
    }
    if (action === "studio-session-end") {
      if (
        session &&
        (await this._atelierDialog({
          title: this.t("familyEndConfirmTitle"),
          body: this.t("familyEndConfirmBody"),
          confirmLabel: this.t("familyEnd"),
          focusCancel: true,
        }))
      )
        await this._studioWrite("session_end", { session_id: session.id });
      return;
    }
    if (action === "studio-session-open") {
      if (session) {
        // Opening the shared session cooks its amounts, even when this recipe is already open here.
        this._servings = null;
        await this._openRecipe(session.slug);
        this._cookIndex = session.step;
        this._modal = "cook";
        this._render();
      }
      return;
    }
    if (action === "studio-timer-remove") {
      if (session)
        await this._studioWrite("session_timer", {
          session_id: session.id,
          id: el.dataset.id,
          remove: true,
        });
      return;
    }
    if (action === "studio-task-remove") {
      if (session)
        await this._studioWrite("session_task", {
          session_id: session.id,
          id: el.dataset.id,
          remove: true,
        });
      return;
    }
    if (action === "studio-task-done") {
      const task = session?.tasks?.find((x) => x.id === el.dataset.id);
      if (task)
        await this._studioWrite("session_task", {
          session_id: session.id,
          id: task.id,
          done: !task.done,
        });
      return;
    }
    if (action === "studio-book-all") {
      this._bookSelected = new Set(
        (this._fullCatalog || asArray(this._data.recipes?.items)).map((x) => x.slug),
      );
      this._render();
      return;
    }
    if (action === "studio-book-pick") {
      if (!this._fullCatalog?.length) await this._studioCatalog();
      const book = (this._studioCookbooks || []).find((b) => b.slug === value);
      if (!book || !this._fullCatalog?.length) return;
      const picked = this._bookPicked || new Set(),
        selected = this._bookSelected || new Set(),
        inBook = (b) =>
          this._fullCatalog.filter((r) => AtelierStudio.matchesCookbook(r, b)).map((r) => r.slug);
      if (picked.has(value)) {
        picked.delete(value);
        inBook(book).forEach((slug) => selected.delete(slug));
        // Recipes that another chosen book still contains stay selected.
        (this._studioCookbooks || [])
          .filter((b) => picked.has(b.slug))
          .forEach((b) => inBook(b).forEach((slug) => selected.add(slug)));
      } else {
        picked.add(value);
        inBook(book).forEach((slug) => selected.add(slug));
      }
      this._bookPicked = picked;
      this._bookSelected = selected;
      this._render();
      return;
    }
    if (action === "studio-book-clear") {
      if (!this._bookSelected?.size && !this._bookPicked?.size) return;
      this._bookPicked = new Set();
      this._bookSelected = new Set();
      this._render();
      return;
    }
    if (["studio-ha-scene", "studio-ha-quiet", "studio-ha-tts"].includes(action)) {
      if (!this._hass?.callService) {
        this._flash(this.t("studioOnlyHomeAssistant"));
        return;
      }
      const config = this._config || {};
      const scene = String(config.cooking_scene || ""),
        player = String(config.cooking_media_player || ""),
        engine = String(config.cooking_tts_engine || "");
      const valid = (entity, domain) =>
        new RegExp("^" + domain + "\\.[a-z0-9_]+$", "i").test(entity);
      try {
        if (action === "studio-ha-scene" && valid(scene, "scene"))
          await this._hass.callService("scene", "turn_on", { entity_id: scene });
        else if (action === "studio-ha-quiet" && valid(player, "media_player"))
          await this._hass.callService("media_player", "volume_set", {
            entity_id: player,
            volume_level: Math.max(0, Math.min(1, Number(config.cooking_volume) || 0.18)),
          });
        else if (
          action === "studio-ha-tts" &&
          valid(engine, "tts") &&
          valid(player, "media_player")
        ) {
          const step = instructionText(asArray(this._detail?.recipeInstructions)[this._cookIndex]);
          if (!step) throw Error(this.t("studioNoStep"));
          await this._hass.callService("tts", "speak", {
            entity_id: engine,
            media_player_entity_id: player,
            message: step.slice(0, 1200),
            cache: false,
          });
        } else throw Error(this.t("studioDeviceInvalid"));
        this._flash(this.t("studioConfirmAvailable"));
      } catch (error) {
        this._flash(
          this.t("studioActionFailed", {
            error: error?.message || this.t("studioDiagnosticsError"),
          }),
        );
      }
      return;
    }
    if (action === "studio-read-step") {
      if (!this._detail) return;
      const step = instructionText(asArray(this._detail.recipeInstructions)[this._cookIndex]);
      if ("speechSynthesis" in window) {
        const wasSpeaking = this._readSpeaking;
        speechSynthesis.cancel();
        this._readStep = this._cookIndex;
        // A second press stops the reading.
        if (wasSpeaking) {
          this._readSpeaking = false;
          this._render();
          return;
        }
        const utterance = new SpeechSynthesisUtterance(step);
        utterance.lang = this.t(this._language === "de" ? "studioSpeechDe" : "studioSpeechEn");
        utterance.rate = 0.91;
        const stop = () => {
          if (!this._readSpeaking) return;
          this._readSpeaking = false;
          this._render();
        };
        utterance.onstart = () => {
          this._readSpeaking = true;
          this._render();
        };
        utterance.onend = stop;
        utterance.onerror = stop;
        speechSynthesis.speak(utterance);
      } else this._flash(this.t("studioReadUnsupported"), "error");
      return;
    }
    if (action === "studio-voice-command") {
      const API = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!API) {
        this._flash(this.t("studioVoiceUnsupported"), "error");
        return;
      }
      const isGerman = this._language === "de";
      const recognizer = new API();
      recognizer.lang = this.t(isGerman ? "studioSpeechDe" : "studioSpeechEn");
      recognizer.interimResults = false;
      recognizer.maxAlternatives = 1;
      recognizer.onresult = (e) => {
        const speech = String(e.results?.[0]?.[0]?.transcript || "").toLocaleLowerCase(
          this._locale || "en",
        );
        // Word boundaries keep "bread", "spread" or "weiterverarbeitet" from matching a command word.
        // JS \b is ASCII only, so German words with umlauts use explicit letter lookarounds.
        const word = (list) => new RegExp(`(?<![\\p{L}])(?:${list})(?![\\p{L}])`, "u");
        const ask = /wie viel|wieviel|wie viele|how much|how many/.test(speech);
        if (ask) {
          const rows = asArray(this._detail?.recipeIngredient);
          const query = AtelierStudio.clean(
            speech.replace(
              /\b(?:wie viele?|wieviel|brauche ich|how much|how many|do i need|need)\b/g,
              "",
            ),
          );
          const matched = rows.find((row) =>
            AtelierStudio.similarity(AtelierStudio.ingredient(row), query),
          );
          const answer = matched ? this._servingsRow(matched) : this.t("studioIngredientNoMatch");
          this._flash(answer);
          if ("speechSynthesis" in window) {
            speechSynthesis.cancel();
            const u = new SpeechSynthesisUtterance(answer);
            u.lang = this.t(isGerman ? "studioSpeechDe" : "studioSpeechEn");
            speechSynthesis.speak(u);
          }
        } else if (
          isGerman
            ? word("weiter|nächster|nächste").test(speech)
            : word("next|forward|continue").test(speech)
        ) {
          this._stopReading();
          this._voiceStep(1);
        } else if (isGerman ? word("zurück").test(speech) : word("back|previous").test(speech)) {
          this._stopReading();
          this._voiceStep(-1);
        } else if (
          isGerman
            ? word("vorlesen").test(speech) || /\blies\b.*\bvor\b/.test(speech)
            : word("read( aloud)?").test(speech)
        ) {
          const b = this.shadowRoot.querySelector('[data-action="studio-read-step"]');
          b?.click();
        } else this._flash(this.t("studioVoiceUnknown", { command: speech }), "error");
        this._render();
      };
      const stopListening = () => {
        if (!this._voiceListening) return;
        this._voiceListening = false;
        this._render();
      };
      recognizer.onstart = () => {
        this._voiceListening = true;
        this._render();
      };
      recognizer.onend = stopListening;
      recognizer.onerror = () => {
        this._flash(this.t("studioMicrophoneError"), "error");
        stopListening();
      };
      try {
        recognizer.start();
      } catch {
        this._flash(this.t("studioSpeechStartFailed"), "error");
      }
      return;
    }
    if (action === "studio-replacement") {
      if (!this._detail) return;
      const raw = await this._atelierDialog({
        title: this.t("studioReplaceTitle"),
        body: this.t("studioReplaceBody"),
        kind: "prompt",
        confirmLabel: this.t("studioShowAlternatives"),
      });
      if (!raw) return;
      const found = AtelierStudio.substitutions(raw);
      let output = found
        .map((x) => `${x.from}: ${this.t(x.to)} (${this.t(x.warning)})`)
        .join(" · ");
      if (!output && !this._aiInfo().enabled) {
        output = this.t("studioSubstituteError", { error: this.t("studioAiNotConfigured") });
      } else if (!output) {
        try {
          const answer = await this._ws("studio_substitute", {
            ingredient: raw.slice(0, 160),
            recipe: this._detail.name.slice(0, 200),
            ...this._aiLanguageField(),
          });
          output =
            answer.alternatives.map((x) => `${x.name}: ${x.adjustment}`).join(" · ") +
            " · " +
            answer.warning;
        } catch (error) {
          output = this.t("studioSubstituteError", {
            error: this._aiErrorText(error),
          });
        }
      }
      this._aiSwap = output;
      this._render();
      return;
    }
    if (action === "studio-ai-audit") {
      if (!this._detail) return;
      const ai = this._aiInfo();
      if (!ai.enabled) {
        this._flash(this.t("studioAiUnavailable", { error: this.t("studioAiNotConfigured") }));
        return;
      }
      if (
        !(await this._atelierDialog({
          title: this.t("studioAiAuditTitle"),
          body: ai.provider
            ? this.t("studioAiAuditBodyProvider", { provider: ai.provider })
            : this.t("studioAiAuditBody"),
          confirmLabel: this.t("studioAiConsent"),
        }))
      )
        return;
      this._flash(this.t("studioAiStarting"));
      try {
        const result = await this._ws("studio_ai_audit", {
          slug: this._detail.slug,
          ...this._aiLanguageField(),
        });
        this._aiAudit = result;
        this._render();
      } catch (error) {
        this._flash(
          this.t("studioAiUnavailable", {
            error: this._aiErrorText(error),
          }),
        );
      }
      return;
    }
    if (action === "studio-recipe-audit") {
      if (!this._detail) return;
      const r = AtelierStudio.audit(this._detail);
      await this._atelierDialog({
        kind: "info",
        title: this.t("studioAuditTitle", { score: r.score }),
        body:
          (r.problems.map((x) => "• " + atMessage(this.t.bind(this), x)).join("\n") ||
            this.t("studioAuditNone")) +
          "\n\n" +
          this.t("studioAuditDisclaimer"),
      });
      return;
    }
    return;
  }
  if (action === "cook-start" && this._detail) {
    const slug = this._detail.slug,
      name = this._detail.name;
    // Another device may have started or ended a session since the last poll. Refresh first,
    // but never let a slow or offline server block the start.
    // A second click while the refresh is pending must not start a second run.
    if (this._cookStartPending) return;
    this._cookStartPending = true;
    el.disabled = true;
    el.setAttribute?.("aria-busy", "true");
    let timer;
    try {
      await Promise.race([
        this._studioRefresh({ silent: true }),
        new Promise((resolve) => (timer = setTimeout(resolve, 1500))),
      ]).catch(() => {});
    } finally {
      clearTimeout(timer);
      this._cookStartPending = false;
      el.disabled = false;
      el.removeAttribute?.("aria-busy");
    }
    // The wait leaves the recipe usable: if it was closed, another recipe was opened or the card left the
    // page meanwhile, start nothing (no cook view, no shared session for a recipe nobody is looking at).
    if (!this.isConnected || this._modal !== "recipe" || this._detail?.slug !== slug) return;
    const active = this._studio?.family?.session;
    const existed = active?.slug === slug;
    // Starting a different recipe must never destroy shared tasks/timers silently.
    // Cancel (or Escape) starts nothing; "secondary" cooks the new recipe on this device only.
    let choice = true;
    if (active && !existed && this._permissions.can_write) {
      choice = await this._atelierDialog({
        title: this.t("studioSessionReplaceTitle"),
        body: this.t("studioSessionReplaceBody", { name: active.name }),
        confirmLabel: this.t("studioSessionReplaceConfirm"),
        secondaryLabel: this.t("studioSessionReplaceLocal"),
        focusCancel: true,
      });
      if (!choice) return;
    }
    const replace = Boolean(active && !existed && choice === true);
    // The dialog awaited above, so the original event no longer targets the button.
    await _atOriginalClick.call(this, { target: el });
    if (existed && this._modal === "cook") {
      // Joining a running shared session: open at the shared step instead of step 1.
      const steps = asArray(this._detail.recipeInstructions);
      const last = Math.max(0, steps.length - 1);
      if (this._cookSessionDone(active)) {
        // A finished recipe starts again at step 1, also when the session could not be ended.
        this._cookIndex = 0;
        this._render();
        if (this._permissions.can_write && !this._kidView) await this._studioSyncStep(active.id, 0);
      } else {
        this._cookIndex = Math.min(Math.max(0, Number(active.step) || 0), last);
        this._render();
      }
    }
    if (this._permissions.can_write && !existed && (!active || replace))
      await this._studioWrite("session_start", {
        slug,
        name,
        replace_existing: replace,
        ...this._servingsSessionFields(),
      });
    else if (existed && this._servings?.source === "local") {
      // Joining keeps the amount chosen on this device and shares it, instead of adopting the session's.
      this._servings.sessionSeen = [Number(active.servings), Number(active.servingsBase)];
      this._servingsDidChange();
    }
    return;
  }
  if ((action === "cook-next" || action === "cook-back") && this._detail) {
    const session = this._studio?.family?.session,
      slug = this._detail.slug,
      steps = this._detail.recipeInstructions || [];
    await _atOriginalClick.call(this, event);
    if (session?.slug === slug && this._permissions.can_write)
      await this._studioSyncStep(
        session.id,
        Math.max(0, Math.min(steps.length - 1, this._cookIndex)),
      );
    return;
  }
  if (action === "cook-finish" && this._detail) {
    const slug = this._detail.slug,
      previous = this._studio?.journal?.[slug] || {},
      shared = this._studio?.family?.session;
    await _atOriginalClick.call(this, event);
    if (shared?.slug === slug) (this._cookDoneSessions ||= new Set()).add(shared.id);
    // Done ends the shared session this recipe owns, so the next start begins at step 1.
    if (shared?.slug === slug && this._permissions.can_write && !this._kidView)
      await this._studioWrite("session_end", { session_id: shared.id });
    if (this._canJournal)
      await this._studioWrite("journal_set", {
        slug,
        note: previous.note || "",
        rating: previous.rating || 0,
        favorite: previous.favorite || false,
        cooked: true,
      });
    return;
  }
  return _atOriginalClick.call(this, event);
};
MealieAtelierCard.prototype._handleSubmit = async function (event) {
  const form = event.target?.closest?.("[data-form]");
  const type = form?.dataset?.form;
  if (type?.startsWith("studio-")) {
    event.preventDefault();
    if (!this._studio) return;
    const values = Object.fromEntries(new FormData(form).entries());
    let ok = false;
    if (type === "studio-profile")
      ok = await this._studioWrite("profile_set", {
        people: Number(values.people),
        maxMinutes: Number(values.maxMinutes),
        diets: values.diet ? [values.diet] : [],
        exclude: String(values.exclude || "")
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean)
          .slice(0, 30),
      });
    if (type === "studio-pantry") {
      // A stock row of zero (or less) is never useful; the browser check does not cover scripted submits.
      if (!(Number(values.amount) > 0)) {
        this._flash(this.t("studioAmountPositive"));
        return;
      }
      // A row that vanished meanwhile (deleted on another device) is saved as a new item, not under its dead id.
      const editId = (this._studio.pantry || []).some((x) => x.id === this._pantryEdit)
        ? this._pantryEdit
        : null;
      this._pantryEdit = null;
      ok = await this._studioWrite("pantry_put", {
        id: editId || undefined,
        name: values.name,
        amount: Number(values.amount),
        unit: values.unit,
        expires: values.expires || "",
        staple: values.staple === "on",
      });
      if (!ok) this._pantryEdit = editId;
      else this._pantryDraft = null;
    }
    if (type === "studio-member")
      ok = await this._studioWrite("family_member", {
        name: values.name,
        child: values.child === "on",
      });
    if (type === "studio-task") {
      const member = this._studio.family.members.find((x) => x.id === values.memberId);
      if (member?.child && !values.adultApproved) {
        this._flash(this.t("studioAdultApprovalRequired"));
        return;
      }
      ok = await this._studioWrite("session_task", {
        session_id: this._studio.family.session?.id,
        text: values.text,
        memberId: values.memberId,
        adultApproved: values.adultApproved === "on",
      });
    }
    if (type === "studio-timer")
      ok = await this._studioWrite("session_timer", {
        session_id: this._studio.family.session?.id,
        name: values.name,
        minutes: Number(values.minutes),
      });
    if (type === "studio-book") {
      await this._studioPrintBook({
        title: String(values.title || this.t("cookbookTitleDefaultPrint")).slice(0, 100),
        subtitle: String(values.subtitle || "").slice(0, 160),
        photos: values.photos === "on",
      });
      return;
    }
    if (ok) {
      this._flash(this.t("studioSaved"));
    }
    return;
  }
  if (type === "journal" && this._detail) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form).entries());
    const previous = this._studio?.journal?.[this._detail.slug] || {};
    const rating = Number(values.rating) || 0;
    const favorite = values.favorite === "on";
    const ok = await this._studioWrite("journal_set", {
      slug: this._detail.slug,
      rating,
      note: String(values.note || "").slice(0, 1200),
      favorite,
      cooked: false,
    });
    if (ok) {
      this._modal = "recipe";
      // A failed Mealie write never undoes the journal entry; the user is told which part is missing.
      if (await this._pushFeedback(this._detail.slug, rating, favorite))
        this._flash(this.t("studioJournalSavedToast"));
      else this._flash(this.t("journalFeedbackFailed"), "error");
    }
    return;
  }
  return _atOriginalSubmit.call(this, event);
};
const _atOriginalInput = MealieAtelierCard.prototype._handleInput;
MealieAtelierCard.prototype._handleInput = function (event) {
  const pantryForm = this._pantryEdit && event.target?.closest?.('[data-form="studio-pantry"]');
  if (pantryForm?.elements) {
    const field = (name) => pantryForm.elements[name];
    this._pantryDraft = {
      id: this._pantryEdit,
      name: field("name")?.value ?? "",
      amount: field("amount")?.value ?? "",
      unit: field("unit")?.value,
      expires: field("expires")?.value ?? "",
      staple: !!field("staple")?.checked,
    };
  }
  if (event.target?.hasAttribute("data-book")) {
    if (!this._bookSelected) this._bookSelected = new Set();
    if (event.target.checked) this._bookSelected.add(event.target.dataset.book);
    else this._bookSelected.delete(event.target.dataset.book);
    const count = this.shadowRoot.querySelector("[data-book-selected-count]");
    if (this._view === "cookbook" && count)
      count.innerHTML = this._bookCountHtml(this._bookSelected.size);
    const submit = this.shadowRoot.querySelector('[data-form="studio-book"] button[type="submit"]');
    if (submit) submit.disabled = !this._bookSelected.size;
    const clear = this.shadowRoot.querySelector('[data-action="studio-book-clear"]');
    if (clear) clear.disabled = !this._bookSelected.size && !this._bookPicked?.size;
    return;
  }
  return _atOriginalInput.call(this, event);
};
