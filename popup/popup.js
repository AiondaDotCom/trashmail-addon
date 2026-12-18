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
  async function safariAccount() {
    if (!safariAvailable()) {
      return void 0;
    }
    const sync = await api2().storage.sync.get(["username", "password"]);
    if (sync.username && sync.password) {
      return void 0;
    }
    return (await safariChoice()).selected;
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

  // trashmail-addon/ts/popup/popup.ts
  var browser2 = globalThis.browser ?? chrome;
  function elById(id) {
    const el = document.getElementById(id);
    if (el === null) {
      throw new Error(`Element #${id} not found`);
    }
    return el;
  }
  async function updateSecurityStatus() {
    const statusEl = document.getElementById("security-status");
    if (!statusEl) {
      return;
    }
    try {
      console.log("[Popup] Requesting guardian status...");
      const response = await browser2.runtime.sendMessage({ action: "get_guardian_status" });
      console.log("[Popup] Received response:", response);
      const iconEl = statusEl.querySelector(".status-icon");
      const textEl = statusEl.querySelector(".status-text");
      const detailEl = statusEl.querySelector(".status-detail");
      statusEl.className = "";
      if (!response) {
        console.log("[Popup] No response from Guardian");
        statusEl.className = "inactive";
        iconEl.textContent = "\u26A0\uFE0F";
        textEl.textContent = browser2.i18n.getMessage("guardianNotInitialized");
        detailEl.textContent = browser2.i18n.getMessage("guardianFailedToLoad");
        return;
      }
      if (!response.enabled) {
        statusEl.className = "inactive";
        iconEl.textContent = "\u{1F512}";
        textEl.textContent = browser2.i18n.getMessage("guardianDisabled");
        detailEl.textContent = browser2.i18n.getMessage("guardianEnableInOptions");
        return;
      }
      if (!response.initialized) {
        console.log("[Popup] Guardian not initialized, response:", response);
        statusEl.className = "inactive";
        iconEl.textContent = "\u26A0\uFE0F";
        textEl.textContent = browser2.i18n.getMessage("guardianNotInitialized");
        detailEl.textContent = browser2.i18n.getMessage("guardianFailedToLoad");
        return;
      }
      if (response.ed25519Supported === false) {
        statusEl.className = "warning";
        iconEl.textContent = "\u26A0\uFE0F";
        textEl.textContent = browser2.i18n.getMessage("guardianEd25519NotSupported") || "Ed25519 not supported";
        detailEl.textContent = "Chrome 113+ required";
        return;
      }
      if (!response.isProtected) {
        statusEl.className = "inactive";
        iconEl.textContent = "\u{1F512}";
        textEl.textContent = browser2.i18n.getMessage("guardianMitmProtection");
        detailEl.textContent = browser2.i18n.getMessage("guardianVisitToActivate");
        return;
      }
      const status = response.status;
      if (!status || status.status === "PROTECTED") {
        statusEl.className = "protected";
        iconEl.textContent = "\u{1F6E1}\uFE0F";
        textEl.textContent = browser2.i18n.getMessage("guardianProtected");
        detailEl.textContent = response.hostname ?? "";
        return;
      }
      switch (status.status) {
        case "VERIFIED":
          statusEl.className = "verified";
          iconEl.textContent = "\u2705";
          textEl.textContent = browser2.i18n.getMessage("guardianVerified");
          if (status.verified === 1) {
            detailEl.textContent = browser2.i18n.getMessage("guardianResponseVerified");
          } else {
            detailEl.textContent = browser2.i18n.getMessage("guardianResponsesVerified", [status.verified.toString()]);
          }
          break;
        case "VERIFIED_DEPRECATED":
          statusEl.className = "warning";
          iconEl.textContent = "\u26A0\uFE0F";
          textEl.textContent = browser2.i18n.getMessage("guardianKeyExpiringSoon");
          detailEl.textContent = browser2.i18n.getMessage("guardianKeyNeedsRenewal");
          break;
        case "KEY_EXPIRED":
          statusEl.className = "danger";
          iconEl.textContent = "\u23F0";
          textEl.textContent = browser2.i18n.getMessage("guardianKeyExpired");
          detailEl.textContent = browser2.i18n.getMessage("guardianServerKeyNeedsRenewal");
          break;
        case "COMPROMISED":
          statusEl.className = "danger";
          iconEl.textContent = "\u{1F6A8}";
          textEl.textContent = browser2.i18n.getMessage("guardianMitmDetected");
          detailEl.textContent = browser2.i18n.getMessage("guardianSignatureVerificationFailed");
          break;
        case "UNSIGNED":
          statusEl.className = "danger";
          iconEl.textContent = "\u26A0\uFE0F";
          textEl.textContent = browser2.i18n.getMessage("guardianUnsigned");
          if ((status.unsigned || 0) === 1) {
            detailEl.textContent = browser2.i18n.getMessage("guardianMissingSignature");
          } else {
            detailEl.textContent = browser2.i18n.getMessage("guardianMissingSignatures", [(status.unsigned || 0).toString()]);
          }
          break;
        default:
          statusEl.className = "inactive";
          iconEl.textContent = "\u2753";
          textEl.textContent = browser2.i18n.getMessage("guardianUnknown");
          detailEl.textContent = status.status ?? "";
      }
    } catch (err) {
      console.error("[Popup] Failed to get guardian status:", err);
      statusEl.className = "inactive";
      statusEl.querySelector(".status-icon").textContent = "\u274C";
      statusEl.querySelector(".status-text").textContent = browser2.i18n.getMessage("guardianError");
      statusEl.querySelector(".status-detail").textContent = err.message || "Unknown error";
    }
  }
  document.addEventListener("DOMContentLoaded", updateSecurityStatus);
  async function openGuardianInfoWindow() {
    const statusEl = elById("security-status");
    const text = statusEl.querySelector(".status-text").textContent ?? "";
    const detail = statusEl.querySelector(".status-detail").textContent ?? "";
    const statusClass = statusEl.className;
    let status = "unknown";
    if (statusClass.includes("verified")) {
      status = "verified";
    } else if (statusClass.includes("protected")) {
      status = "protected";
    } else if (statusClass.includes("warning")) {
      status = "warning";
    } else if (statusClass.includes("danger")) {
      status = "danger";
    } else if (statusClass.includes("inactive")) {
      status = "inactive";
    }
    let tlsVerified = "";
    let tlsFingerprint = "";
    let isFirefox = false;
    try {
      const response = await browser2.runtime.sendMessage({ action: "get_guardian_status" });
      if (response) {
        isFirefox = response.isFirefox === true;
        if (isFirefox && response.status) {
          tlsVerified = response.status.tlsVerified ? "1" : "0";
          tlsFingerprint = response.status.tlsFingerprint || "";
        }
      }
    } catch (e) {
      console.log("[Popup] Could not get TLS status:", e);
    }
    const params = new URLSearchParams({
      status,
      text,
      detail
    });
    if (isFirefox) {
      params.set("tlsVerified", tlsVerified);
      params.set("tlsFingerprint", tlsFingerprint);
    }
    seiteOeffnen(
      browser2.runtime.getURL(`popup/guardian-info.html?${params.toString()}`),
      { width: 450, height: 595, bezug: "bildschirm" }
    ).catch((err) => console.error("[Popup] Guardian-Info konnte nicht ge\xF6ffnet werden:", err));
  }
  elById("security-status").addEventListener("click", openGuardianInfoWindow);
  function openLoginWindow() {
    const url = browser2.runtime.getURL("options/welcome.html");
    (async () => {
      try {
        await seiteOeffnen(url, { width: 600, height: 720, bezug: "aktuell" });
      } catch (err) {
        console.warn("[Popup] Anmeldung konnte nicht ge\xF6ffnet werden:", err);
      }
      window.close();
    })();
  }
  async function createAddressForPage() {
    if (!await isLoggedIn()) {
      openLoginWindow();
      return;
    }
    const [tab] = await browser2.tabs.query({ active: true, currentWindow: true });
    const params = new URLSearchParams({ "popup": "1", "frame": "0" });
    if (tab?.id !== void 0) {
      params.set("tab", String(tab.id));
    }
    if (tab?.url) {
      params.set("url", tab.url);
    }
    const rahmen = document.createElement("iframe");
    rahmen.id = "create-address-frame";
    rahmen.src = `${browser2.runtime.getURL("create-address/create-address.html")}?${params.toString()}`;
    document.body.replaceChildren(rahmen);
    document.body.classList.add("mit-formular");
  }
  window.addEventListener("message", (event) => {
    const daten = event.data;
    if (event.origin !== window.location.origin || !daten || daten.aiondaAktion !== "popup-schliessen") {
      return;
    }
    window.close();
  });
  async function isLoggedIn() {
    const sync = await browser2.storage.sync.get(["username", "password"]);
    return Boolean(sync.username && sync.password) || Boolean(await safariAccount());
  }
  async function addressManager() {
    if (!await isLoggedIn()) {
      openLoginWindow();
      return;
    }
    try {
      await openAddressManagerAuthenticated();
      window.close();
    } catch (error) {
      const errorMsg = elById("error_msg");
      errorMsg.textContent = error.message || String(error);
      errorMsg.style.display = "block";
      setTimeout(() => {
        openLoginWindow();
      }, 2e3);
    }
  }
  async function updateLoginStateUI() {
    const sync = await browser2.storage.sync.get(["username", "password"]);
    if (sync.username && sync.password) {
      return;
    }
    const choice = await safariChoice();
    const create = elById("btn-create-address");
    const manager = elById("btn-address-manager");
    showAccounts(choice, create, openLoginWindow);
    if (choice.accounts.length && !choice.selected && !choice.manual) {
      create.disabled = true;
      manager.disabled = true;
      return;
    }
    if (!choice.selected) {
      const label = elById("btn-address-manager").querySelector("span:last-child");
      if (label) {
        label.removeAttribute("data-i18n");
        label.textContent = browser2.i18n.getMessage("popupLoginButton");
      }
    }
  }
  updateLoginStateUI();
  void refreshRealEmails().catch((error) => console.warn("[Aionda Mail] Address refresh failed:", error));
  elById("btn-address-manager").addEventListener("click", addressManager);
  elById("btn-create-address").addEventListener("click", () => {
    void createAddressForPage();
  });
  elById("btn-ki-fragen").addEventListener("click", () => {
    void kiHilfeOeffnen().catch((err) => console.warn("[Popup] KI-Hilfe konnte nicht ge\xF6ffnet werden:", err)).finally(() => window.close());
  });
  elById("btn-options").addEventListener("click", () => {
    browser2.runtime.openOptionsPage().then(() => {
      window.close();
    });
  });
})();
