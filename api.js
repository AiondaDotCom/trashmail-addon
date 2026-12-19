"use strict";
(() => {
  // trashmail-addon/ts/e-client.ts
  var HKDF_INFO = new TextEncoder().encode("trashmail-hybrid-kem-v1");

  // trashmail-addon/ts/connected-account.ts
  var api = () => globalThis.browser ?? chrome;
  var origins = /* @__PURE__ */ new Set(["https://mail.aionda.com", "https://dev.mail.aionda.com"]);
  function valid(value) {
    const account2 = value;
    return typeof account2?.username === "string" && account2.username.length > 0 && typeof account2.token === "string" && /^addon_[A-Za-z0-9_-]{43}$/.test(account2.token) && typeof account2.baseUrl === "string" && origins.has(account2.baseUrl);
  }
  async function connectedAccount() {
    const { connectedAccount: account2 } = await api().storage.local.get("connectedAccount");
    return valid(account2) ? account2 : void 0;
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
    const valid2 = typeof old.username === "string" && Boolean(old.username) && typeof old.password === "string" && old.password.startsWith("tmpat_");
    const result = await native({ action: "accounts", ...migrating ? {
      manual: local.safariAccount === "manual",
      invalid: !valid2 && Boolean(old.username || old.password),
      ...valid2 ? { username: old.username, pat: old.password } : {}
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

  // trashmail-addon/ts/api.ts
  var browser = globalThis.browser ?? chrome;
  var DEFAULT_API_URL = "https://mail.aionda.com";
  var apiBaseUrl = DEFAULT_API_URL;
  var apiPublicKeys = /* @__PURE__ */ new Map();
  var apiKeysLoaded = false;
  function detectAddonBrowser() {
    const ua = navigator.userAgent;
    if (ua.includes("Firefox/")) {
      return "firefox";
    }
    if (ua.includes("Edg/")) {
      return "edge";
    }
    if (ua.includes("OPR/")) {
      return "opera";
    }
    if (ua.includes("Chrome/")) {
      return "chrome";
    }
    if (ua.includes("Safari/")) {
      return "safari";
    }
    return "other";
  }
  function apiBase64ToArrayBuffer(base64) {
    const binaryString = atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes.buffer;
  }
  async function loadApiPublicKeys() {
    if (apiKeysLoaded) {
      return true;
    }
    try {
      const response = await fetch(browser.runtime.getURL("public_key.json"));
      if (!response.ok) {
        console.warn("[API] public_key.json not found - signature verification disabled");
        return false;
      }
      const keyData = await response.json();
      for (const [keyId, keyInfo] of Object.entries(keyData.keys)) {
        try {
          const keyBuffer = apiBase64ToArrayBuffer(keyInfo.public_key);
          const cryptoKey = await crypto.subtle.importKey(
            "spki",
            keyBuffer,
            { name: "Ed25519" },
            false,
            ["verify"]
          );
          apiPublicKeys.set(keyId, {
            cryptoKey,
            validUntil: new Date(keyInfo.valid_until)
          });
        } catch (err) {
          console.error(`[API] Failed to import key ${keyId}:`, err);
        }
      }
      apiKeysLoaded = apiPublicKeys.size > 0;
      return apiKeysLoaded;
    } catch (err) {
      console.error("[API] Failed to load public keys:", err);
      return false;
    }
  }
  async function verifyApiResponse(body, signature, timestamp, keyId) {
    const keyInfo = apiPublicKeys.get(keyId);
    if (!keyInfo) {
      return { valid: false, reason: `Unknown key ID: ${keyId}` };
    }
    if (/* @__PURE__ */ new Date() > keyInfo.validUntil) {
      return { valid: false, reason: `Key ${keyId} expired` };
    }
    const timestampDate = new Date(Number(timestamp) * 1e3);
    const ageSeconds = Math.abs((Date.now() - timestampDate.getTime()) / 1e3);
    if (ageSeconds > 300) {
      return { valid: false, reason: `Timestamp too old: ${ageSeconds}s` };
    }
    const dataToVerify = `${body}|${timestamp}`;
    const dataBuffer = new TextEncoder().encode(dataToVerify);
    const signatureBuffer = apiBase64ToArrayBuffer(signature);
    try {
      const valid2 = await crypto.subtle.verify(
        { name: "Ed25519" },
        keyInfo.cryptoKey,
        signatureBuffer,
        dataBuffer
      );
      return {
        valid: valid2,
        reason: valid2 ? null : "Signature mismatch - possible MITM attack!"
      };
    } catch (err) {
      return { valid: false, reason: `Verification error: ${err.message}` };
    }
  }
  async function loadApiBaseUrl() {
    try {
      const result = await browser.storage.local.get("debugApiUrl");
      if (result.debugApiUrl) {
        apiBaseUrl = result.debugApiUrl;
        console.log("[TrashMail Debug] Using custom API URL:", apiBaseUrl);
      }
    } catch (e) {
    }
  }
  loadApiBaseUrl();
  var PREFIXES = ["abs", "aby", "ace", "act", "add", "ado", "ads", "aft", "age", "ago", "aid", "ail", "aim", "air", "ait", "ale", "all", "amp", "and", "ant", "any", "ape", "apt", "arc", "are", "ark", "arm", "art", "ash", "ask", "asp", "ate", "auk", "awe", "awl", "awn", "axe", "azo", "baa", "bad", "bag", "bah", "bam", "ban", "bar", "bat", "bay", "bed", "bee", "beg", "bet", "bey", "bib", "bid", "big", "bin", "bio", "bit", "boa", "bob", "bod", "bog", "boo", "bop", "bot", "bow", "box", "boy", "bra", "bro", "bub", "bud", "bug", "bum", "bun", "bus", "but", "buy", "bye", "cab", "cad", "cam", "can", "cap", "car", "cat", "caw", "cee", "cha", "chi", "cob", "cod", "cog", "con", "coo", "cop", "cot", "cow", "cox", "coy", "cry", "cub", "cud", "cue", "cup", "cur", "cut", "dab", "dad", "dag", "dam", "day", "dee", "den", "dew", "dib", "did", "die", "dig", "dim", "din", "dip", "doe", "dog", "don", "doo", "dop", "dot", "dry", "dub", "dud", "due", "dug", "duh", "dun", "duo", "dux", "dye", "ear", "eat", "ebb", "eel", "egg", "ego", "eke", "elf", "elk", "elm", "emo", "emu", "end", "eon", "era", "erg", "err", "eve", "ewe", "eye", "fab", "fad", "fag", "fan", "far", "far", "fat", "fax", "fay", "fed", "fee", "fen", "few", "fey", "fez", "fib", "fie", "fig", "fin", "fir", "fit", "fix", "fly", "fob", "foe", "fog", "fon", "fop", "for", "fox", "fry", "fun", "fur", "gab", "gag", "gak", "gal", "gap", "gas", "gaw", "gay", "gee", "gel", "gem", "get", "gig", "gil", "gin", "git", "gnu", "gob", "God", "goo", "got", "gum", "gun", "gut", "guy", "gym", "had", "hag", "hal", "ham", "has", "hat", "hay", "hem", "hen", "her", "hew", "hex", "hey", "hid", "him", "hip", "his", "hit", "hoe", "hog", "hop", "hot", "how", "hoy", "hub", "hue", "hug", "hug", "huh", "hum", "hut", "ice", "ick", "icy", "ilk", "ill", "imp", "ink", "inn", "ion", "ire", "irk", "ism", "its", "jab", "jag", "jah", "jak", "jam", "jap", "jar", "jaw", "jay", "jem", "jet", "Jew", "jib", "jig", "job", "joe", "jog", "jon", "jot", "joy", "jug", "jus", "jut", "keg", "key", "kid", "kin", "kit", "koa", "kob", "koi", "lab", "lad", "lag", "lap", "law", "lax", "lay", "lea", "led", "leg", "lei", "let", "lew", "lid", "lie", "lip", "lit", "lob", "log", "loo", "lop", "lot", "low", "lug", "lux", "lye", "mac", "mad", "mag", "man", "map", "mar", "mat", "maw", "max", "may", "men", "met", "mic", "mid", "mit", "mix", "mob", "mod", "mog", "mom", "mon", "moo", "mop", "mow", "mud", "mug", "mum", "nab", "nag", "nap", "nay", "nee", "neo", "net", "new", "nib", "nil", "nip", "nit", "nix", "nob", "nod", "nog", "nor", "not", "now", "nub", "nun", "nut", "oaf", "oak", "oar", "oat", "odd", "ode", "off", "oft", "ohm", "oil", "old", "ole", "one", "opt", "orb", "ore", "our", "out", "out", "ova", "owe", "owl", "own", "pac", "pad", "pal", "pan", "pap", "par", "pat", "paw", "pax", "pay", "pea", "pee", "peg", "pen", "pep", "per", "pet", "pew", "pic", "pie", "pig", "pin", "pip", "pit", "pix", "ply", "pod", "pog", "poi", "poo", "pop", "pot", "pow", "pox", "pro", "pry", "pub", "pud", "pug", "pun", "pup", "pus", "put", "pyx", "qat", "qua", "quo", "rad", "rag", "ram", "ran", "rap", "rat", "raw", "ray", "red", "rib", "rid", "rig", "rim", "rip", "rob", "roc", "rod", "roe", "rot", "row", "rub", "rue", "rug", "rum", "run", "rut", "rye", "sac", "sad", "sag", "sap", "sat", "saw", "sax", "say", "sea", "sec", "see", "set", "sew", "sex", "she", "shy", "sic", "sim", "sin", "sip", "sir", "sis", "sit", "six", "ski", "sky", "sly", "sob", "sod", "som", "son", "sop", "sot", "sow", "soy", "spa", "spy", "sty", "sub", "sue", "sum", "sun", "sun", "sup", "tab", "tad", "tag", "tam", "tan", "tap", "tar", "tat", "tax", "tea", "tee", "ten", "the", "tic", "tie", "til", "tin", "tip", "tit", "toe", "toe", "tom", "ton", "too", "top", "tot", "tow", "toy", "try", "tub", "tug", "tui", "tut", "two", "ugh", "uke", "ump", "urn", "use", "van", "vat", "vee", "vet", "vex", "via", "vie", "vig", "vim", "voe", "vow", "wad", "wag", "wan", "war", "was", "wax", "way", "web", "wed", "wee", "wen", "wet", "who", "why", "wig", "win", "wit", "wiz", "woe", "wog", "wok", "won", "woo", "wow", "wry", "wye", "yak", "yam", "yap", "yaw", "yay", "yea", "yen", "yep", "yes", "yet", "yew", "yip", "you", "yow", "yum", "yup", "zag", "zap", "zed", "zee", "zen", "zig", "zip", "zit", "zoa", "zoo"];
  var SESSION_HEADER = "X-TrashMail-Session";
  function buildApiRequest(baseUrl, data, json, lang, client, clientVersion) {
    const { cmd, session_id: sessionId, ...rest } = data;
    const params = new URLSearchParams();
    params.append("cmd", String(cmd ?? ""));
    params.append("lang", lang);
    params.append("client", client);
    params.append("client_version", clientVersion);
    const headers = { "Content-Type": "application/json" };
    if (sessionId !== void 0 && sessionId !== null && sessionId !== "") {
      headers[SESSION_HEADER] = String(sessionId);
    }
    const hasRest = Object.keys(rest).length > 0;
    const bodyObject = hasRest ? { ...rest, ...json ?? {} } : json;
    return {
      url: `${baseUrl}/?api=1&${params.toString()}`,
      headers,
      body: JSON.stringify(bodyObject)
    };
  }
  async function callAPI(data, json = null) {
    await loadApiPublicKeys();
    const request = buildApiRequest(
      apiBaseUrl,
      data,
      json,
      (browser.i18n.getUILanguage?.() ?? navigator.language).substr(0, 2),
      `addon-${detectAddonBrowser()}`,
      browser.runtime.getManifest().version
    );
    const fetchOptions = { "method": "POST", "headers": new Headers(request.headers), "body": request.body, "credentials": "omit" };
    const response = await fetch(request.url, fetchOptions);
    if (!response.ok) {
      let serverMessage = "";
      let serverErrorCode;
      let serverRemaining;
      try {
        const errorBody = JSON.parse(await response.text());
        serverMessage = errorBody.msg ?? "";
        serverErrorCode = errorBody.error_code;
        serverRemaining = errorBody.remaining_seconds;
      } catch {
      }
      const error2 = new Error(serverMessage || `${response.status} ${response.statusText} Error occurred.`);
      error2.errorCode = serverErrorCode;
      error2.httpStatus = response.status;
      error2.remainingSeconds = serverRemaining;
      throw error2;
    }
    const signature = response.headers.get("x-aionda-signature");
    const timestamp = response.headers.get("x-aionda-timestamp");
    const keyId = response.headers.get("x-aionda-key-id");
    const bodyText = await response.text();
    if (apiKeysLoaded && signature && timestamp && keyId) {
      const isDev = apiBaseUrl.includes("dev.mail.aionda.com");
      const expectedKeyPrefix = isDev ? "dev-" : "prod-";
      if (!keyId.startsWith(expectedKeyPrefix)) {
        console.error(`[API] SECURITY WARNING: Key ID mismatch! Expected ${expectedKeyPrefix}* but got ${keyId}`);
        const error2 = new Error("Security Error: Invalid key for this server");
        error2.securityError = true;
        throw error2;
      }
      const verification = await verifyApiResponse(bodyText, signature, timestamp, keyId);
      if (!verification.valid) {
        console.error("[API] SECURITY WARNING: Signature verification failed!", verification.reason);
        const error2 = new Error(`Security Error: ${verification.reason}`);
        error2.securityError = true;
        error2.reason = verification.reason;
        throw error2;
      }
      console.log(`[API] Response signature verified (Key: ${keyId})`);
    } else if (signature || timestamp || keyId) {
      console.warn("[API] Incomplete signature headers - skipping verification");
    }
    let jsonResponse;
    try {
      jsonResponse = JSON.parse(bodyText);
    } catch (e) {
      throw new Error("Invalid JSON response from server");
    }
    let msg = jsonResponse["message"];
    if (msg === void 0) {
      msg = jsonResponse["msg"];
    }
    if (msg === void 0) {
      msg = jsonResponse["data"];
    }
    const dataField = jsonResponse["data"];
    if (dataField && dataField["requires_2fa"]) {
      const error2 = new Error(dataField["pat_hint"] || msg || "2FA required. Please create a Personal Access Token in the Aionda Mail Manager and use it as password.");
      error2.requires_2fa = true;
      error2.url = dataField["url"];
      error2.extension_html = dataField["extension_html"];
      throw error2;
    }
    if (jsonResponse["success"]) {
      return msg;
    }
    let errorText;
    if (typeof msg === "string" && msg.trim() !== "") {
      errorText = msg;
    } else {
      const errorCode = jsonResponse["error_code"];
      const AUTH_ERROR_CODES = [2, 3, 5, 10, 61];
      if (typeof errorCode === "number" && AUTH_ERROR_CODES.includes(errorCode)) {
        errorText = browser.i18n.getMessage("errorSessionExpired") || "Your session has expired. Please log in again via the extension options.";
      } else {
        errorText = browser.i18n.getMessage("errorGenericServer") || `The server returned an error${errorCode !== void 0 ? ` (code ${errorCode})` : ""}. Please log in again via the extension options.`;
      }
    }
    const error = new Error(errorText);
    if (jsonResponse["error_code"] !== void 0) {
      error.errorCode = jsonResponse["error_code"];
    }
    throw error;
  }
  function isPAT(password) {
    return Boolean(password) && typeof password === "string" && password.startsWith("tmpat_") && password.length > 6;
  }
  async function getApiBaseUrl() {
    try {
      const result = await browser.storage.local.get("debugApiUrl");
      if (result.debugApiUrl) {
        return result.debugApiUrl;
      }
    } catch (e) {
    }
    return DEFAULT_API_URL;
  }
  function createAccessToken(sessionId, tokenName) {
    const data = {
      "cmd": "create_access_token",
      "session_id": sessionId
    };
    const json = {
      "name": tokenName
    };
    return callAPI(data, json).then((result) => {
      if (result && result.token) {
        return result.token;
      }
      throw new Error("Failed to create access token");
    });
  }
  async function classicLoginRequest(username, secret, options = {}) {
    if (!options.establishBrowserSession) {
      return callAPI({ "cmd": "login", "fe-login-user": username, "fe-login-pass": secret });
    }
    const baseUrl = await getApiBaseUrl();
    const lang = (browser.i18n.getUILanguage?.() ?? navigator.language).substr(0, 2);
    const response = await fetch(`${baseUrl}/?api=1&cmd=login&lang=${lang}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ "fe-login-user": username, "fe-login-pass": secret })
    });
    const result = JSON.parse(await response.text());
    if (result.error || result.success === false) {
      const error = new Error(result.msg || result.error || "Login failed");
      if (result.error_code !== void 0) {
        error.errorCode = result.error_code;
      }
      throw error;
    }
    return result;
  }
  async function loginWithStoredPat(username, token, options = {}) {
    const opaqueLogin = typeof addonOpaqueClient !== "undefined" ? () => addonOpaqueClient.patOpaqueLogin(username, token, options) : null;
    const classicLogin = () => classicLoginRequest(username, token, options);
    let opaqueEnabled = false;
    if (opaqueLogin) {
      try {
        opaqueEnabled = (await addonOpaqueClient.checkOpaqueEnabled(username)).opaque_enabled;
      } catch (e) {
        console.warn("[API] opaque_check failed, trying classic PAT login:", e);
      }
    }
    const primary = opaqueEnabled && opaqueLogin ? opaqueLogin : classicLogin;
    const fallback = opaqueEnabled && opaqueLogin ? classicLogin : opaqueLogin;
    try {
      return await primary();
    } catch (primaryError) {
      if (!fallback) {
        throw primaryError;
      }
      try {
        return await fallback();
      } catch {
        throw primaryError;
      }
    }
  }
  function isBlockedRequest(error) {
    return error instanceof TypeError;
  }
  async function openAddressManagerAuthenticated() {
    const account2 = await connectedAccount();
    if (account2) {
      await browser.tabs.create({ url: `${account2.baseUrl}/?cmd=manager` });
      return;
    }
    const lang = (browser.i18n.getUILanguage?.() ?? navigator.language).substr(0, 2);
    const sync = await (browser.storage.sync ?? browser.storage.local).get(["username", "password"]);
    const username = sync.username;
    const password = sync.password;
    if (safariAvailable() || !username || !password) {
      const app = await safariAccount();
      if (app) {
        await browser.tabs.create({ url: `https://${app.host}/?cmd=manager&lang=${lang}` });
        return;
      }
      throw new Error(browser.i18n.getMessage("errorSessionExpired") || 'Your session has expired. Please use "Switch login" to log in again.');
    }
    const baseUrl = await getApiBaseUrl();
    try {
      if (isPAT(password)) {
        await loginWithStoredPat(username, password, { establishBrowserSession: true });
      } else {
        await classicLoginRequest(username, password, { establishBrowserSession: true });
      }
    } catch (error) {
      if (!isBlockedRequest(error)) {
        throw error;
      }
      console.warn("[API] Cookie login for the manager was blocked, opening it without:", error.message);
    }
    await browser.tabs.create({ "url": `${baseUrl}/?cmd=manager&lang=${lang}` });
  }
  Object.assign(globalThis, { callAPI, isPAT, createAccessToken, getApiBaseUrl, loadApiBaseUrl, PREFIXES, DEFAULT_API_URL, openAddressManagerAuthenticated, loginWithStoredPat });
  Object.defineProperty(globalThis, "API_BASE_URL", {
    get: () => apiBaseUrl,
    set: (value) => {
      apiBaseUrl = value;
    }
  });
})();
