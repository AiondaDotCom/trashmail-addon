"use strict";
(() => {
  // trashmail-addon/ts/fenster.ts
  function api() {
    return globalThis.browser ?? chrome;
  }
  function hat(objekt, name) {
    return typeof objekt === "object" && objekt !== null && typeof objekt[name] === "function";
  }
  async function position(wunsch) {
    const { width, height } = wunsch;
    const bezug = wunsch.bezug ?? "zuletzt-fokussiert";
    if (bezug === "bildschirm") {
      if (typeof screen === "undefined") {
        return void 0;
      }
      return { left: Math.round((screen.width - width) / 2), top: Math.round((screen.height - height) / 2) };
    }
    const fenster = api().windows;
    const name = bezug === "aktuell" ? "getCurrent" : "getLastFocused";
    if (!hat(fenster, name)) {
      return void 0;
    }
    try {
      const f = bezug === "aktuell" ? await fenster.getCurrent() : await fenster.getLastFocused();
      return {
        left: Math.max(0, Math.round((f.left ?? 0) + ((f.width ?? width) - width) / 2)),
        top: Math.max(0, Math.round((f.top ?? 0) + ((f.height ?? height) - height) / 2))
      };
    } catch {
      return void 0;
    }
  }
  async function seiteOeffnen(url, wunsch) {
    const b = api();
    if (hat(b.windows, "create")) {
      try {
        const pos = await position(wunsch);
        const fenster = await b.windows.create({
          "url": url,
          "type": "popup",
          "width": wunsch.width,
          "height": wunsch.height,
          ...pos
        });
        return { alsTab: false, windowId: fenster?.id, tabId: fenster?.tabs?.[0]?.id };
      } catch (err) {
        console.warn("[Aionda Mail] Kein eigenes Fenster m\xF6glich, \xF6ffne Tab:", err);
      }
    }
    const tab = await b.tabs.create({ "url": mitTabKennzeichen(url) });
    return { alsTab: true, windowId: tab?.windowId, tabId: tab?.id };
  }
  var TAB_KENNZEICHEN = "aiondaTab";
  function mitTabKennzeichen(url) {
    return `${url}${url.includes("?") ? "&" : "?"}${TAB_KENNZEICHEN}=1`;
  }
  function beimSchliessen(seite, rueckruf) {
    const b = api();
    if (!seite.alsTab && seite.windowId !== void 0 && hat(b.windows?.onRemoved, "addListener")) {
      b.windows.onRemoved.addListener((id) => {
        if (id === seite.windowId) {
          rueckruf();
        }
      });
      return;
    }
    if (seite.tabId !== void 0 && hat(b.tabs?.onRemoved, "addListener")) {
      b.tabs.onRemoved.addListener((id) => {
        if (id === seite.tabId) {
          rueckruf();
        }
      });
    }
  }

  // trashmail-addon/ts/help/ki-hilfe-konstanten.ts
  var SPEICHER_LETZTE_MELDUNG = "ki_letzte_meldung";
  var SPEICHER_VORGABE_FRAGE = "ki_vorgabe_frage";

  // trashmail-addon/ts/help/ki-oeffnen.ts
  var browser = globalThis.browser ?? chrome;
  async function kiHilfeOeffnen(frage, letzteMeldung) {
    if (letzteMeldung !== void 0) {
      await browser.storage.local.set({ [SPEICHER_LETZTE_MELDUNG]: letzteMeldung.slice(0, 300) });
    } else {
      await browser.storage.local.remove(SPEICHER_LETZTE_MELDUNG);
    }
    await browser.storage.local.set({ [SPEICHER_VORGABE_FRAGE]: frage ? frage.slice(0, 600) : "" });
    await seiteOeffnen(browser.runtime.getURL("help/ki-hilfe.html"), { width: 440, height: 660, bezug: "aktuell" });
  }

  // trashmail-addon/ts/session-codes.ts
  var ERROR_CODE_NOT_LOGGED_IN = 2;
  var ERROR_CODE_AUTHENTICATION_ERROR = 61;
  var SESSION_REJECTED_CODES = [ERROR_CODE_NOT_LOGGED_IN, ERROR_CODE_AUTHENTICATION_ERROR];
  function isSessionRejected(error) {
    const code = error?.errorCode;
    return typeof code === "number" && SESSION_REJECTED_CODES.includes(code);
  }
  var BLOCK_AFTER_SERVER_REJECTION_MS = 6 * 60 * 60 * 1e3;
  var BLOCK_AFTER_NETWORK_ERROR_MS = 15 * 60 * 1e3;

  // trashmail-addon/ts/real-emails.ts
  async function refreshRealEmails(sessionId) {
    const browser3 = globalThis.browser ?? chrome;
    const sync = await browser3.storage.sync.get(["username", "password"]);
    if (!sync.username) {
      return void 0;
    }
    const local = await browser3.storage.local.get("session_id");
    let session = sessionId ?? local.session_id;
    const login = async () => {
      if (typeof sync.username !== "string" || typeof sync.password !== "string" || !sync.password) {
        throw new Error("Please sign in again in the extension settings.");
      }
      const response2 = isPAT(sync.password) ? await loginWithStoredPat(sync.username, sync.password) : await callAPI({ cmd: "login", "fe-login-user": sync.username, "fe-login-pass": sync.password });
      if (typeof response2.session_id !== "string" || !response2.session_id) {
        throw new Error("The server did not return a session.");
      }
      return response2.session_id;
    };
    if (!session) {
      session = await login();
    }
    let response;
    try {
      response = await callAPI({ cmd: "list_real_emails", session_id: session });
    } catch (error) {
      if (!isSessionRejected(error)) {
        throw error;
      }
      session = await login();
      response = await callAPI({ cmd: "list_real_emails", session_id: session });
    }
    const raw = response.data?.real_email_list ?? response.real_email_list;
    if (!Array.isArray(raw) || !raw.every((email) => typeof email === "string")) {
      throw new Error("The server returned an invalid email address list.");
    }
    const current = await browser3.storage.sync.get(["username", "password", "default_email"]);
    if (current.username !== sync.username || current.password !== sync.password) {
      return void 0;
    }
    const preferred = typeof current.default_email === "string" ? current.default_email : "vault";
    const defaultEmail = preferred === "vault" || raw.includes(preferred) ? preferred : "vault";
    await browser3.storage.local.set({ real_emails: raw, session_id: session });
    if (defaultEmail !== preferred) {
      await browser3.storage.sync.set({ default_email: defaultEmail });
    }
    return { emails: raw, defaultEmail, sessionId: session };
  }
  function updateEmailSelect(select, refreshed) {
    const selected = select.value;
    const desired = selected === "vault" || refreshed.emails.includes(selected) ? selected : refreshed.defaultEmail;
    const browser3 = globalThis.browser ?? chrome;
    select.replaceChildren(new Option(browser3.i18n.getMessage("optionsInternalMailbox") || "Internal Mailbox", "vault"));
    for (const email of refreshed.emails) {
      select.add(new Option(email, email));
    }
    select.value = desired;
  }

  // trashmail-addon/ts/safari.ts
  var api2 = () => globalThis.browser ?? chrome;
  function safariAvailable() {
    const runtime = api2().runtime;
    return typeof runtime.sendNativeMessage === "function" && runtime.getURL("").startsWith("safari-web-extension://") && Boolean(runtime.getManifest().permissions?.includes("nativeMessaging"));
  }
  function account(value) {
    const a = value;
    return typeof a?.name === "string" && typeof a.id === "string" && Boolean(a.id) && (a.host === "mail.aionda.com" || a.host === "dev.mail.aionda.com");
  }
  var message = (key) => api2().i18n.getMessage(key);
  var reasons = {
    token: "safariRejected",
    signedOut: "errorSessionExpired",
    changed: "safariChanged",
    storage: "safariStorage",
    pending: "safariPending",
    invalid: "safariTarget",
    "12": "safariTaken",
    "24": "safariTaken",
    "27": "safariLimit",
    "29": "safariLimit",
    "73": "safariVault",
    "147": "safariTarget"
  };
  async function native(payload) {
    let result;
    try {
      result = await api2().runtime.sendNativeMessage("com.aionda.iOS-MainApp", payload);
    } catch {
      throw new Error(message("safariUnavailable"));
    }
    if (!result || result.error) {
      throw new Error(message(reasons[String(result?.code ?? result?.error)] ?? "safariUnavailable"));
    }
    return result;
  }
  var legacyKeys = [
    "session_id",
    "real_emails",
    "domains",
    "previous_addresses",
    "is_opaque_account",
    "pending_create_address",
    "safariAccount"
  ];
  async function safariChoice() {
    const storage = api2().storage;
    const local = await storage.local.get(["safariAccount", "safariMigrated"]);
    const migrating = local.safariMigrated !== true;
    const old = migrating ? await storage.sync.get(["username", "password"]) : {};
    const valid = typeof old.username === "string" && Boolean(old.username) && typeof old.password === "string" && old.password.startsWith("tmpat_");
    const result = await native({ action: "accounts", ...migrating ? {
      manual: local.safariAccount === "manual",
      invalid: !valid && Boolean(old.username || old.password),
      ...valid ? { username: old.username, pat: old.password } : {}
    } : {} });
    const revision = result.revision;
    const mode = result.mode;
    if (typeof revision !== "string" || !["auto", "manual", "off", "unknown"].includes(String(mode))) {
      throw new Error(message("safariUnavailable"));
    }
    let cleanup = false;
    if (migrating && mode !== "unknown") {
      try {
        const current = await storage.sync.get(["username", "password"]);
        if (current.username === old.username && current.password === old.password) {
          if (old.username || old.password) {
            await storage.sync.remove(["username", "password"]);
          }
          await storage.local.remove(legacyKeys);
          await storage.local.set({ safariMigrated: true });
        } else {
          cleanup = true;
        }
      } catch {
        cleanup = true;
      }
    }
    const selected = Array.isArray(result.accounts) && result.accounts.length === 1 && account(result.accounts[0]) ? { ...result.accounts[0], revision } : void 0;
    return {
      selected,
      revision,
      mode,
      cleanup,
      app: account(result.app) ? result.app : void 0,
      configured: result.configured === true,
      temporary: result.temporary === true,
      rejected: result.rejected === true,
      confirmation: result.confirmation === true,
      pending: typeof result.pending === "string" ? result.pending : void 0
    };
  }
  async function safariAction(state, action, data = {}) {
    const result = await native({
      ...data,
      action,
      revision: state.revision,
      ...state.selected ? { id: state.selected.id } : {},
      ...state.pending ? { pending: state.pending } : {}
    });
    if (["manual", "register", "connect", "disconnect"].includes(action)) {
      await api2().storage.local.set({ safariChanged: Date.now() }).catch(() => void 0);
    }
    return result;
  }
  function safariStatus(state) {
    if (state.rejected) {
      return message("safariRejected");
    }
    if (state.mode === "unknown") {
      return message("safariUnknown");
    }
    if (state.mode === "off") {
      return message("optionsNotLoggedIn");
    }
    const mode = message(state.temporary ? "safariTemporary" : state.mode === "manual" ? "safariToken" : "safariAuto");
    if (!state.selected) {
      return `${mode} \xB7 ${message(state.configured ? "safariWait" : "optionsNotLoggedIn")}`;
    }
    return `${mode} \xB7 ${state.selected.name}${state.selected.host === "mail.aionda.com" ? "" : ` \xB7 ${state.selected.host}`}`;
  }
  async function safariDefaults(a) {
    const result = await native({ action: "defaults", id: a.id, revision: a.revision });
    const strings = (v) => Array.isArray(v) && v.every((x) => typeof x === "string");
    if (!strings(result.emails) || !strings(result.domains) || !result.domains.length) {
      throw new Error(message("safariUnavailable"));
    }
    return { real_emails: result.emails, domains: result.domains };
  }

  // trashmail-addon/ts/options/safari-controls.ts
  function button(parent, label, run) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = message(label);
    b.addEventListener("click", async () => {
      b.disabled = true;
      try {
        await run();
      } catch (error) {
        notice(String(error instanceof Error ? error.message : error));
      } finally {
        b.disabled = false;
      }
    });
    parent.append(b);
    return b;
  }
  function notice(text) {
    const hint = document.getElementById("safari-notice");
    if (hint) {
      hint.textContent = text;
    }
  }
  function line(parent, text = "") {
    const el = document.createElement("div");
    el.textContent = text;
    parent.append(el);
    return el;
  }
  function recovery(row, state) {
    const panel = line(row);
    const status = line(panel, message("safariPending"));
    status.setAttribute("role", "status");
    line(panel, message("safariDiscardWarning"));
    const actions = line(panel);
    const discard = async () => {
      if (discardButton.textContent !== message("safariReallyDiscard")) {
        discardButton.textContent = message("safariReallyDiscard");
        return;
      }
      await safariAction(state, "forget");
      window.location.reload();
    };
    button(actions, "safariCheck", async () => {
      const result = await safariAction(state, "lookup");
      if (result.found) {
        delete state.pending;
        panel.textContent = `${message("safariFound")} ${String(result.found)}`;
      } else if (result.missing) {
        status.textContent = `${message("safariMissing")} ${String(result.missing)}`;
        retry.hidden = false;
      }
    });
    const retry = button(actions, "safariRetryAddress", async () => {
      retry.hidden = true;
      const result = await safariAction(state, "retry");
      if (result.created || result.found) {
        delete state.pending;
        panel.textContent = `${message("safariFound")} ${String(result.found ?? result.address)}`;
      }
    });
    retry.hidden = true;
    const discardButton = button(actions, "safariDiscard", discard);
  }
  async function safariOptions(row, welcome, populate) {
    row.classList.add("safari-controls");
    const title = line(row, message("safariLoading"));
    title.id = "safari-state";
    title.setAttribute("role", "status");
    const note = line(row);
    note.id = "safari-notice";
    note.setAttribute("role", "alert");
    button(row, "safariRefresh", async () => window.location.reload());
    try {
      const state = await safariChoice();
      const actions = line(row);
      const change = async (action, data = {}) => {
        await safariAction(state, action, data);
        window.location.reload();
      };
      title.textContent = safariStatus(state);
      if (state.cleanup) {
        line(row, message("safariCleanup"));
      }
      if (state.selected || state.rejected) {
        button(actions, "optionsLogoutButton", () => change("disconnect"));
      }
      if (state.mode !== "auto" || !state.selected) {
        button(actions, "safariConnect", async () => {
          if (!state.app) {
            notice(message("safariWait"));
            return;
          }
          await change("connect");
        });
      }
      if (!state.configured) {
        button(actions, "buttonToRegister", async () => welcome("register"));
      }
      if (state.confirmation) {
        button(actions, "confirmTitle", async () => welcome("confirm"));
      }
      const form = line(row);
      form.hidden = true;
      const field = (label, type) => {
        const wrapper = document.createElement("label");
        wrapper.textContent = message(label);
        const input = document.createElement("input");
        input.type = type;
        input.autocomplete = "off";
        input.required = true;
        wrapper.append(input);
        form.append(wrapper);
        return input;
      };
      const user = field("username", "text");
      const pat = field("safariToken", "password");
      button(form, "optionsLoginButton", async () => {
        if (!user.reportValidity() || !pat.reportValidity()) {
          return;
        }
        if (!pat.value.trim().startsWith("tmpat_")) {
          notice(message("invalidPersonalAccessToken"));
          return;
        }
        await change("manual", {
          username: user.value.trim(),
          pat: pat.value.trim(),
          dev: new URL(API_BASE_URL).hostname === "dev.mail.aionda.com"
        });
      });
      button(form, "safariCancel", async () => {
        pat.value = "";
        form.hidden = true;
      });
      button(actions, "safariManual", async () => {
        form.hidden = false;
        user.focus();
      });
      if (state.pending) {
        recovery(row, state);
      }
      const identity = (s) => [s.revision, s.selected?.id, s.configured, s.pending].join("/");
      const refresh = async () => {
        if (document.hidden) {
          return;
        }
        try {
          if (identity(await safariChoice()) !== identity(state)) {
            window.location.reload();
          }
        } catch {
          notice(message("safariUnavailable"));
        }
      };
      window.addEventListener("focus", () => void refresh());
      document.addEventListener("visibilitychange", () => void refresh());
      window.setInterval(() => void refresh(), 4e3);
      if (state.selected) {
        const defaults = await safariDefaults(state.selected);
        populate(state.selected.name, defaults);
      }
    } catch (error) {
      title.textContent = message("safariUnavailable");
      notice(error instanceof Error ? error.message : String(error));
    }
  }

  // trashmail-addon/ts/options/options.ts
  var browser2 = globalThis.browser ?? chrome;
  function elById(id) {
    const el = document.getElementById(id);
    if (el === null) {
      throw new Error(`Element #${id} not found`);
    }
    return el;
  }
  elById("btn-switch-login").onclick = () => openWelcome("");
  function openWelcome(panel) {
    seiteOeffnen(browser2.runtime.getURL("options/welcome.html") + (panel ? `#${panel}` : ""), { width: 600, height: 720, bezug: "aktuell" }).then((welcome) => {
      beimSchliessen(welcome, () => window.location.reload());
    }).catch((err) => console.error("[Aionda Mail] Anmeldung konnte nicht ge\xF6ffnet werden:", err));
  }
  function logout() {
    browser2.storage.local.get(["session_id"]).then((local) => {
      const sessionId = local["session_id"];
      const requests = [];
      if (sessionId) {
        requests.push(callAPI({ "cmd": "logout", "session_id": sessionId }).catch(() => void 0));
      }
      requests.push(fetch(`${API_BASE_URL}/?api=1&cmd=logout`, {
        method: "POST",
        credentials: "include"
      }).catch(() => void 0));
      return Promise.all(requests);
    }).then(() => Promise.all([
      browser2.storage.sync.remove(["username", "password"]),
      browser2.storage.local.remove(["session_id", "is_opaque_account", "real_emails", "domains", "previous_addresses"])
    ])).then(() => {
      window.location.reload();
    });
  }
  elById("btn-logout").addEventListener("click", logout);
  function restoreOptions() {
    function setCurrentOptions(result) {
      const [sync, local] = result;
      const isLoggedIn = Boolean(sync["username"]);
      elById("username").textContent = isLoggedIn ? String(sync["username"]) : browser2.i18n.getMessage("optionsNotLoggedIn");
      elById("btn-switch-login").textContent = browser2.i18n.getMessage(
        isLoggedIn ? "optionsSwitchLoginButton" : "optionsLoginButton"
      );
      elById("btn-logout").style.display = isLoggedIn ? "" : "none";
      const pairs = [["real_emails", "default_email"], ["domains", "default_domain"]];
      for (const [list, prop] of pairs) {
        const select = elById(prop);
        if (prop === "default_email") {
          const vaultOption = document.createElement("option");
          vaultOption.value = "vault";
          vaultOption.text = browser2.i18n.getMessage("optionsInternalMailbox") || "Internal Mailbox";
          select.add(vaultOption);
        }
        const raw = local[list];
        const items = Array.isArray(raw) ? raw : Object.keys(raw || {});
        for (const item of items) {
          const option = document.createElement("option");
          option.value = option.text = item;
          if (item === sync[prop]) {
            option.selected = true;
          }
          select.add(option);
        }
      }
      let props = ["default_forwards", "default_expire"];
      for (const prop of props) {
        if (Object.prototype.hasOwnProperty.call(sync, prop)) {
          elById(prop).value = String(sync[prop]);
        }
      }
      props = [
        "default_masq",
        "default_notify",
        "default_send",
        "guardian_enabled"
      ];
      for (const prop of props) {
        if (Object.prototype.hasOwnProperty.call(sync, prop)) {
          elById(prop).checked = Boolean(sync[prop]);
        }
      }
      if ("username" in sync) {
        const selector = "#options-default input, #options-default select";
        for (const elem of document.querySelectorAll(selector)) {
          elem.disabled = false;
        }
      }
    }
    const p1 = browser2.storage.sync.get();
    const p2 = browser2.storage.local.get(["real_emails", "domains"]);
    Promise.all([p1, p2]).then(async ([sync, local]) => {
      if (safariAvailable()) {
        const row = elById("btn-switch-login").closest(".account-row");
        row.style.display = "none";
        const controls = document.createElement("div");
        row.before(controls);
        delete sync.username;
        delete sync.password;
        return safariOptions(controls, openWelcome, (username, defaults) => {
          setCurrentOptions([{ ...sync, username }, defaults]);
        });
      }
      setCurrentOptions([sync, local]);
      const refreshed = await refreshRealEmails();
      if (refreshed) {
        updateEmailSelect(elById("default_email"), refreshed);
      }
    }).catch((error) => console.warn("[Aionda Mail] Address refresh failed:", error));
    if (sessionStorage !== null && sessionStorage.getItem("reset")) {
      const msg = elById("saved_msg");
      msg.style.display = "block";
      sessionStorage.removeItem("reset");
    }
  }
  document.addEventListener("DOMContentLoaded", restoreOptions);
  function saveOptions(e) {
    e.preventDefault();
    elById("saved_msg").style.display = "none";
    const getter = browser2.storage.sync.get([
      "default_email",
      "default_domain",
      "default_forwards",
      "default_expire",
      "default_masq",
      "default_notify",
      "default_send",
      "guardian_enabled"
    ]);
    const form = new FormData(e.target);
    const formObj = {};
    for (const [key, value] of form) {
      formObj[key] = value;
    }
    const checkboxes = [
      "default_masq",
      "default_notify",
      "default_send",
      "guardian_enabled"
    ];
    for (const prop of checkboxes) {
      if (!(prop in formObj)) {
        formObj[prop] = false;
      }
    }
    getter.then((storage) => {
      if (sessionStorage !== null) {
        sessionStorage.setItem("undo", JSON.stringify(storage));
      }
      browser2.storage.sync.set(formObj).then(() => {
        const msg = elById("saved_msg");
        msg.style.display = "block";
        if (sessionStorage === null) {
          msg.querySelector("#undo").remove();
        }
      });
    });
  }
  document.querySelector("form").addEventListener("submit", saveOptions);
  function undoOptions() {
    const undo = JSON.parse(sessionStorage.getItem("undo"));
    browser2.storage.sync.set(undo).then(() => {
      window.location.reload();
    });
  }
  elById("undo").addEventListener("click", undoOptions);
  function resetOptions() {
    const options = [
      "default_email",
      "default_forwards",
      "default_expire",
      "default_masq",
      "default_notify",
      "default_send",
      "default_domain"
    ];
    browser2.storage.sync.get(options).then((storage) => {
      if (sessionStorage !== null) {
        sessionStorage.setItem("undo", JSON.stringify(storage));
        sessionStorage.setItem("reset", String(true));
      }
      browser2.storage.sync.remove(options).then(() => {
        window.location.reload(true);
      });
    });
  }
  elById("btn-reset").addEventListener("click", resetOptions);
  function addressManager() {
    const progress = elById("progress");
    progress.style.display = "inline-block";
    openAddressManagerAuthenticated().then(() => {
      progress.style.display = "none";
    }).catch((error) => {
      const errorMsg = elById("error_msg");
      errorMsg.textContent = error.message || String(error);
      errorMsg.style.display = "block";
      progress.style.display = "none";
    });
  }
  elById("btn-address-manager").addEventListener("click", addressManager);
  elById("btn-ki-fragen").addEventListener("click", () => {
    void kiHilfeOeffnen();
  });
  var debugClickCount = 0;
  var debugClickTimer;
  function initDebugPanel() {
    const title = document.querySelector("h1");
    if (!title) {
      return;
    }
    title.style.cursor = "pointer";
    title.addEventListener("click", () => {
      debugClickCount++;
      console.log("[Debug] Click count:", debugClickCount);
      clearTimeout(debugClickTimer);
      debugClickTimer = setTimeout(() => {
        debugClickCount = 0;
      }, 2e3);
      if (debugClickCount >= 5) {
        debugClickCount = 0;
        console.log("[Debug] 5 clicks reached!");
        const debugPanel = document.getElementById("debug-panel");
        console.log("[Debug] Panel element:", debugPanel);
        if (!debugPanel) {
          console.error("[Debug] Panel not found!");
          return;
        }
        const isHidden = !debugPanel.style.display || debugPanel.style.display === "none";
        debugPanel.style.display = isHidden ? "block" : "none";
        console.log("[Debug] Panel toggled:", isHidden ? "shown" : "hidden");
        browser2.storage.local.get("debugApiUrl").then((result) => {
          const select = elById("debug_api_url");
          if (result.debugApiUrl) {
            select.value = result.debugApiUrl;
          } else {
            select.value = "https://mail.aionda.com";
          }
          updateDebugStatus();
        });
      }
    });
  }
  document.addEventListener("DOMContentLoaded", initDebugPanel);
  function updateDebugStatus() {
    const status = elById("debug-status");
    browser2.storage.local.get("debugApiUrl").then((result) => {
      if (result.debugApiUrl && result.debugApiUrl !== "https://mail.aionda.com") {
        status.textContent = `\u26A0\uFE0F Debug mode active: ${result.debugApiUrl}`;
        status.style.color = "#c00";
      } else {
        status.textContent = "\u2705 Using production server";
        status.style.color = "#080";
      }
    });
  }
  elById("btn-save-debug").addEventListener("click", () => {
    const url = elById("debug_api_url").value;
    browser2.storage.local.set({ debugApiUrl: url }).then(() => {
      globalThis.API_BASE_URL = url;
      updateDebugStatus();
      alert("Debug settings saved! Please reload the extension or restart the browser for changes to take full effect.");
    });
  });
  elById("btn-reset-debug").addEventListener("click", () => {
    browser2.storage.local.remove("debugApiUrl").then(() => {
      globalThis.API_BASE_URL = DEFAULT_API_URL;
      elById("debug_api_url").value = "https://mail.aionda.com";
      updateDebugStatus();
      alert("Reset to production server!");
    });
  });
})();
