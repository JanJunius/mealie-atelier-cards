/** Smart Shopping Sync: status panel, setup wizard and review list for the Mealie Atelier Bridge. */
// Bring! answered, but not with a verdict on the credentials: trying again later may work as is.
const BRING_TRANSIENT_CODES = ["bring_network", "bring_rate_limit"];
// The e-mail address or the password is what Bring! (or the form) objects to.
// Same shape the server accepts (connectBring in web/server.mjs).
const BRING_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/;
const BRING_CREDENTIAL_CODES = ["bring_auth", "bring_credentials"];
// Normalised names Home Assistant gives its built-in todo list, by server language.
const SHOPPING_LIST_NAMES = ["shoppinglist", "einkaufsliste"];
// The Bridge allows this many sync rules in total.
const MAX_SYNC_RULES = 5;
export const shoppingSyncMethods = {
  // Sync state lives on one object so closing the modals can drop it in a single place.
  _syncData() {
    if (!this._sync)
      this._sync = {
        state: null,
        raw: "",
        requested: false,
        loading: false,
        loadFailed: false,
        view: "status",
        busy: false,
        error: "",
        result: "",
        confirmDelete: "",
        review: null,
        setup: null,
        wizard: null,
        resultQuiet: false,
        bring: {
          email: "",
          password: "",
          reveal: false,
          busy: false,
          error: "",
          errorKind: "",
          confirm: false,
        },
      };
    return this._sync;
  },
  _syncEntry() {
    const entries = asArray(this._status?.entries);
    return entries.find((x) => x.entry_id === this._config.entry_id) || entries[0] || {};
  },
  _syncCaps() {
    const entry = this._syncEntry();
    const grants = entry.permissions || {};
    const native = this._providerActive === "home_assistant";
    return {
      supported: !native && entry.features?.shopping_sync === true,
      standalone: !native && entry.features?.shopping_sync === false,
      // Only the web app offers to connect the Bring! account inside the card.
      bringSetup: !native && entry.features?.bring_setup === true,
      bringState: String(entry.bring?.state || ""),
      bringAccount: String(entry.bring?.account || ""),
      // The server holds the credentials in its environment (from_env), nothing is stored per user.
      bringEnv: entry.bring?.from_env === true,
      // Only administrators receive the full address; it saves typing it again after a lapse.
      bringEmail: String(entry.bring?.email || ""),
      bringDefault: String(entry.bring?.default_list || ""),
      readOnly: entry.read_only === true,
      write: entry.read_only !== true && (grants.can_write ?? entry.can_write) === true,
      admin: (grants.can_admin ?? entry.can_manage) === true,
    };
  },
  _syncRules() {
    return asArray(this._syncData().state?.rules);
  },
  _syncIssues(rule) {
    const c = rule?.counts || {};
    return (
      (c.failed || 0) +
      (c.needs_reconciliation || 0) +
      (c.changed_after_send || 0) +
      (c.removed_after_send || 0)
    );
  },
  _syncIssueCount() {
    return this._syncRules().reduce((sum, rule) => sum + this._syncIssues(rule), 0);
  },
  _syncWaiting(rule) {
    const c = rule?.counts || {};
    return (c.pending || 0) + (c.sending || 0);
  },
  // The bridge schedules a debounced send: it is still ahead while next_run_at lies in the future.
  _syncNextRunAhead(rule) {
    const at = Date.parse(rule?.next_run_at || "");
    if (!Number.isFinite(at) || at <= Date.now()) return false;
    // Safety net: with nothing pending, a next_run_at that was scheduled before the last run finished
    // (scheduled at about next_run_at minus the debounce) is a stale timer: that run took the items.
    const lastRun = Date.parse(rule?.last_run?.at || "");
    const debounce = Number(rule?.debounce_seconds);
    const scheduledAt = at - (Number.isFinite(debounce) ? debounce : 30) * 1000;
    if (!this._syncWaiting(rule) && Number.isFinite(lastRun) && lastRun >= scheduledAt)
      return false;
    return true;
  },
  // A rule whose Mealie list is not among the lists that loaded fine: the list was deleted.
  _syncSourceGone(rule) {
    if (!rule?.source_list_id) return false;
    const shopping = this._data?.shopping;
    if (!shopping || !Array.isArray(shopping.lists) || this._failedParts?.has?.("shopping"))
      return false;
    return !shopping.lists.some((l) => String(l.id) === String(rule.source_list_id));
  },
  _syncEntryButton() {
    const caps = this._syncCaps();
    if (!caps.supported && !caps.standalone) return "";
    // The web app offers the connection right where the shopping list is, but only to users who can connect.
    if (caps.standalone && caps.bringSetup && this._bwCanConnect())
      return `<button class="btn tiny sync-open bw-entry" data-action="sync-bw-open" aria-haspopup="dialog">${icon("cart", 14)} ${esc(this.t("bwConnectEntry"))}</button>`;
    const issues = caps.supported ? this._syncIssueCount() : 0;
    const badge =
      caps.bringSetup && caps.bringState === "reauth"
        ? `<span class="sync-badge">${icon("bolt", 12)} ${esc(this.t("bwBadgeReauth"))}</span>`
        : issues
          ? `<span class="sync-badge">${icon("bolt", 12)} ${esc(this.t("syncBadgeIssues", { count: issues }))}</span>`
          : "";
    return `<button class="btn tiny sync-open" data-action="sync-open" aria-haspopup="dialog">${icon("cart", 14)} ${esc(this.t("syncOpen"))}${badge}</button>`;
  },
  _syncRelative(iso) {
    const at = Date.parse(iso);
    if (!Number.isFinite(at)) return "";
    const seconds = Math.round((at - Date.now()) / 1000);
    if (Math.abs(seconds) < 5) return this.t("syncJustNow");
    const format = new Intl.RelativeTimeFormat(this._locale, { numeric: "auto" });
    for (const [unit, size] of [
      ["day", 86400],
      ["hour", 3600],
      ["minute", 60],
    ])
      if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
    return format.format(seconds, "second");
  },
  // Friendly platform name for an integration domain id (never the raw snake_case id).
  _syncPlatformLabel(platform) {
    const id = String(platform || "").trim();
    if (!id) return "";
    const known = {
      bring: "Bring!",
      shopping_list: this.t("syncPlatformShoppingList"),
      local_todo: this.t("syncPlatformLocalTodo"),
    };
    // An unknown integration has no translated name: showing its snake_case id would mix languages.
    return known[id] || "";
  },
  // Home Assistant names its built-in list in the server language ("Shopping list", "Einkaufsliste"), so show it by the UI language.
  _syncDestinationName(name, platform) {
    const plain = String(name || "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, "");
    return String(platform) === "shopping_list" && SHOPPING_LIST_NAMES.includes(plain)
      ? this._syncPlatformLabel(platform)
      : String(name || "");
  },
  // Destination name plus platform, dropping the platform when it only repeats the name.
  _syncDestinationLabel(rawName, platform) {
    const name = this._syncDestinationName(rawName, platform);
    const label = this._syncPlatformLabel(platform);
    const plain = (v) =>
      String(v)
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]/gu, "");
    if (!label || plain(label) === plain(name)) return String(name || "");
    return this.t("syncDestinationOption", { name, platform: label });
  },
  // Partial, failed and unclear results must never read as a success.
  // The web app only talks to Bring!, so it says "Bring!-Liste" where the Home Assistant card
  // says "Zielliste": a `Bring` variant of a key is used when it exists.
  _syncBringT(key, values) {
    const bring = `${key}Bring`;
    const text = this._syncCaps().bringSetup ? this.t(bring, values) : bring;
    return text === bring ? this.t(key, values) : text;
  },
  _syncBringTp(key, count, values) {
    const bring = `${key}Bring`;
    const text = this._syncCaps().bringSetup ? this.tp(bring, count, values) : bring;
    return text === bring || String(text).startsWith(bring) ? this.tp(key, count, values) : text;
  },
  _syncOutcomeText(outcome, counts = {}) {
    const keys = {
      sent: "syncOutcomeSent",
      partial: "syncOutcomePartial",
      failed: "syncOutcomeFailed",
      destination_unavailable: "syncOutcomeDestinationUnavailable",
      destination_missing: "syncOutcomeDestinationMissing",
      destination_auth: "syncOutcomeDestinationAuth",
      source_unavailable: "syncOutcomeSourceUnavailable",
      source_missing: "syncOutcomeSourceMissing",
      nothing_to_send: "syncOutcomeNothing",
      reconciled: "syncOutcomeReconciled",
    };
    if (outcome === "sent" && (counts.needs_reconciliation || 0) > 0)
      return this.t("syncOutcomePartial");
    return this._syncBringT(keys[outcome] || "syncOutcomeUnknown");
  },
  // A failed run sent nothing, so a count would only say "0 Einträge".
  _syncAuditText(entry) {
    const values = {
      time: this._syncRelative(entry.at),
      // The history line is short: the long headline of a partial run would swallow the count.
      result:
        entry.outcome === "partial"
          ? this.t("syncAuditOutcomePartial")
          : this._syncOutcomeText(entry.outcome),
    };
    return ["sent", "partial", "reconciled"].includes(entry.outcome)
      ? this.tp("syncAuditEntry", entry.count ?? 0, values)
      : this.t("syncAuditEntryFailed", values);
  },
  // Display name of a rule's destination. An unavailable or removed list has no name, and the raw
  // entity id is never shown: the result is empty then and callers fall back to the stored rule name.
  _syncRuleDestName(rule) {
    const own = this._syncRuleDestNameLive(rule);
    if (own) return own;
    // The bridge stores the friendly name on the rule, so a removed destination keeps it.
    const stored = String(rule.destination_name || "").trim();
    const ids = [rule.destination?.entity_id, rule.destination_entity_id].filter(Boolean);
    return stored && !ids.includes(stored) ? stored : "";
  },
  // Readable stand-in for an entity id: "todo.e2e_ziel" becomes "E2e ziel".
  _syncReadableEntityId(entityId) {
    const text = String(entityId || "")
      .replace(/^todo\./, "")
      .replace(/_/g, " ")
      .trim();
    return text.charAt(0).toUpperCase() + text.slice(1);
  },
  _syncRuleDestNameLive(rule) {
    const destination = rule.destination || {};
    const name = String(destination.name || "");
    const ids = [destination.entity_id, rule.destination_entity_id].filter(Boolean);
    // The bridge sends the entity id as the name when the entity has no state (disabled or removed
    // entry). The rule name was built as "source → destination" when the rule was saved, so its
    // suffix still holds the friendly name.
    if (name && ids.includes(name)) {
      const prefix = `${rule.source_list_name} → `;
      const stored = String(rule.name || "");
      const suffix = stored.startsWith(prefix) ? stored.slice(prefix.length).trim() : "";
      return suffix && !ids.includes(suffix) ? suffix : "";
    }
    return this._syncDestinationName(destination.name, destination.platform);
  },
  // Title of a rule as the cards show it, so history lines and the review can name the rule.
  _syncRuleLabel(rule) {
    return this._syncRuleTitle(rule, rule.destination || {}, this._syncRuleDestName(rule));
  },
  _syncOutcomeIcon(outcome, counts = {}) {
    const good = ["sent", "nothing_to_send", "reconciled"].includes(outcome);
    return good && !(counts.needs_reconciliation > 0) ? icon("check", 15) : icon("bolt", 15);
  },
  _syncResultIcon(result) {
    if (result?.queued) return icon("clock", 15);
    return this._syncOutcomeIcon(result?.outcome, {
      needs_reconciliation: result?.needs_reconciliation,
    });
  },
  _syncResultText(result) {
    if (result?.queued) return this._syncBringT("syncRunQueued");
    // Only counters that say something are shown: a zero would just add noise.
    const parts = [
      ["syncRunSent", result?.sent ?? 0],
      ["syncRunSkipped", (result?.skipped_duplicates ?? 0) + (result?.merged ?? 0)],
      ["syncRunFailed", (result?.failed ?? 0) + (result?.needs_reconciliation ?? 0)],
      ["syncRunLeft", result?.pending_left ?? 0],
    ]
      .filter(([, count]) => count > 0)
      .map(([key, count]) => this.t(key, { count }));
    const counts = parts.length ? `${parts.join(", ")}.` : "";
    const plain = result?.outcome === "sent" && !(result?.needs_reconciliation > 0);
    // A plain success already says "sent" in the counts, so the outcome label would only repeat it.
    if (plain && counts) return counts;
    const label = this._syncOutcomeText(result?.outcome, {
      needs_reconciliation: result?.needs_reconciliation,
    });
    return counts ? this.t("syncRunResult", { result: label, counts }) : `${label}.`;
  },
  // A run that went well needs no permanent line; failures and waiting items do.
  _syncResultNotable(result) {
    if (result?.queued) return true;
    const good = ["sent", "nothing_to_send", "reconciled"].includes(result?.outcome);
    return (
      !good ||
      (result?.failed ?? 0) > 0 ||
      (result?.needs_reconciliation ?? 0) > 0 ||
      (result?.pending_left ?? 0) > 0
    );
  },
  _syncShowResult(result, ruleId = "") {
    const sync = this._syncData();
    sync.resultRuleId = String(result?.rule_id || ruleId || "");
    sync.result = this._syncResultText(result);
    sync.resultIcon = this._syncResultIcon(result);
    sync.resultQuiet = !this._syncResultNotable(result);
  },

  // A failure line stays only while its rule still has trouble: once the rule has nothing waiting
  // and its last run was healthy, the sync recovered by itself and the line is stale.
  _syncClearRecoveredResult() {
    const sync = this._syncData();
    if (!sync.result || !sync.resultRuleId) return false;
    const rule = this._syncRules().find((r) => r.id === sync.resultRuleId);
    const healthy = ["sent", "nothing_to_send", "reconciled"];
    if (!rule || this._syncWaiting(rule) || !healthy.includes(rule.last_run?.outcome)) return false;
    sync.result = "";
    sync.resultIcon = "";
    sync.resultQuiet = false;
    sync.resultRuleId = "";
    return true;
  },

  async _syncLoad({ quiet = false } = {}) {
    const sync = this._syncData();
    if (sync.loading) return;
    sync.loading = true;
    sync.requested = true;
    try {
      const state = await this._ws("sync_state");
      const raw = JSON.stringify(state || {});
      const changed = raw !== sync.raw || sync.loadFailed;
      sync.loading = false;
      sync.loadFailed = false;
      if (changed) {
        sync.raw = raw;
        sync.state = state;
      }
      const cleared = this._syncClearRecoveredResult();
      if (changed || cleared) this._render();
      this._syncCheckAuth();
    } catch (err) {
      const repeated = sync.loadFailed;
      sync.loading = false;
      sync.loadFailed = true;
      if (!quiet) sync.error = this._errorText(err);
      if (!quiet || !repeated) this._render();
    }
  },

  // True when a rule reports an expired Bring! session, which the account card must then offer to renew.
  _syncAuthLapsed() {
    return this._syncRules().some(
      (rule) =>
        rule.destination?.reason === "auth" || rule.last_run?.outcome === "destination_auth",
    );
  },
  // The account card reads the cached status, the rule cards read the sync state: bring both in line.
  async _syncRefreshStatus() {
    try {
      const status = await this._ws("status");
      if (!Array.isArray(status?.entries)) return;
      this._status = status;
      this._render();
    } catch {
      /* The cached status stays; the next poll or action tries again. */
    }
  },
  _syncCheckAuth() {
    const caps = this._syncCaps();
    if (!caps.bringSetup || caps.bringState === "reauth" || !this._syncAuthLapsed()) return;
    const sync = this._syncData();
    // At most once per 30 s, so a status that stays unchanged cannot turn the poll into a loop.
    if (Date.now() - (sync.authCheckedAt || 0) < 30000) return;
    sync.authCheckedAt = Date.now();
    this._syncRefreshStatus();
  },

  // One timer at most: 10 s while the status modal is open, 60 s on the visible Shopping view.
  _syncPollInterval() {
    const caps = this._syncCaps();
    if (!caps.supported || !this.isConnected) return 0;
    if (this._modal === "sync") return 10000;
    if (!this._modal && this._view === "shopping" && this._syncRules().length) return 60000;
    return 0;
  },
  _syncPollSchedule() {
    const wanted = this._syncPollInterval();
    if (wanted === (this._syncPollMs || 0)) return;
    this._syncPollStop();
    if (!wanted) return;
    this._syncPollMs = wanted;
    this._syncTimer = setInterval(() => this._syncPollTick(), wanted);
  },
  // Re-renders once the bridge's next_run_at passes, so a scheduled send does not stay "waiting".
  _syncNextRunSchedule() {
    const open = this._modal === "sync";
    const times = open
      ? this._syncRules()
          .filter((rule) => this._syncNextRunAhead(rule))
          .map((rule) => Date.parse(rule.next_run_at))
      : [];
    const target = times.length ? Math.min(...times) : 0;
    if (target === (this._syncNextAt || 0)) return;
    if (this._syncNextTimer) clearTimeout(this._syncNextTimer);
    this._syncNextTimer = null;
    this._syncNextAt = target;
    if (!target) return;
    // Cap the delay to what a timer holds and wait a moment for the send to start.
    const delay = Math.min(Math.max(target - Date.now(), 0) + 500, 2 ** 31 - 1);
    this._syncNextTimer = setTimeout(() => {
      this._syncNextTimer = null;
      this._syncNextAt = 0;
      this._syncLoad({ quiet: true }).finally(() => this._render());
    }, delay);
  },
  _syncPollStop() {
    if (this._syncNextTimer) clearTimeout(this._syncNextTimer);
    this._syncNextTimer = null;
    this._syncNextAt = 0;
    if (this._syncTimer) clearInterval(this._syncTimer);
    this._syncTimer = null;
    this._syncPollMs = 0;
  },
  async _syncPollTick() {
    if (document.visibilityState !== "visible" || !this._syncPollMs) return;
    await this._syncLoad({ quiet: true });
  },
  // Runs after every render: loads the status lazily, keeps the timer in line and resets closed views.
  _syncAfterRender() {
    const sync = this._syncData();
    if (!["sync", "sync-setup"].includes(this._modal)) {
      sync.view = "status";
      sync.review = null;
      sync.confirmDelete = "";
    }
    if (this._modal !== "sync-setup") sync.setup = null;
    if (this._modal !== "sync-wizard") sync.wizard = null;
    // A closed dialog never keeps a typed password.
    if (!["sync", "sync-info", "sync-wizard"].includes(this._modal)) {
      sync.bring.password = "";
      sync.bring.reveal = false;
      sync.bring.confirm = false;
    }
    if (
      this._syncCaps().supported &&
      !sync.requested &&
      ["shopping", "dashboard"].includes(this._view)
    )
      this._syncLoad({ quiet: true });
    this._syncPollSchedule();
    this._syncNextRunSchedule();
  },

  _syncModalHtml() {
    if (!["sync", "sync-setup", "sync-info", "sync-wizard"].includes(this._modal)) return "";
    const closing = `<button class="icon-btn modal-close" data-action="close-modal" title="${esc(this.t("close"))}" aria-label="${esc(this.t("close"))}">${icon("close")}</button>`;
    let content,
      size = "";
    if (this._modal === "sync-info") content = this._syncInfoHtml();
    else if (this._modal === "sync-wizard") content = this._bwHtml();
    else if (this._modal === "sync-setup") {
      size = "large";
      content = this._syncSetupHtml();
    } else content = this._syncSyncHtml();
    const title = /id="sync-title">(.*?)<\/h2>/s.exec(content)?.[1] || "";
    return `<div class="modal-backdrop" data-action="backdrop"><div class="modal sync-modal ${size}" role="dialog" aria-modal="true" aria-labelledby="sync-title" tabindex="-1">${closing}<div class="modal-bar-title" aria-hidden="true">${title}</div>${content}</div></div>`;
  },
  _syncLead(title, text) {
    return `<div class="editor-lead"><div><div class="eyebrow">MEALIE ATELIER / ${esc(this.t("shopping").toUpperCase())}</div><h2 id="sync-title">${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ""}</div></div>`;
  },
  _syncInfoHtml() {
    const caps = this._syncCaps();
    const envBroken = caps.bringSetup && caps.bringEnv && caps.bringState !== "connected";
    return `<div class="modal-content sync-panel">${this._syncLead(this.t("syncTitle"))}<section class="editor-card"><p class="sync-explain" role="status">${icon("leaf", 16)} ${esc(this.t(envBroken ? "bwSessionExpiredEnv" : "syncStandaloneExplain"))}</p></section>${this._syncBringHtml(this._syncCaps())}</div>`;
  },
  // Web app only: why the connection is not available to this user, and what is stored.
  _syncBringHtml(caps) {
    if (!caps.bringSetup) return "";
    const note = this._bwCanConnect()
      ? ""
      : this.t(caps.readOnly ? "syncReadOnly" : "syncBringAdminOnly");
    // With env credentials no administrator connects anything, so the "after an administrator connects" text is wrong.
    return `<section class="editor-card sync-bring"><h3>${esc(this.t("syncBringTitle"))}</h3>${note ? `<p class="sync-muted" role="note">${esc(note)}</p>` : ""}${caps.readOnly || caps.bringEnv ? "" : `<p class="sync-muted">${esc(this.t("syncBringPrivacy"))}</p>`}</section>`;
  },
  _syncBringHandleInput(el) {
    const type = el.dataset?.input || "";
    if (!type.startsWith("sync-bring-")) return false;
    const bring = this._syncData().bring;
    // No re-render while typing: a password manager can fill both fields in one go.
    if (type === "sync-bring-email") bring.email = String(el.value);
    else if (type === "sync-bring-password") bring.password = String(el.value);
    return true;
  },
  // The confirmation renders below the buttons, often past the dialog's fold: scroll it into view.
  _syncRevealConfirm() {
    const reveal = () =>
      this.shadowRoot?.querySelector?.(".bw-confirm")?.scrollIntoView?.({ block: "nearest" });
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(reveal);
    else reveal();
  },
  async _syncBringConnect() {
    const sync = this._syncData();
    const bring = sync.bring;
    if (bring.busy || !this._bwCanConnect()) return;
    const caps = this._syncCaps();
    const email = (bring.email || (caps.bringState === "reauth" ? caps.bringEmail : "")).trim();
    if (!email || !bring.password) {
      bring.error = this.t("errBringCredentials");
      bring.errorKind = "credentials";
      this._render();
      this._focusAfterRender(() =>
        this.shadowRoot?.querySelector?.(
          `[data-input="sync-bring-${email ? "password" : "email"}"]`,
        ),
      );
      return;
    }
    if (!BRING_EMAIL_PATTERN.test(email)) {
      bring.error = this.t("errBringEmailInvalid");
      bring.errorKind = "credentials";
      this._render();
      this._focusAfterRender(() =>
        this.shadowRoot?.querySelector?.('[data-input="sync-bring-email"]'),
      );
      return;
    }
    bring.busy = true;
    bring.error = "";
    bring.errorKind = "";
    this._render();
    const wizard = this._modal === "sync-wizard" ? sync.wizard : null;
    let signedIn = false;
    try {
      await this._ws("bring_connect", { email, password: bring.password });
      signedIn = true;
      this._status = await this._ws("status");
      bring.email = "";
      sync.requested = false;
      sync.state = null;
      sync.raw = "";
      sync.error = "";
      // A signed-in account must not keep the failure line of the run that expired it.
      sync.result = "";
      sync.resultIcon = "";
      sync.resultQuiet = false;
      if (!wizard) this._modal = "sync";
    } catch (err) {
      bring.error = this._errorText(err);
      bring.errorKind =
        BRING_TRANSIENT_CODES.includes(err?.code) || this._isNetworkFailure(err)
          ? "transient"
          : BRING_CREDENTIAL_CODES.includes(err?.code)
            ? "credentials"
            : "other";
      this._syncRefetchStatus(err);
    }
    // The password stays in memory only while Bring! itself is unreachable or busy, so a retry
    // needs no typing. It is never stored, and it is dropped on success, on a wrong password and
    // when the dialog closes.
    if (bring.errorKind !== "transient") {
      bring.password = "";
      bring.reveal = false;
    }
    bring.busy = false;
    if (wizard && signedIn && sync.wizard === wizard) {
      // The lists of the account that was connected before are not the new account's lists.
      wizard.listsState = "idle";
      wizard.lists = [];
      // Rules that are still saved continue with the new connection: the wizard would only walk
      // through creating a second rule, so the dialog shows them instead.
      let saved = false;
      try {
        const state = await this._ws("sync_state");
        sync.state = state;
        sync.raw = JSON.stringify(state || {});
        saved = asArray(state?.rules).length > 0;
      } catch {
        /* Without a status the wizard continues as for a first connection. */
      }
      if (saved && sync.wizard === wizard) {
        sync.wizard = null;
        this._modal = "sync";
        sync.result = this.t("syncRulesContinue");
        sync.resultQuiet = false;
        sync.resultIcon = "";
        this._render();
        return;
      }
      this._bwGo(2);
      await this._syncLoad({ quiet: true });
      return;
    }
    this._render();
    if (!signedIn) {
      this._focusAfterRender(() =>
        this.shadowRoot?.querySelector?.(
          bring.errorKind === "transient"
            ? '[data-action="sync-bw-login-retry"]'
            : '[data-input="sync-bring-password"]',
        ),
      );
    }
    if (this._modal === "sync" && this._syncCaps().supported) await this._syncLoad();
  },
  async _syncBringDisconnect() {
    const sync = this._syncData();
    const bring = sync.bring;
    if (bring.busy) return;
    bring.busy = true;
    bring.error = "";
    try {
      await this._ws("bring_disconnect");
      this._status = await this._ws("status");
      sync.requested = false;
      sync.state = null;
      sync.raw = "";
      sync.error = "";
      this._modal = null;
      this._flash(this.t("bwDisconnected"));
    } catch (err) {
      bring.error = this._errorText(err);
      bring.errorKind = "other";
      this._syncRefetchStatus(err);
    }
    bring.confirm = false;
    bring.busy = false;
    this._render();
  },

  // The web app has no Home Assistant user, so it talks about the account.
  _syncNeedsWriteText(caps) {
    if (caps.readOnly) return this.t("syncReadOnly");
    return this.t(caps.bringSetup ? "syncNeedsWriteWeb" : "syncNeedsWrite");
  },
  _syncSyncHtml() {
    const sync = this._syncData();
    const caps = this._syncCaps();
    if (sync.view === "review") return this._syncReviewHtml();
    const rules = this._syncRules();
    // The bridge sends the audit oldest first; the newest run is shown on top.
    const audit = asArray(sync.state?.audit).slice().reverse().slice(0, 20);
    // A calm success is only announced to screen readers; the rule card shows the last run.
    const live = sync.result
      ? sync.resultQuiet
        ? `<p class="sync-sr">${esc(sync.result)}</p>`
        : `<p class="sync-result">${sync.resultIcon || icon("check", 15)} ${esc(sync.result)}</p>`
      : "";
    // The account card already tells what to fix in the server's .env, so no "no rule yet" card repeats it.
    const body = rules.length
      ? rules.map((rule) => this._syncRuleHtml(rule, caps)).join("")
      : this._syncEnvInstructionShown(caps)
        ? ""
        : `<section class="editor-card"><div class="notice">${icon("cart")} ${esc(sync.loadFailed ? this.t("syncLoadFailed") : sync.state ? this.t(!caps.admin || !caps.write ? "syncNoRulesReadOnly" : caps.bringSetup ? "bwNoRules" : "syncNoRules") : this.t("loading"))}</div></section>`;
    return `<div class="modal-content sync-panel">${this._syncLead(this.t("syncTitle"))}
      ${sync.error ? `<div class="notice error" role="alert">${icon("bolt", 16)} <span>${esc(sync.error)}</span></div>` : ""}
      ${rules.map((rule) => this._syncGoneHtml(rule, caps)).join("")}
      <div class="sync-live" role="status" aria-live="polite">${live}</div>
      ${!caps.write ? `<p class="notice sync-needs-write" role="note">${icon("leaf", 16)} ${esc(this._syncNeedsWriteText(caps))}</p>` : ""}
      ${this._bwAccountHtml(caps)}
      ${body}
      ${caps.admin && rules.length >= MAX_SYNC_RULES ? `<p class="notice" role="note">${icon("leaf", 16)} ${esc(this.t("errSyncTooManyRules"))}</p>` : ""}
      ${caps.admin && rules.length < MAX_SYNC_RULES ? this._syncAddRuleHtml(caps) : ""}
      ${audit.length ? `<section class="editor-card sync-audit"><h3>${esc(this.t("syncAuditTitle"))}</h3><ul class="sync-list">${audit.map((a) => `<li>${this._syncOutcomeIcon(a.outcome)} ${esc(this._syncAuditLine(a, rules))}</li>`).join("")}</ul></section>` : ""}</div>`;
  },
  // True when the account card carries the .env instruction (env credentials refused, admin who can act on it).
  _syncEnvInstructionShown(caps) {
    return Boolean(
      caps.bringSetup && caps.bringEnv && caps.bringState === "reauth" && this._bwCanConnect(),
    );
  },
  // With env credentials and no connected account only the server's .env can fix the sign-in: Add stays, disabled.
  _syncAddRuleHtml(caps) {
    const envBlocked = caps.bringSetup && caps.bringEnv && caps.bringState !== "connected";
    const label = `${icon("plus", 14)} ${esc(this.t("syncAddRule"))}`;
    if (envBlocked && this._syncEnvInstructionShown(caps))
      return `<div class="form-actions"><button class="btn primary" data-action="sync-bw-open" data-value="" disabled aria-describedby="bw-account-text">${label}</button></div>`;
    if (envBlocked)
      return `<div class="form-actions"><button class="btn primary" data-action="sync-bw-open" data-value="" disabled aria-describedby="sync-add-hint">${label}</button></div><p class="sync-muted" id="sync-add-hint" role="note">${esc(this.t(caps.admin ? "bwSessionExpiredEnv" : "bwSessionExpiredEnvAskAdmin"))}</p>`;
    return `<div class="form-actions"><button class="btn primary" data-action="${caps.bringSetup ? "sync-bw-open" : "sync-setup-open"}" data-value="">${label}</button></div>`;
  },
  // With several rules a history line names the rule it belongs to.
  _syncAuditLine(entry, rules) {
    const text = this._syncAuditText(entry);
    const rule = rules.length > 1 ? rules.find((r) => r.id === entry.rule_id) : null;
    return rule ? `${this._syncRuleLabel(rule)} · ${text}` : text;
  },
  // Audit entries from before the rule was retargeted belong to the old list and are ignored.
  _syncLastHealthyAudit(ruleId, retargetedAt = "") {
    const healthy = ["sent", "nothing_to_send", "reconciled"];
    const since = Date.parse(retargetedAt || "");
    const current = (entry) => !Number.isFinite(since) || !(Date.parse(entry.at) < since);
    const entries = asArray(this._syncData().state?.audit)
      .filter(
        (entry) =>
          entry.rule_id === ruleId && entry.at && healthy.includes(entry.outcome) && current(entry),
      )
      .sort((x, y) => String(x.at).localeCompare(String(y.at)));
    const entry = entries.at(-1);
    return entry ? { at: entry.at, outcome: entry.outcome, count: entry.count || 0 } : null;
  },
  // Bring! says the list is gone (not that it did not answer, which passes by itself).
  _syncBringGone(rule, caps = this._syncCaps()) {
    const destination = rule.destination || {};
    return caps.bringSetup && destination.available === false && destination.reason === "missing";
  },
  // Nothing pending is not "0 items remain open": the count sentence is skipped then.
  _syncDestinationUnavailableText(open, destination) {
    return open
      ? this.tp("syncErrorDestinationUnavailable", open, { destination })
      : this.t("syncErrorDestinationUnavailableNone", { destination });
  },
  // The one place that says a Bring! list is gone, with the way out right in it.
  _syncGoneHtml(rule, caps) {
    if (!this._syncBringGone(rule, caps)) return "";
    const destination = rule.destination || {};
    const name = this._syncRuleDestName(rule) || this.t("syncOutcomeDestinationMissingBring");
    const pick =
      caps.admin && this._bwCanConnect()
        ? `<button type="button" class="btn tiny primary" data-action="sync-bw-pick-list" data-value="${esc(rule.id)}">${icon("edit", 14)} ${esc(this.t("bwPickList"))}</button>`
        : "";
    // With several rules the banners would read the same, so each one names its rule.
    const prefix =
      this._syncRules().length > 1 ? `<strong>${esc(this._syncRuleLabel(rule))}</strong>: ` : "";
    return `<p class="notice error bw-error" role="alert">${icon("bolt", 16)} <span>${prefix}${esc(this.t("bwListGone", { destination: name }))}</span>${pick}</p>`;
  },
  // True when the rule's name is generated from its route. The bridge flags this with auto_name; a
  // rule saved before that flag counts as auto when its name equals what the old default generator
  // produced for the stored source and destination.
  _syncRuleAuto(rule, destination, destName) {
    if (typeof rule.auto_name === "boolean") return rule.auto_name;
    const prefix = `${rule.source_list_name} → `;
    const name = String(rule.name || "");
    const plain = (v) =>
      String(v)
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]/gu, "");
    // A name in either language of the built-in list ("Shopping list" or "Einkaufsliste").
    const builtIn =
      String(destination?.platform) === "shopping_list" &&
      name.startsWith(prefix) &&
      SHOPPING_LIST_NAMES.includes(plain(name.slice(prefix.length)));
    if (builtIn) return true;
    return [destination?.name, rule.destination_name, destName]
      .filter(Boolean)
      .some((n) => name === `${prefix}${n}`.slice(0, 60) || name === `${prefix}${n}`);
  },
  // An auto-named rule is titled from the current source and destination in the UI language.
  _syncRuleTitle(rule, destination, destName) {
    if (!destName) return rule.name;
    return this._syncRuleAuto(rule, destination, destName)
      ? `${rule.source_list_name} → ${destName}`
      : rule.name;
  },
  // Route line "source → destination (platform)". When the rule is already named after the route
  // only the platform that the title does not show is kept.
  _syncRouteHtml(rule, destination, destName) {
    // The web app only ever sends to Bring!, so naming the platform on every card adds nothing.
    const platform =
      !this._syncCaps().bringSetup &&
      destination.platform &&
      this._syncDestinationLabel(destName, destination.platform) !== destName
        ? this._syncPlatformLabel(destination.platform)
        : "";
    // Without a known destination name the title (the stored rule name) is all there is.
    if (!destName) return "";
    const route = `${rule.source_list_name} → ${destName}`;
    const plain = (v) =>
      String(v)
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]/gu, "");
    if (plain(this._syncRuleTitle(rule, destination, destName)) === plain(route))
      return platform ? `<p class="sync-route">${esc(platform)}</p>` : "";
    // The same notation as the destination picker: "name · platform".
    const label = platform ? this._syncDestinationLabel(destName, destination.platform) : destName;
    return `<p class="sync-route">${esc(`${rule.source_list_name} → ${label}`)}</p>`;
  },
  _syncRuleHtml(rule, caps) {
    const sync = this._syncData();
    const counts = rule.counts || {};
    const issues = this._syncIssues(rule);
    const destination = rule.destination || {};
    const destName = this._syncRuleDestName(rule);
    const mode = rule.mode === "move" ? "Move" : "Copy";
    const state = !rule.activated ? "NotActivated" : rule.paused ? "Paused" : "Active";
    const stateIcon = state === "Active" ? icon("check", 15) : icon("clock", 15);
    // The same source as the account row: a rule without a current run still shows its last healthy one.
    const last = rule.last_run || this._syncLastHealthyAudit(rule.id, rule.retargeted_at);
    const open =
      this._syncWaiting(rule) + (counts.failed || 0) + (counts.needs_reconciliation || 0);
    const id = esc(rule.id);
    const write = (action, label, extra = "") =>
      `<button class="btn tiny ${extra}" data-action="${action}" data-value="${id}"${caps.write ? "" : ' aria-disabled="true"'}>${label}</button>`;
    // Bring! answering nothing is not the same as a deleted list: the first keeps the advice to wait.
    // A deleted list is announced once, at the top of the dialog, together with its way out.
    const bringGone = this._syncBringGone(rule, caps);
    const bringAuth =
      caps.bringSetup &&
      !bringGone &&
      (destination.reason === "auth" || last?.outcome === "destination_auth");
    const bringUnreachable =
      caps.bringSetup &&
      !bringGone &&
      !bringAuth &&
      (destination.reason === "unreachable" || last?.outcome === "destination_unavailable");
    // The Mealie list this rule reads from was deleted: nothing can run until the rule is edited or removed.
    const sourceMissing =
      rule.source_missing === true ||
      last?.outcome === "source_missing" ||
      this._syncSourceGone(rule);
    // The destination list was removed from Home Assistant: the same dead end, announced once with its way out.
    const destinationMissing = !bringGone && last?.outcome === "destination_missing";
    // A rule that cannot run offers Edit first, and its notice already states the status.
    const stuck = sourceMissing || destinationMissing;
    // Without write access there is no Edit or Delete button, so the notice must not tell to use them.
    const locked = caps.readOnly || !caps.write;
    const problems = [
      sourceMissing ? this.t(locked ? "errSyncSourceGoneReadOnly" : "errSyncSourceGone") : "",
      destinationMissing
        ? [
            [destName, this.t("syncOutcomeDestinationMissing")].filter(Boolean).join(": "),
            this.t(locked ? "syncDestinationMissingHintReadOnly" : "syncDestinationMissingHint"),
          ].join(". ")
        : "",
      bringAuth
        ? this.t(
            caps.bringEnv
              ? caps.admin
                ? "bwSessionExpiredEnv"
                : "bwSessionExpiredEnvAskAdmin"
              : caps.admin
                ? "bwSessionExpired"
                : "bwSessionExpiredAskAdmin",
          )
        : bringUnreachable
          ? open
            ? this.tp("bwUnreachable", open, { count: open })
            : this.t("bwUnreachableNone")
          : !caps.bringSetup && !destinationMissing && destination.available === false
            ? this._syncDestinationUnavailableText(
                open,
                destName || this._syncPlatformLabel(destination.platform) || rule.name,
              )
            : "",
      last?.outcome === "source_unavailable" ? this.t("syncErrorSourceUnavailable") : "",
    ].filter(Boolean);
    const actions = [
      !rule.activated && caps.admin
        ? `<button class="btn tiny primary" data-action="sync-first-batch" data-value="${id}">${icon("arrow", 14)} ${esc(this._syncBringT("syncFirstBatch"))}</button>`
        : "",
      // The way out of a deleted list lives in the banner at the top, not repeated here.
      rule.activated && !bringGone && !stuck
        ? write("sync-run", `${icon("refresh", 14)} ${esc(this.t("syncRunNow"))}`, "primary")
        : "",
      rule.activated && !stuck
        ? write(
            rule.paused ? "sync-resume" : "sync-pause",
            esc(this.t(rule.paused ? "syncResume" : "syncPause")),
          )
        : "",
      counts.failed > 0
        ? write("sync-retry", `${icon("refresh", 14)} ${esc(this.t("syncRetryFailed"))}`)
        : "",
      issues > 0 || this._syncWaiting(rule) > 0
        ? `<button class="btn tiny" data-action="sync-review" data-value="${id}">${esc(this.t("syncReview"))}</button>`
        : "",
      caps.admin
        ? `<button class="btn tiny${stuck ? " primary" : ""}" data-action="sync-setup-open" data-value="${id}">${icon("edit", 14)} ${esc(this.t("edit"))}</button>`
        : "",
      caps.admin
        ? `<button class="btn tiny danger" data-action="sync-delete" data-value="${id}">${esc(this.t("syncDelete"))}</button>`
        : "",
    ].join("");
    const sending = sync.sending === rule.id;
    const confirm =
      sync.confirmDelete === rule.id
        ? `<div class="notice bw-confirm" role="alert"><span>${esc(this._syncBringT("syncDeleteConfirm"))}</span><div class="form-actions bw-nav"><button class="btn tiny ghost" data-action="sync-delete-cancel">${esc(this.t("syncCancel"))}</button><button class="btn tiny danger" data-action="sync-delete-confirm" data-value="${id}">${esc(this.t("syncDelete"))}</button></div></div>`
        : "";
    return `<section class="editor-card sync-rule" aria-labelledby="sync-rule-${id}" aria-busy="${sending ? "true" : "false"}">
      <h3 id="sync-rule-${id}">${esc(this._syncRuleTitle(rule, destination, destName))}</h3>
${this._syncRouteHtml(rule, destination, destName)}
      <dl class="bw-facts sync-facts">${[
        [
          this.t("bwFactMode"),
          `${esc(this.t(`syncMode${mode}`))} <small class="sync-muted">${esc(this._syncBringT(`syncMode${mode}Hint`))}</small>`,
        ],
        rule.quantity_in_description === true
          ? [this.t("syncQuantityInDescription"), esc(this.t("syncYes"))]
          : null,
        // A notice that already says what is wrong replaces the status and the matching last run.
        stuck && !sending
          ? null
          : [
              this.t("syncFactStatus"),
              sending
                ? `${icon("refresh", 15)} ${esc(this.t("syncSending"))}`
                : bringGone
                  ? `${icon("bolt", 15)} ${esc(this.t("bwStatusListGone"))}`
                  : sourceMissing
                    ? `${icon("bolt", 15)} ${esc(this.t("syncOutcomeSourceMissing"))}`
                    : `${stateIcon} ${esc(this._syncBringT(`syncState${state}`))}`,
            ],
        [
          this.t("bwFactPending"),
          esc(
            this._syncWaiting(rule)
              ? this.tp("syncPending", this._syncWaiting(rule))
              : this._syncNextRunAhead(rule)
                ? this.t("syncChecking")
                : this.t("syncPendingNone"),
          ),
        ],
        stuck && ["source_missing", "destination_missing"].includes(last?.outcome)
          ? null
          : [
              this._syncBringT("syncFactLastRun"),
              last
                ? `${this._syncOutcomeIcon(last.outcome, counts)} ${esc(this.t("syncLastRunValue", { time: this._syncRelative(last.at), result: this._syncOutcomeText(last.outcome, counts) }))}`
                : esc(this._syncBringT("syncNeverRun")),
            ],
      ]
        .filter(Boolean)
        .map(
          ([label, value]) => `<div class="bw-row"><dt>${esc(label)}</dt><dd>${value}</dd></div>`,
        )
        .join("")}</dl>
      <div class="form-actions sync-actions">${sending ? "" : actions}</div>
      ${problems.map((p) => `<p class="notice error bw-error" role="alert">${icon("bolt", 16)} <span>${esc(p)}</span></p>`).join("")}
      ${counts.needs_reconciliation > 0 ? `<p class="notice" role="status">${icon("clock", 16)} <span>${esc(this._syncBringTp("syncReconcileHint", counts.needs_reconciliation))}</span></p>` : ""}
      ${issues > 0 ? `<p class="sync-issues">${icon("bolt", 15)} ${esc(this.t("syncBadgeIssues", { count: issues }))}</p>` : ""}
      ${confirm}</section>`;
  },

  _syncReviewHtml() {
    const sync = this._syncData();
    const caps = this._syncCaps();
    const review = sync.review || { records: [], loading: true };
    const problem = ["failed", "needs_reconciliation", "changed_after_send", "removed_after_send"];
    const waiting = ["pending", "sending"];
    const records = asArray(review.records);
    const group = (title, states) => {
      const rows = records.filter((r) => states.includes(r.state));
      if (!rows.length) return "";
      return `<section class="editor-card"><h3>${esc(title)}</h3><ul class="sync-list">${rows.map((r) => this._syncRecordHtml(r, review.ruleId, caps)).join("")}</ul></section>`;
    };
    const parts = [
      group(this.t("syncReviewProblems"), problem),
      group(this.t("syncOutboxTitle"), waiting),
    ].join("");
    const reviewRule = this._syncRules().find((r) => r.id === review.ruleId);
    return `<div class="modal-content sync-panel">${this._syncLead(this.t("syncReviewTitle"), reviewRule ? this._syncRuleLabel(reviewRule) : "")}
      ${sync.error ? `<div class="notice error" role="alert">${icon("bolt", 16)} <span>${esc(sync.error)}</span></div>` : ""}
      ${!caps.write ? `<p class="notice sync-needs-write" role="note">${icon("leaf", 16)} ${esc(this._syncNeedsWriteText(caps))}</p>` : ""}
      <div class="sync-live" role="status" aria-live="polite" aria-busy="${review.loading ? "true" : "false"}">${review.loading ? esc(this.t("loading")) : ""}</div>
      ${parts || (review.loading ? "" : `<section class="editor-card"><div class="notice">${icon("check", 16)} ${esc(this.t("syncReviewEmpty"))}</div></section>`)}
      <div class="form-actions"><button class="btn sync-back" data-action="sync-review-close">${icon("chevron", 14)} ${esc(this.t("syncReviewClose"))}</button></div></div>`;
  },
  _syncRecordHtml(record, ruleId, caps) {
    const resolvable = [
      "changed_after_send",
      "removed_after_send",
      "needs_reconciliation",
    ].includes(record.state);
    const key = esc(record.key);
    const error = record.last_error
      ? this._syncBringT(`syncLastError_${record.last_error}`) ===
        `syncLastError_${record.last_error}`
        ? ""
        : this._syncBringT(`syncLastError_${record.last_error}`)
      : "";
    // A removed item cannot be sent again, so its row only offers Dismiss. Each button names its item.
    const button = (action, label) =>
      `<button class="btn tiny" data-action="${action}" data-value="${key}" data-rule="${esc(ruleId)}" aria-label="${esc(`${label}: ${record.title}`)}" title="${esc(`${label}: ${record.title}`)}"${caps.write ? "" : ' aria-disabled="true"'}>${esc(label)}</button>`;
    // After a change in Mealie the bridge may report the current title: show old → new.
    const current = String(record.current_title ?? "").trim();
    const shown =
      record.state === "changed_after_send" && current && current !== record.title
        ? `${record.title} → ${current}`
        : record.title;
    return `<li class="sync-record"><div><strong>${esc(shown)}</strong>${record.description ? ` <span class="sync-muted">${esc(record.description)}</span>` : ""}<br><span class="sync-record-state">${icon(["pending", "sending", "needs_reconciliation"].includes(record.state) ? "clock" : "bolt", 14)} ${esc(this.t(`syncRecordState_${record.state}`))}</span>${error ? ` <span class="sync-muted">${esc(error)}</span>` : ""}</div>${resolvable ? `<div class="sync-record-actions">${button("sync-dismiss", this.t("syncDismiss"))}${record.state === "removed_after_send" ? "" : button("sync-resend", this.t("syncResend"))}</div>` : ""}</li>`;
  },

  // The generated route name shown as the placeholder while the name field is empty.
  _syncRouteName(draft) {
    const lists = asArray(this._data.shopping?.lists);
    const source = lists.find((l) => String(l.id) === draft.source_list_id);
    const destination = draft.destinations.find((e) => e.entity_id === draft.destination_entity_id);
    return (
      destination
        ? `${source?.name || ""} → ${this._syncDestinationName(destination.name, destination.platform)}`
        : source?.name || ""
    ).slice(0, 60);
  },
  _syncDraftRequest(draft) {
    const name = String(draft.name || "").trim();
    return {
      // An empty name field means the name follows the route: the key is left out and the bridge
      // generates and keeps regenerating it.
      ...(name ? { name: name.slice(0, 60) } : {}),
      source_list_id: draft.source_list_id,
      destination_entity_id: draft.destination_entity_id,
      mode: draft.mode,
      triggers: { after_atelier_add: draft.after_atelier_add, watch: draft.watch },
      debounce_seconds: Number(draft.debounce_seconds),
      poll_interval_seconds: (Number(draft.poll_minutes) || 2) * 60,
      duplicate_policy: draft.duplicate_policy,
      quantity_in_description: draft.quantity_in_description === true,
    };
  },
  _syncDraftErrors(draft) {
    const errors = {};
    const whole = (value, min, max) =>
      /^\d+$/.test(String(value).trim()) && Number(value) >= min && Number(value) <= max;
    if (!whole(draft.debounce_seconds, 5, 600)) errors.debounce = { min: 5, max: 600 };
    // The poll interval only applies while watching, and its field is hidden otherwise.
    if (draft.watch && !whole(draft.poll_minutes, 1, 60)) errors.poll = { min: 1, max: 60 };
    // A rule whose source list was deleted keeps the stale id until a free list is chosen.
    if (!asArray(draft.free).some((l) => String(l.id) === String(draft.source_list_id)))
      errors.source = true;
    return errors;
  },
  // With firstBatch the dialog is the review of a rule that was saved without sending: the preview runs on its own.
  async _syncSetupOpen(ruleId, { firstBatch = false } = {}) {
    const sync = this._syncData();
    const rule = this._syncRules().find((r) => r.id === ruleId);
    const lists = asArray(this._data.shopping?.lists);
    const used = this._syncRules()
      .filter((r) => r.id !== ruleId)
      .map((r) => r.source_list_id);
    const free = lists.filter((l) => !used.includes(String(l.id)));
    sync.setup = {
      rule_id: rule?.id || "",
      firstBatch: firstBatch && !!rule && rule.activated !== true,
      expected_revision: rule?.revision,
      activated: rule?.activated === true,
      // An auto-named rule starts with an empty field, so saving keeps its name generated.
      name: rule
        ? this._syncRuleAuto(rule, rule.destination || {}, this._syncRuleDestName(rule))
          ? ""
          : String(rule.name || "")
        : "",
      source_list_id: rule?.source_list_id || String(free[0]?.id || ""),
      destination_entity_id: rule?.destination_entity_id || "",
      mode: rule?.mode || "copy",
      after_atelier_add: rule ? rule.triggers?.after_atelier_add === true : true,
      watch: rule ? rule.triggers?.watch === true : false,
      debounce_seconds: rule?.debounce_seconds ?? 30,
      poll_minutes: Math.round((rule?.poll_interval_seconds ?? 120) / 60),
      duplicate_policy: rule?.duplicate_policy || "skip_exact",
      quantity_in_description: rule?.quantity_in_description === true,
      originalSourceName: rule?.source_list_name || "",
      // Label for a stored destination that is not offered right now (unavailable entity).
      originalDestinationName: rule
        ? this._syncRuleDestName(rule) || this._syncReadableEntityId(rule.destination_entity_id)
        : "",
      // The deleted destination reads "missing" like the rule card, an unavailable one stays "unavailable".
      destinationGone: rule
        ? (rule.last_run || this._syncLastHealthyAudit(rule.id, rule.retargeted_at))?.outcome ===
            "destination_missing" ||
          rule.destination?.reason === "missing" ||
          rule.destination?.exists === false
        : false,
      original: rule
        ? { source: rule.source_list_id, destination: rule.destination_entity_id }
        : null,
      resetConfirmed: false,
      free,
      destinations: [],
      destinationsLoaded: false,
      loadFailed: false,
      preview: null,
      previewError: "",
      previewBusy: false,
      previewSeq: 0,
      saving: false,
      error: "",
    };
    sync.error = "";
    this._modal = "sync-setup";
    this._render();
    try {
      const result = await this._ws("sync_destinations");
      if (sync.setup) sync.setup.destinations = asArray(result?.entities);
    } catch (err) {
      if (sync.setup) {
        sync.setup.error = this._errorText(err);
        sync.setup.loadFailed = true;
      }
    }
    if (sync.setup) sync.setup.destinationsLoaded = true;
    this._render();
    if (sync.setup?.firstBatch && sync.setup.destination_entity_id) await this._syncPreview();
  },
  _syncSetupHtml() {
    const d = this._syncData().setup;
    if (!d) return "";
    const lists = asArray(this._data.shopping?.lists);
    const sourceName = lists.find((l) => String(l.id) === d.source_list_id)?.name || "";
    const destination = d.destinations.find((e) => e.entity_id === d.destination_entity_id);
    const errors = this._syncDraftErrors(d);
    // The web app has no Home Assistant: its destination is the Bring! list.
    const web = this._syncCaps().bringSetup;
    const destinationTitle = this.t(web ? "bwBringTitle" : "syncDestination");
    const changed =
      d.original &&
      (d.original.source !== d.source_list_id ||
        d.original.destination !== d.destination_entity_id);
    const ready = d.source_list_id && d.destination_entity_id && !Object.keys(errors).length;
    const blocked = !ready || (changed && !d.resetConfirmed) || d.saving;
    const lines = asArray(d.preview?.lines);
    const sendCount = lines.filter((l) => ["send", "merge"].includes(l.action)).length;
    const actionLabel = {
      send: "syncActionSend",
      skip_duplicate: "syncActionSkipDuplicate",
      merge: "syncActionMerge",
      skip_empty: "syncActionSkipEmpty",
    };
    const radio = (group, field, value, label, hint) =>
      `<label class="sync-radio-card"><input type="radio" name="sync-${group}" value="${value}" data-input="sync-${group}-${value}" ${d[field] === value ? "checked" : ""}><span><strong>${esc(label)}</strong>${hint ? `<small>${esc(hint)}</small>` : ""}</span></label>`;
    const number = (field, key, labelKey, errorKey) =>
      `<label class="field"><span>${esc(this.t(labelKey))}</span><input type="text" inputmode="numeric" data-input="sync-${key}" value="${esc(d[field])}" ${errors[errorKey] ? `aria-invalid="true" aria-describedby="sync-${key}-error"` : ""}>${errors[errorKey] ? `<span id="sync-${key}-error" class="sync-field-error" role="alert">${esc(this.t("syncInvalidNumber", errors[errorKey]))}</span>` : ""}</label>`;
    const sourceOptions = `${
      d.source_list_id && !d.free.some((l) => String(l.id) === d.source_list_id)
        ? `<option value="" disabled selected>${esc(d.originalSourceName ? this.t("syncSourceMissingOption", { name: d.originalSourceName }) : this.t("selectList"))}</option>`
        : ""
    }${d.free
      .map(
        (l) =>
          `<option value="${esc(l.id)}" ${String(l.id) === d.source_list_id ? "selected" : ""}>${esc(l.name)}</option>`,
      )
      .join("")}`;
    const destinationOptions = d.destinations
      .map((e) => {
        const label = this._syncDestinationLabel(e.name, e.platform);
        const stored = e.entity_id === d.destination_entity_id;
        const off = e.available === false;
        // An unavailable entity can only stay as the stored destination, it cannot be newly picked.
        return `<option value="${esc(e.entity_id)}" ${stored ? "selected" : ""} ${off && !stored ? "disabled" : ""}>${esc(off ? this.t("syncDestinationUnavailableOption", { name: label }) : label)}</option>`;
      })
      .join("");
    // A stored destination that is not offered right now (unavailable todo entity) stays selected,
    // so the rule keeps its target and can be saved unchanged.
    const storedMissing =
      d.destinationsLoaded &&
      d.destination_entity_id &&
      d.original?.destination === d.destination_entity_id &&
      !destination;
    const missingOption = storedMissing
      ? `<option value="${esc(d.destination_entity_id)}" selected>${esc(this.t(d.destinationGone ? "syncDestinationMissingOption" : "syncDestinationUnavailableOption", { name: d.originalDestinationName || this._syncReadableEntityId(d.destination_entity_id) }))}</option>`
      : "";
    const previewMarkup = d.previewBusy
      ? `<p>${esc(this.t("loading"))}</p>`
      : d.previewError
        ? `<div class="notice error" role="alert">${icon("bolt", 16)} <span>${esc(d.previewError)}</span></div>`
        : d.preview
          ? `${lines.length && d.preview.sample?.title ? `<p class="sync-sample">${esc(this.t("syncPreviewSample", { title: d.preview.sample.title }))}</p>` : ""}${
              lines.length
                ? `<p>${esc(this.tp(`${this._syncCaps().bringSetup ? "syncPreviewTotalBring" : "syncPreviewTotal"}${(d.preview.total_candidates ?? lines.length) <= lines.length ? "All" : ""}`, d.preview.total_candidates ?? lines.length, { total: d.preview.total_candidates ?? lines.length, shown: lines.length }))}</p><ul class="sync-list">${lines.map((l) => `<li><div><strong>${esc(String(l.title || "").trim() || this.t("syncItemUntitled"))}</strong>${l.description ? ` <span class="sync-muted">${esc(l.description)}</span>` : ""}</div><div><span class="sync-record-state">${icon(["send", "merge"].includes(l.action) ? "arrow" : "close", 14)} ${esc(this.t(actionLabel[l.action] || "syncActionSend"))}</span></div></li>`).join("")}</ul>`
                : `<div class="notice">${icon("check", 16)} <span>${esc(this.t("syncPreviewEmpty"))}</span></div>`
            }`
          : "";
    // The real count is only known once a preview has run, so until then the label stays neutral.
    const confirmLabel =
      destination && d.preview && !d.previewBusy
        ? sendCount === 0
          ? this.t("save")
          : this.tp("syncConfirmSend", sendCount, {
              source: sourceName,
              destination: this._syncDestinationName(destination.name, destination.platform),
            })
        : this.t("syncConfirmSendNeutral");
    return `<div class="modal-content sync-panel atelier-editor">${this._syncLead(d.firstBatch ? this._syncBringT("syncFirstBatch") : this.t(d.rule_id ? "syncEditRule" : "syncSetup"))}
      ${d.error ? `<div class="notice error" role="alert">${icon("bolt", 16)} <span>${esc(d.error)}</span></div>` : ""}
      <section class="editor-card"><div class="eyebrow">01 / ${esc(this.t("syncSource").toUpperCase())}</div>
        ${
          d.free.length
            ? `<label class="field"><span class="sync-sr">${esc(this.t("syncSource"))}</span><select data-input="sync-source" data-autofocus>${sourceOptions}</select></label>`
            : `<p class="notice" role="status">${icon("cart", 16)} ${esc(this.t(lists.length ? "errSyncSourceTaken" : "addListFirst"))}</p>`
        }
        <label class="field"><span>${esc(this.t("syncRuleName"))}</span><input data-input="sync-name" maxlength="60" value="${esc(d.name)}" placeholder="${esc(this._syncRouteName(d))}"></label></section>
      <section class="editor-card"><div class="eyebrow">02 / ${esc(destinationTitle.toUpperCase())}</div>
        ${
          d.destinationsLoaded && !d.destinations.length && !d.loadFailed
            ? `<p class="notice" role="status">${icon("leaf", 16)} ${esc(this.t("syncNoDestinations"))}</p>`
            : `<label class="field"><span class="sync-sr">${esc(destinationTitle)}</span><select data-input="sync-destination" ${d.destinationsLoaded ? "" : 'aria-busy="true"'}><option value="">${esc(this.t("selectList"))}</option>${missingOption}${destinationOptions}</select></label>${d.loadFailed ? `<p class="sync-muted" role="status">${esc(this._syncBringT("syncDestinationsLoadFailed"))}</p>` : ""}`
        }
        <p class="sync-capability" role="status" aria-live="polite">${destination ? `${icon(destination.supports?.description ? "check" : "close", 15)} ${esc(this.t("syncSupportsNotes", { answer: this.t(destination.supports?.description ? "syncYes" : "syncNo") }))}` : ""}</p>
        ${
          // The web app always sends the quantity as the Bring! specification, so the switch is Bridge only.
          destination && !this._syncCaps().bringSetup
            ? `<label class="editor-check"><input type="checkbox" data-input="sync-quantity-description" aria-describedby="sync-quantity-hint" ${d.quantity_in_description ? "checked" : ""} ${destination.supports?.description ? "" : "disabled"}> ${esc(this.t("syncQuantityInDescription"))}</label>
        <p class="editor-sub" id="sync-quantity-hint">${esc(this.t("syncQuantityInDescriptionHint"))}${destination.supports?.description ? "" : ` ${esc(this.t("syncQuantityNoDescription"))}`}</p>`
            : ""
        }</section>
      <section class="editor-card"><div class="eyebrow">03 / ${esc(this.t("syncStepMode").toUpperCase())}</div>
        <fieldset class="sync-fieldset"><legend class="sync-sr">${esc(this.t("syncStepMode"))}</legend>${radio("mode", "mode", "copy", this.t("syncModeCopy"), this.t("syncModeCopyHint"))}${radio("mode", "mode", "move", this.t("syncModeMove"), this._syncBringT("syncModeMoveHint"))}</fieldset></section>
      <section class="editor-card"><div class="eyebrow">04 / ${esc(this.t("syncStepWhen").toUpperCase())}</div>
        <fieldset class="sync-fieldset"><legend class="sync-sr">${esc(this.t("syncStepWhen"))}</legend>
        <label class="editor-check"><input type="checkbox" data-input="sync-after-add" ${d.after_atelier_add ? "checked" : ""}> ${esc(this.t(web ? "bwAfterAdd" : "syncTriggerAfterAdd"))}</label>
        <label class="editor-check"><input type="checkbox" data-input="sync-watch" ${d.watch ? "checked" : ""}> ${esc(this.t("syncTriggerWatch"))}</label>
        ${d.watch ? `<p class="editor-sub">${esc(this.tp("syncTriggerWatchHint", Number(d.poll_minutes) || 2, { interval: Number(d.poll_minutes) || 2 }))}</p>` : ""}</fieldset>
        <div class="editor-columns">${number("debounce_seconds", "debounce", "syncDebounce", "debounce")}${d.watch ? number("poll_minutes", "poll", "syncPollMinutes", "poll") : ""}</div></section>
      <section class="editor-card"><div class="eyebrow">05 / ${esc(this.t("syncDuplicates").toUpperCase())}</div>
        <fieldset class="sync-fieldset"><legend class="sync-sr">${esc(this.t("syncDuplicates"))}</legend>${radio("duplicates", "duplicate_policy", "skip_exact", this.t("syncDuplicateSkipExact"))}${radio("duplicates", "duplicate_policy", "skip_exact_merge_same_unit", this.t("syncDuplicateMerge"))}${radio("duplicates", "duplicate_policy", "none", this.t("syncDuplicateNone"))}</fieldset></section>
      <section class="editor-card"><div class="eyebrow">06 / ${esc(this.t("syncPreview").toUpperCase())}</div>
        <div class="form-actions"><button class="btn" data-action="sync-preview"${ready ? "" : " disabled"}>${icon("search", 14)} ${esc(this.t("syncPreviewRun"))}</button></div>
        <div class="sync-preview" role="status" aria-live="polite" aria-busy="${d.previewBusy ? "true" : "false"}">${previewMarkup}</div></section>
      <section class="editor-card"><div class="eyebrow">07 / ${esc(this.t("syncStepConfirm").toUpperCase())}</div>
        ${changed ? `<label class="editor-check"><input type="checkbox" data-input="sync-reset" ${d.resetConfirmed ? "checked" : ""}> ${esc(this._syncBringT("syncResetConfirm"))}</label>` : ""}
        <div class="form-actions">${
          d.activated
            ? `<button class="btn primary" data-action="sync-save" data-value="changes"${blocked ? " disabled" : ""}>${icon("check", 14)} ${esc(this.t("syncSaveChanges"))}</button>`
            : `<button class="btn primary" data-action="sync-save" data-value="send"${blocked || !d.preview ? " disabled" : ""}>${icon("arrow", 14)} ${esc(confirmLabel)}</button>${d.preview && !d.previewBusy && sendCount === 0 ? "" : `<button class="btn" data-action="sync-save" data-value="only"${blocked ? " disabled" : ""}>${esc(this.t("syncSaveOnly"))}</button>`}`
        }<button class="btn ghost" data-action="sync-setup-cancel"${d.saving ? " disabled" : ""}>${esc(this.t("syncCancel"))}</button></div></section></div>`;
  },

  // Returns true when the click belonged to the sync workflow.
  async _syncHandleClick(el) {
    const action = el.dataset.action;
    const value = el.dataset.value || "";
    const sync = this._syncData();
    const caps = this._syncCaps();
    if (action === "sync-open") {
      if (!caps.supported && !caps.standalone) return true;
      sync.error = "";
      sync.result = "";
      this._modal = caps.supported ? "sync" : "sync-info";
      this._render();
      // A load that shows a lapsed session also refreshes the status the account card reads.
      if (caps.supported) await this._syncLoad();
      return true;
    }
    if (action.startsWith("sync-bw-")) return caps.bringSetup ? this._bwClick(el) : true;
    if (["sync-bring-disconnect-ask", "sync-bring-disconnect-cancel"].includes(action)) {
      if (caps.bringSetup && caps.admin) {
        sync.bring.confirm = action === "sync-bring-disconnect-ask";
        this._render();
        if (sync.bring.confirm) this._syncRevealConfirm();
      }
      return true;
    }
    if (action === "sync-bring-disconnect") {
      if (caps.bringSetup && caps.admin) await this._syncBringDisconnect();
      return true;
    }
    if (action === "sync-setup-open" || action === "sync-first-batch") {
      if (caps.supported && caps.admin)
        await this._syncSetupOpen(value, { firstBatch: action === "sync-first-batch" });
      return true;
    }
    if (action === "sync-setup-cancel") {
      sync.setup = null;
      this._modal = "sync";
      this._render();
      return true;
    }
    if (action === "sync-preview") {
      await this._syncPreview();
      return true;
    }
    if (action === "sync-save") {
      if (caps.admin) await this._syncSave(value);
      return true;
    }
    if (action === "sync-review-close") {
      sync.view = "status";
      sync.review = null;
      this._render();
      return true;
    }
    if (action === "sync-delete") {
      if (caps.admin) {
        sync.confirmDelete = value;
        this._render();
        this._syncRevealConfirm();
      }
      return true;
    }
    if (action === "sync-delete-cancel") {
      sync.confirmDelete = "";
      this._render();
      return true;
    }
    if (action === "sync-delete-confirm") {
      sync.confirmDelete = "";
      if (caps.admin)
        await this._syncCommand("sync_rule_delete", { rule_id: value }, { reload: true });
      return true;
    }
    if (action === "sync-review") {
      await this._syncReviewOpen(value);
      return true;
    }
    if (["sync-dismiss", "sync-resend"].includes(action)) {
      if (!caps.write) return true;
      await this._syncResolve(
        el.dataset.rule || "",
        value,
        action === "sync-dismiss" ? "dismiss" : "resend",
      );
      return true;
    }
    if (["sync-run", "sync-pause", "sync-resume", "sync-retry"].includes(action)) {
      if (!caps.write) return true;
      const command = action.replace("sync-", "sync_");
      await this._syncCommand(
        command,
        { rule_id: value },
        { reload: true, show: action === "sync-run" || action === "sync-retry" },
      );
      return true;
    }
    return false;
  },
  // One guarded Bridge call; failures surface as an alert, never as a success text.
  async _syncCommand(type, payload, { reload = false, show = false } = {}) {
    const sync = this._syncData();
    if (sync.busy) return null;
    sync.busy = true;
    sync.error = "";
    let result = null;
    try {
      result = await this._ws(type, payload);
      if (show) {
        this._syncShowResult(result, payload?.rule_id);
      } else sync.result = "";
    } catch (err) {
      sync.error = this._errorText(err);
      sync.result = "";
      this._syncRefetchStatus(err);
    }
    sync.busy = false;
    if (reload) {
      sync.loading = false;
      try {
        sync.state = await this._ws("sync_state");
        sync.raw = JSON.stringify(sync.state || {});
        this._syncCheckAuth();
      } catch (err) {
        sync.error = sync.error || this._errorText(err);
      }
    }
    this._render();
    return result;
  },
  // After a permission error the cached grants are stale: ask for the status once.
  _syncRefetchStatus(err) {
    if (!["write_not_permitted", "unauthorized"].includes(err?.code)) return;
    this._ws("status")
      .then((status) => {
        this._status = status;
        this._render();
      })
      .catch(() => {});
  },
  async _syncReviewOpen(ruleId) {
    const sync = this._syncData();
    sync.view = "review";
    sync.error = "";
    sync.review = { ruleId, records: [], loading: true };
    this._render();
    try {
      const result = await this._ws("sync_records", {
        rule_id: ruleId,
        states: [
          "failed",
          "needs_reconciliation",
          "changed_after_send",
          "removed_after_send",
          "pending",
          "sending",
        ],
        limit: 200,
      });
      if (sync.review?.ruleId === ruleId)
        sync.review = { ruleId, records: asArray(result?.records), loading: false };
    } catch (err) {
      sync.error = this._errorText(err);
      if (sync.review) sync.review.loading = false;
    }
    this._render();
  },
  async _syncResolve(ruleId, recordKey, action) {
    const sync = this._syncData();
    if (!ruleId || sync.busy) return;
    sync.busy = true;
    sync.error = "";
    let failure = "";
    try {
      await this._ws("sync_resolve", { rule_id: ruleId, record_key: recordKey, action });
    } catch (err) {
      // The bridge answers a resend of a removed or ticked off item with a rule-level code:
      // the texts for that item name the item, not the Mealie list.
      const itemKey =
        action === "resend"
          ? { sync_source_gone: "errSyncItemGone", sync_source_checked: "errSyncItemChecked" }[
              err?.code
            ]
          : "";
      failure = itemKey ? this.t(itemKey) : this._errorText(err);
      this._syncRefetchStatus(err);
    }
    sync.busy = false;
    await this._syncReviewOpen(ruleId);
    // The refetch clears the error, so the failure of this action is put back afterwards.
    if (failure) {
      sync.error = failure;
      this._render();
    }
    try {
      sync.state = await this._ws("sync_state");
      sync.raw = JSON.stringify(sync.state || {});
      this._render();
      this._syncCheckAuth();
    } catch {
      /* The review list is already fresh; the next poll refreshes the status. */
    }
  },
  async _syncPreview() {
    const d = this._syncData().setup;
    if (!d || d.previewBusy) return;
    if (Object.keys(this._syncDraftErrors(d)).length) {
      this._render();
      return;
    }
    d.previewBusy = true;
    d.error = "";
    d.previewError = "";
    const seq = ++d.previewSeq;
    this._render();
    try {
      const preview = await this._ws("sync_preview", { rule: this._syncDraftRequest(d) });
      if (seq === d.previewSeq) d.preview = preview;
    } catch (err) {
      if (seq === d.previewSeq) d.previewError = this._errorText(err);
    }
    if (seq === d.previewSeq) d.previewBusy = false;
    this._render();
  },
  // Save the rule first; only the explicit "send" path asks the Bridge to send the first batch.
  async _syncSave(kind) {
    const sync = this._syncData();
    const d = sync.setup;
    if (!d || d.saving) return;
    const changed =
      d.original &&
      (d.original.source !== d.source_list_id ||
        d.original.destination !== d.destination_entity_id);
    if (Object.keys(this._syncDraftErrors(d)).length) {
      d.error = this.t("syncFixNumbers");
      this._render();
      return;
    }
    if (
      !d.source_list_id ||
      !d.destination_entity_id ||
      (changed && !d.resetConfirmed) ||
      (kind === "send" && !d.preview)
    )
      return;
    d.saving = true;
    d.error = "";
    this._render();
    let rule;
    try {
      const saved = await this._ws("sync_rule_save", {
        rule: this._syncDraftRequest(d),
        ...(d.rule_id ? { rule_id: d.rule_id, expected_revision: d.expected_revision } : {}),
        ...(changed ? { reset_records: true } : {}),
      });
      rule = saved?.rule;
    } catch (err) {
      d.saving = false;
      d.error = this._errorText(err);
      this._syncRefetchStatus(err);
      this._render();
      return;
    }
    sync.setup = null;
    sync.error = "";
    sync.result = "";
    if (this._modal === "sync-setup") this._modal = "sync";
    if (kind === "send" && rule?.id) {
      // A long send must not look like a frozen form: show the status view with the rule busy right away.
      sync.sending = rule.id;
      const rules = asArray(sync.state?.rules);
      if (sync.state && !rules.some((r) => r.id === rule.id))
        sync.state = { ...sync.state, rules: [...rules, { counts: {}, ...rule }] };
      this._render();
      try {
        const result = await this._ws("sync_run", { rule_id: rule.id, confirm_first_batch: true });
        this._syncShowResult(result, rule.id);
      } catch (err) {
        sync.error = this._errorText(err);
        this._syncRefetchStatus(err);
      }
      sync.sending = "";
    }
    try {
      sync.state = await this._ws("sync_state");
      sync.raw = JSON.stringify(sync.state || {});
    } catch (err) {
      sync.error = sync.error || this._errorText(err);
    }
    this._render();
  },
  // Re-render so inline errors and disabled buttons follow the typing, then put the caret back.
  _syncRenderKeepFocus(el) {
    const start = el.selectionStart;
    const end = el.selectionEnd;
    this._render();
    const field = this.shadowRoot?.querySelector?.(`[data-input="${el.dataset?.input}"]`);
    if (field && typeof start === "number" && field.setSelectionRange) {
      try {
        field.setSelectionRange(start, end);
      } catch {
        /* Not a text-like field; focus alone is enough. */
      }
    }
  },
  // Returns true when the input belonged to the sync setup form.
  _syncHandleInput(el) {
    const type = el.dataset?.input || "";
    if (this._syncBringHandleInput(el) || this._bwHandleInput(el)) return true;
    const d = this._syncData().setup;
    if (!type.startsWith("sync-") || !d) return false;
    const staleAndRender = () => {
      d.preview = null;
      d.previewError = "";
      d.previewSeq++;
      d.previewBusy = false;
      this._render();
    };
    if (type === "sync-source") {
      d.source_list_id = String(el.value);
      staleAndRender();
    } else if (type === "sync-destination") {
      d.destination_entity_id = String(el.value);
      staleAndRender();
    } else if (type.startsWith("sync-mode-")) {
      d.mode = el.value === "move" ? "move" : "copy";
      this._render();
    } else if (type.startsWith("sync-duplicates-")) {
      d.duplicate_policy = String(el.value);
      staleAndRender();
    } else if (type === "sync-quantity-description") {
      d.quantity_in_description = Boolean(el.checked);
      staleAndRender();
    } else if (type === "sync-after-add") {
      d.after_atelier_add = Boolean(el.checked);
    } else if (type === "sync-watch") {
      d.watch = Boolean(el.checked);
      this._render();
    } else if (type === "sync-reset") {
      d.resetConfirmed = Boolean(el.checked);
      this._render();
    } else if (type === "sync-name") {
      d.name = String(el.value).slice(0, 60);
    } else if (type === "sync-debounce") {
      d.debounce_seconds = String(el.value).trim();
      this._syncRenderKeepFocus(el);
    } else if (type === "sync-poll") {
      d.poll_minutes = String(el.value).trim();
      this._syncRenderKeepFocus(el);
    }
    return true;
  },
};
