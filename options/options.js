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
  var selectionKey = "safariAccount";
  function safariAvailable() {
    const runtime = api2().runtime;
    return typeof runtime.sendNativeMessage === "function" && runtime.getURL("").startsWith("safari-web-extension://") && Boolean(runtime.getManifest().permissions?.includes("nativeMessaging"));
  }
  function account(value) {
    const a = value;
    return typeof a?.name === "string" && typeof a.id === "string" && Boolean(a.id) && (a.host === "mail.aionda.com" || a.host === "dev.mail.aionda.com");
  }
  function choose(accounts, saved) {
    const manual = saved === "manual";
    const selected = manual ? void 0 : accounts.find((a) => a.id === saved) ?? (accounts.length === 1 && !saved ? accounts[0] : void 0);
    return { accounts, selected, manual };
  }
  async function native(message) {
    const response = await api2().runtime.sendNativeMessage("com.aionda.iOS-MainApp", message);
    const result = response;
    if (!result || result.error) {
      throw new Error(api2().i18n.getMessage(result?.error === "signedOut" ? "errorSessionExpired" : "safariUnavailable"));
    }
    return result;
  }
  async function safariChoice() {
    if (!safariAvailable()) {
      return choose([], void 0);
    }
    try {
      const [response, local] = await Promise.all([
        native({ action: "accounts" }),
        api2().storage.local.get(selectionKey)
      ]);
      return choose(Array.isArray(response.accounts) ? response.accounts.filter(account) : [], local[selectionKey]);
    } catch {
      return choose([], void 0);
    }
  }
  async function selectSafari(id) {
    await api2().storage.local.set({ [selectionKey]: id });
  }
  function showAccounts(choice, before, manual) {
    if (!choice.accounts.length) {
      return;
    }
    const select = document.createElement("select");
    select.setAttribute("aria-label", api2().i18n.getMessage("optionsCurrentAccount"));
    select.className = "safari-account";
    if (!choice.selected && !choice.manual) {
      const prompt = new Option(api2().i18n.getMessage("safariChoose"), "");
      prompt.disabled = true;
      select.add(prompt);
    }
    for (const a of choice.accounts) {
      const label = a.host === "mail.aionda.com" && choice.accounts.length === 1 ? a.name : `${a.name} \xB7 ${a.host}`;
      select.add(new Option(label, a.id));
    }
    select.add(new Option(api2().i18n.getMessage("safariManual"), "manual"));
    select.value = choice.selected?.id ?? (choice.manual ? "manual" : "");
    select.addEventListener("change", async () => {
      await selectSafari(select.value);
      if (select.value === "manual") {
        manual();
      } else {
        window.location.reload();
      }
    });
    before.before(select);
  }
  function strings(items) {
    return Array.isArray(items) && items.every((item) => typeof item === "string");
  }
  async function safariDefaults(a) {
    const result = await native({ action: "defaults", id: a.id });
    if (!strings(result.emails) || !strings(result.domains) || !result.domains.length) {
      throw new Error(api2().i18n.getMessage("safariUnavailable"));
    }
    return { real_emails: result.emails, domains: result.domains };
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
  var appLogin = false;
  elById("btn-switch-login").onclick = function() {
    seiteOeffnen(browser2.runtime.getURL("options/welcome.html"), { width: 600, height: 720, bezug: "aktuell" }).then((welcome) => {
      beimSchliessen(welcome, () => window.location.reload());
    }).catch((err) => console.error("[Aionda Mail] Anmeldung konnte nicht ge\xF6ffnet werden:", err));
  };
  function logout() {
    if (appLogin) {
      void selectSafari("manual").then(() => window.location.reload());
      return;
    }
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
      if (!sync.username || !sync.password) {
        const choice = await safariChoice();
        const button = elById("btn-switch-login");
        showAccounts(choice, button.closest(".account-row") ?? button, () => button.click());
        if (choice.selected) {
          appLogin = true;
          const current = { ...sync, username: choice.selected.name };
          const defaults = await safariDefaults(choice.selected).catch(() => {
            elById("error_msg").textContent = browser2.i18n.getMessage("safariUnavailable");
            elById("error_msg").style.display = "block";
            return {};
          });
          setCurrentOptions([current, defaults]);
          button.hidden = true;
          elById("username").hidden = true;
          return;
        }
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
    const getter = browser2.storage.sync.get();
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
    browser2.storage.sync.get().then((storage) => {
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
