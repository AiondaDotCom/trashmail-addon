"use strict";
(() => {
  // trashmail-addon/ts/fenster.ts
  function api() {
    return globalThis.browser ?? chrome;
  }
  function hat(objekt, name) {
    return typeof objekt === "object" && objekt !== null && typeof objekt[name] === "function";
  }
  var TAB_KENNZEICHEN = "aiondaTab";
  function alsTabGeoeffnet() {
    try {
      return new URLSearchParams(window.location.search).get(TAB_KENNZEICHEN) === "1";
    } catch {
      return false;
    }
  }
  async function eigenesFenster() {
    const fenster = api().windows;
    if (alsTabGeoeffnet() || !hat(fenster, "getCurrent")) {
      return void 0;
    }
    try {
      const aktuell = await fenster.getCurrent({ "populate": true });
      if (aktuell?.id === void 0 || aktuell.tabs !== void 0 && aktuell.tabs.length > 1) {
        return void 0;
      }
      return aktuell;
    } catch {
      return void 0;
    }
  }
  async function eigeneSeiteSchliessen() {
    const b = api();
    const fenster = await eigenesFenster();
    if (fenster !== void 0 && hat(b.windows, "remove")) {
      try {
        await b.windows.remove(fenster.id);
        return;
      } catch (err) {
        console.warn("[Aionda Mail] Fenster lie\xDF sich nicht schlie\xDFen:", err);
      }
    }
    if (hat(b.tabs, "getCurrent") && hat(b.tabs, "remove")) {
      try {
        const tab = await b.tabs.getCurrent();
        if (tab?.id !== void 0) {
          await b.tabs.remove(tab.id);
          return;
        }
      } catch (err) {
        console.warn("[Aionda Mail] Tab lie\xDF sich nicht schlie\xDFen:", err);
      }
    }
    window.close();
  }
  async function fensterAnpassen(berechne) {
    const b = api();
    if (!hat(b.windows, "update")) {
      return false;
    }
    const fenster = await eigenesFenster();
    if (fenster === void 0) {
      return false;
    }
    const neu = berechne(fenster);
    if (neu === void 0) {
      return false;
    }
    try {
      await b.windows.update(fenster.id, neu);
      return true;
    } catch (err) {
      console.log("[Aionda Mail] Fenstergr\xF6\xDFe lie\xDF sich nicht \xE4ndern:", err);
      return false;
    }
  }

  // trashmail-addon/ts/public-suffix.ts
  var browserApi = globalThis.browser ?? chrome;
  var resolverPromise = null;
  function nativePublicSuffix() {
    return browserApi?.publicSuffix;
  }
  function nativeResolver(api3) {
    return (url) => {
      const hostname = url.hostname;
      try {
        return api3.getDomain(hostname) ?? hostname;
      } catch {
        return hostname;
      }
    };
  }
  async function fallbackResolver() {
    const response = await fetch(browserApi.runtime.getURL("public_suffix.json"));
    if (!response.ok) {
      throw new Error("Public Suffix List konnte nicht geladen werden");
    }
    const [rules, exceptions] = await response.json();
    const orgDomain = globalThis.org_domain;
    return (url) => orgDomain(url, rules, exceptions);
  }
  function getOrgDomainResolver() {
    if (!resolverPromise) {
      const api3 = nativePublicSuffix();
      resolverPromise = api3 ? Promise.resolve(nativeResolver(api3)) : fallbackResolver().catch((error) => {
        resolverPromise = null;
        throw error;
      });
    }
    return resolverPromise;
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
    const browser2 = globalThis.browser ?? chrome;
    const sync = await browser2.storage.sync.get(["username", "password"]);
    if (!sync.username) {
      return void 0;
    }
    const local = await browser2.storage.local.get("session_id");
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
    const current = await browser2.storage.sync.get(["username", "password", "default_email"]);
    if (current.username !== sync.username || current.password !== sync.password) {
      return void 0;
    }
    const preferred = typeof current.default_email === "string" ? current.default_email : "vault";
    const defaultEmail = preferred === "vault" || raw.includes(preferred) ? preferred : "vault";
    await browser2.storage.local.set({ real_emails: raw, session_id: session });
    if (defaultEmail !== preferred) {
      await browser2.storage.sync.set({ default_email: defaultEmail });
    }
    return { emails: raw, defaultEmail, sessionId: session };
  }
  function updateEmailSelect(select, refreshed) {
    const selected = select.value;
    const desired = selected === "vault" || refreshed.emails.includes(selected) ? selected : refreshed.defaultEmail;
    const browser2 = globalThis.browser ?? chrome;
    select.replaceChildren(new Option(browser2.i18n.getMessage("optionsInternalMailbox") || "Internal Mailbox", "vault"));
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
  async function safariAccount() {
    if (!safariAvailable()) {
      return void 0;
    }
    return (await safariChoice()).selected;
  }
  async function safariDefaults(a) {
    const result = await native({ action: "defaults", id: a.id, revision: a.revision });
    const strings = (v) => Array.isArray(v) && v.every((x) => typeof x === "string");
    if (!strings(result.emails) || !strings(result.domains) || !result.domains.length) {
      throw new Error(message("safariUnavailable"));
    }
    return { real_emails: result.emails, domains: result.domains };
  }
  async function safariCreate(a, data) {
    const now = await safariAccount();
    if (!now || now.id !== a.id || now.revision !== a.revision) {
      throw new Error(message("safariChanged"));
    }
    const result = await native({ action: "create", id: a.id, revision: a.revision, data });
    if (result.created !== true) {
      throw new Error(message("safariPending"));
    }
  }

  // trashmail-addon/ts/create-address/create-address.ts
  var browser = globalThis.browser ?? chrome;
  var lang = browser.i18n.getUILanguage().substring(0, 2);
  var mailFaker = new MailFaker(lang);
  function elById(id) {
    const el = document.getElementById(id);
    if (el === null) {
      throw new Error(`Element #${id} not found`);
    }
    return el;
  }
  function isPAT2(password) {
    return Boolean(password) && typeof password === "string" && password.startsWith("tmpat_") && password.length > 6;
  }
  var ERROR_CODE_UNREGISTERED_REAL_EMAIL_ADDRESS = 25;
  function isCreateDeaSessionError(error) {
    const code = error?.errorCode;
    return isSessionRejected(error) || code === ERROR_CODE_UNREGISTERED_REAL_EMAIL_ADDRESS;
  }
  async function reauthAndGetSession() {
    const sync = await browser.storage.sync.get(["username", "password"]);
    const username = sync["username"];
    const password = sync["password"];
    if (!username || !password) {
      throw new Error(browser.i18n.getMessage("errorSessionExpired") || "Sitzung abgelaufen. Bitte in den Optionen erneut anmelden.");
    }
    if (isPAT2(password)) {
      const login = await loginWithStoredPat(username, password);
      const sessionId2 = String(login["session_id"]);
      await browser.storage.local.set({ "session_id": sessionId2 });
      return sessionId2;
    }
    const response = await callAPI({
      "cmd": "login",
      "fe-login-user": username,
      "fe-login-pass": password
    });
    const sessionId = String(response.session_id);
    await browser.storage.local.set({ "session_id": sessionId });
    return sessionId;
  }
  var parentUrl;
  var tabId;
  var frameId;
  var aufruf = new URLSearchParams(window.location.search);
  var imPopup = aufruf.get("popup") === "1";
  function schliessen() {
    if (imPopup) {
      if (window.parent !== window) {
        window.parent.postMessage({ "aiondaAktion": "popup-schliessen" }, window.location.origin);
      } else {
        window.close();
      }
      return;
    }
    eigeneSeiteSchliessen().catch((err) => console.warn("[Aionda Mail] Schlie\xDFen gescheitert:", err));
  }
  if (aufruf.has("tab")) {
    const tab = Number(aufruf.get("tab"));
    tabId = Number.isInteger(tab) ? tab : void 0;
    frameId = Number(aufruf.get("frame") ?? "0") || 0;
    parentUrl = aufruf.get("url") ?? void 0;
  }
  var p1 = browser.storage.sync.get();
  var appAccount;
  async function loadLocal() {
    if (safariAvailable()) {
      appAccount = await safariAccount();
      if (!appAccount) {
        throw new Error(browser.i18n.getMessage("errorSessionExpired"));
      }
      const account2 = appAccount;
      const check = async () => {
        if (document.hidden) {
          return;
        }
        const now = await safariAccount().catch(() => void 0);
        if (!now || now.revision !== account2.revision || now.id !== account2.id) {
          for (const id of ["email", "domain"]) {
            elById(id).replaceChildren();
          }
          elById("btn-create").disabled = true;
          const msg = elById("error_msg");
          msg.textContent = browser.i18n.getMessage("safariChanged");
          msg.style.display = "block";
          window.clearInterval(timer);
        }
      };
      const timer = window.setInterval(() => void check(), 3e3);
      window.addEventListener("focus", () => void check());
      return safariDefaults(account2);
    }
    return browser.storage.local.get(["domains", "real_emails", "session_id"]);
  }
  var p2 = loadLocal();
  browser.runtime.onMessage.addListener((message2) => {
    if (!Array.isArray(message2)) {
      return;
    }
    if (message2.length >= 4) {
      [parentUrl, , tabId, frameId] = message2;
    } else {
      console.error("Unexpected message format:", message2);
      return;
    }
    function closeOnParentTabRemoved(id) {
      if (id === tabId) {
        eigeneSeiteSchliessen().catch((error) => console.error("Fenster konnte nicht geschlossen werden:", error));
      }
    }
    if (!browser.tabs.onRemoved.hasListener(closeOnParentTabRemoved)) {
      browser.tabs.onRemoved.addListener(closeOnParentTabRemoved);
    }
  });
  var loginDetails = Promise.all([p1, p2]).then((result) => {
    const [sync, local] = result;
    const pairs = [["real_emails", "email"], ["domains", "domain"]];
    for (const [list, prop] of pairs) {
      const select = elById(prop);
      if (prop === "email") {
        const vaultOption = document.createElement("option");
        vaultOption.value = "vault";
        vaultOption.text = browser.i18n.getMessage("optionsInternalMailbox") || "Internal Mailbox";
        if (sync["default_email"] === "vault") {
          vaultOption.selected = true;
        }
        select.add(vaultOption);
      }
      const raw = local[list];
      const items = Array.isArray(raw) ? raw : Object.keys(raw || {});
      for (const item of items) {
        const option = document.createElement("option");
        option.value = option.text = item;
        if (item === sync[`default_${prop}`]) {
          option.selected = true;
        }
        select.add(option);
      }
    }
    let props = ["forwards", "expire"];
    for (const prop of props) {
      const key = `default_${prop}`;
      if (key in sync) {
        elById(prop).value = String(sync[key]);
      }
    }
    props = ["masq", "notify", "send"];
    for (const prop of props) {
      const key = `default_${prop}`;
      if (key in sync) {
        elById(prop).checked = Boolean(sync[key]);
      }
    }
    elById("disposable-name").value = mailFaker.localPart();
    return result;
  }).then((result) => {
    const [sync, local] = result;
    if (appAccount) {
      return {};
    }
    if (local.session_id) {
      console.log("[TrashMail] Using stored session_id");
      return { session_id: local.session_id };
    }
    if (isPAT2(sync["password"])) {
      return reauthAndGetSession().then((sessionId) => ({ session_id: sessionId }));
    }
    const data = {
      "cmd": "login",
      "fe-login-user": sync["username"],
      "fe-login-pass": sync["password"]
    };
    return callAPI(data).then((response) => {
      browser.storage.local.set({ "session_id": response.session_id });
      return response;
    });
  });
  var refreshedLogin = loginDetails.then(async (login) => {
    if (appAccount) {
      return login;
    }
    try {
      const refreshed = await refreshRealEmails(login.session_id);
      if (refreshed) {
        updateEmailSelect(elById("email"), refreshed);
        return { ...login, session_id: refreshed.sessionId };
      }
    } catch (error) {
      console.warn("[Aionda Mail] Address refresh failed:", error);
    }
    return login;
  });
  void refreshedLogin.catch(() => void 0);
  loginDetails.catch((error) => {
    if (safariAvailable()) {
      elById("btn-create").disabled = true;
      const message2 = elById("error_msg");
      message2.textContent = browser.i18n.getMessage("safariUnavailable");
      message2.style.display = "block";
    }
    console.warn("[TrashMail] Login for create-address failed:", error?.message ?? error);
  });
  async function addressManager() {
    try {
      await openAddressManagerAuthenticated();
      window.close();
    } catch (error) {
      const errorMsg = elById("error_msg");
      errorMsg.textContent = error.message || String(error);
      errorMsg.style.display = "block";
    }
  }
  async function createAddress(e) {
    e.preventDefault();
    const createButton = elById("btn-create");
    const progress = elById("progress");
    const error = elById("error_msg");
    createButton.disabled = true;
    progress.style.display = "block";
    error.style.display = "none";
    try {
      const login = await refreshedLogin;
      const form = new FormData(e.target);
      const data = {
        "cmd": "create_dea",
        "session_id": login["session_id"]
      };
      const destination = form.get("email");
      const isVault = destination === "vault";
      const json = {
        "data": {
          "disposable_name": form.get("disposable_name"),
          "disposable_domain": form.get("domain"),
          // Vault-Ziel: der Server erkennt "__VAULT__" in destination als
          // internes Postfach. NICHT leer lassen - sonst ersetzt der Server
          // es durch die Default-E-Mail (dann landet die DEA nicht im Vault).
          "destination": isVault ? "__VAULT__" : destination,
          "forwards": form.get("forwards"),
          "expire": form.get("expire"),
          // CAPTCHA-Option (Challenge-Response) wurde aus dem Addon entfernt
          // (zu komplex fuer Einsteiger) - neue DEAs immer ohne CS
          "cs": false,
          "masq": form.get("masq") || false,
          "notify": form.get("notify") || false,
          "vault": isVault,
          "website": form.get("send") ? parentUrl : ""
        }
      };
      if (appAccount) {
        await safariCreate(appAccount, json.data);
      } else {
        try {
          await callAPI(data, json);
        } catch (err) {
          if (isCreateDeaSessionError(err)) {
            data.session_id = await reauthAndGetSession();
            await callAPI(data, json);
          } else {
            throw err;
          }
        }
      }
      const address = [`${String(form.get("disposable_name"))}@${String(form.get("domain"))}`, parentUrl];
      if (!appAccount) {
        const [storage, orgDomain] = await Promise.all([
          browser.storage.local.get("previous_addresses"),
          getOrgDomainResolver()
        ]);
        const addresses = storage["previous_addresses"] || {};
        let domain;
        try {
          domain = orgDomain(new URL(parentUrl));
        } catch (e2) {
          console.error("Ung\xFCltige URL:", parentUrl, e2);
          domain = "mail.aionda.com";
        }
        if (domain in addresses) {
          addresses[domain].push(address);
        } else {
          addresses[domain] = [address];
        }
        await browser.storage.local.set({ "previous_addresses": addresses });
      }
      let pasted = true;
      try {
        const antwort = await browser.tabs.sendMessage(tabId, address[0], { "frameId": frameId });
        if (antwort && antwort.pasted === false) {
          pasted = false;
        }
      } catch (err) {
        console.warn("[Aionda Mail] Adresse konnte nicht ins Feld eingetragen werden:", err);
        pasted = false;
      }
      const menue = browser.runtime.sendMessage({
        action: "update_menu",
        tabId
      }).catch((err) => {
        console.warn("[Aionda Mail] Menue konnte nicht aktualisiert werden:", err);
      });
      if (!imPopup) {
        await menue;
      }
      if (!pasted) {
        error.innerText = browser.i18n.getMessage("errorAddressNotPasted", [address[0]]) || `The address ${address[0]} was created, but could not be inserted into the form. Please copy it manually.`;
        error.style.display = "block";
        progress.style.display = "none";
        createButton.disabled = false;
        showCopyButton(address[0]);
        return;
      }
      if (imPopup) {
        schliessen();
        return;
      }
      await eigeneSeiteSchliessen();
    } catch (msg) {
      error.innerText = msg instanceof Error ? msg.message : String(msg);
      if (safariAvailable()) {
        const settings = document.createElement("button");
        settings.type = "button";
        settings.textContent = browser.i18n.getMessage("optionsSettingsTitle");
        settings.onclick = () => {
          void browser.runtime.openOptionsPage();
        };
        error.append(document.createElement("br"), settings);
      }
      error.style.display = "block";
      progress.style.display = "none";
      createButton.disabled = false;
    }
  }
  var angezeigteAdresse = "";
  function showCopyButton(address) {
    angezeigteAdresse = address;
    showShareButton();
    const vorhanden = document.getElementById("btn-copy-address");
    if (vorhanden) {
      vorhanden.textContent = browser.i18n.getMessage("buttonCopyAddress") || "Copy address";
      return;
    }
    if (!navigator.clipboard) {
      return;
    }
    const button = document.createElement("button");
    button.id = "btn-copy-address";
    button.type = "button";
    button.className = "btn btn-secondary";
    button.textContent = browser.i18n.getMessage("buttonCopyAddress") || "Copy address";
    button.addEventListener("click", () => {
      navigator.clipboard.writeText(angezeigteAdresse).then(() => {
        button.textContent = browser.i18n.getMessage("addressCopied") || "Copied";
      }).catch((err) => {
        console.warn("[Aionda Mail] Kopieren gescheitert:", err);
      });
    });
    elById("error_msg").after(button);
  }
  function showShareButton() {
    if (!document.documentElement.classList.contains("ios") || typeof navigator.share !== "function" || document.getElementById("btn-share-address")) {
      return;
    }
    const button = document.createElement("button");
    button.id = "btn-share-address";
    button.type = "button";
    button.className = "btn btn-secondary";
    button.textContent = browser.i18n.getMessage("buttonShareAddress") || "Share address";
    button.addEventListener("click", () => {
      navigator.share({ "text": angezeigteAdresse }).catch((err) => {
        console.warn("[Aionda Mail] Teilen beendet:", err);
      });
    });
    elById("error_msg").after(button);
  }
  document.querySelector("form").addEventListener("submit", createAddress);
  elById("btn-address-manager").addEventListener("click", addressManager);
  elById("btn-close").addEventListener("click", () => {
    schliessen();
  });
  document.addEventListener("DOMContentLoaded", () => {
    if (imPopup) {
      document.body.classList.add("im-popup");
      return;
    }
    setTimeout(async () => {
      try {
        const card = document.querySelector(".card");
        const header = document.querySelector(".header");
        const container = document.querySelector(".container");
        const contentHeight = header.offsetHeight + container.offsetHeight + 40;
        const contentWidth = Math.max(card.offsetWidth + 40, 500);
        await fensterAnpassen((currentWindow) => {
          const chromeHeight = currentWindow.height - window.innerHeight;
          const chromeWidth = currentWindow.width - window.innerWidth;
          const newHeight = Math.min(contentHeight + chromeHeight, screen.availHeight - 100);
          const newWidth = Math.min(contentWidth + chromeWidth, 650);
          return {
            width: newWidth,
            height: newHeight,
            left: Math.round((screen.width - newWidth) / 2),
            top: Math.round((screen.height - newHeight) / 2)
          };
        });
      } catch (err) {
        console.log("[Create Address] Auto-resize failed:", err);
      }
    }, 100);
  });
})();
