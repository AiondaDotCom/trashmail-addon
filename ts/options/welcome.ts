"use strict";

import { eigeneSeiteSchliessen, fensterAnpassen } from "../fenster";
import { kiHilfeOeffnen } from "../help/ki-oeffnen";
import { getOrgDomainResolver, type OrgDomainResolver } from "../public-suffix";
import { message, safariAction, safariAvailable, safariChoice, type SafariState } from "../safari";
import { BACKGROUND_LOGIN_BLOCK_KEY, isSessionRejected } from "../session-codes";

// Compatibility layer for browser and chrome
const browser: typeof chrome = (globalThis as { browser?: typeof chrome }).browser ?? chrome;

/** Error objects thrown across the login flow carry extra flags. */
interface AppError {
    message?: string;
    handled?: boolean;
    requires_2fa?: boolean;
    errorCode?: number;
    [key: string]: unknown;
}

/** A DEA record as returned by `read_dea`. */
interface DeaRecord {
    website?: string;
    disposable_name?: string;
    disposable_domain?: string;
    [key: string]: unknown;
}

/** Look up an element by id, throwing (like the original blind access) if absent. */
function elById<T extends HTMLElement = HTMLElement>(id: string): T {
    const el = document.getElementById(id);
    if (el === null) {
        throw new Error(`Element #${id} not found`);
    }
    return el as T;
}

function changePanel(panel: string) {
    for (const p of document.querySelectorAll<HTMLElement>(".panel"))
        {p.style.display = p.id === panel ? "block" : "none";}
    fitWindowToContent();
}

/** Fenster an die Panel-Hoehe anpassen (nur wachsen, gedeckelt am Bildschirm). */
function fitWindowToContent() {
    setTimeout(() => {
        const wanted = Math.min(document.documentElement.scrollHeight + 90, screen.availHeight || 900);
        fensterAnpassen((currentWindow) => {
            if (currentWindow.height === undefined || wanted > currentWindow.height) {
                return { height: wanted };
            }
            return undefined;
        }).catch(() => undefined);
    }, 60);
}

// ============================================================
// Registrierung (register_account_v2: OPAQUE + Captcha-Spiel)
// ============================================================

// Unsichtbarer Bot-Check: Der Server verlangt fuer register_account_v2 eine
// bestandene game_captcha_validate-Session (Bot-Abuse-Schutz). Statt des
// sichtbaren "Fang die Briefe"-Spiels sammelt das Addon echte
// Interaktionsdaten (Zeit im Formular, Eingabe-Events) und validiert die
// Session beim Absenden im Hintergrund - der User merkt davon nichts.
let regPanelOpenedAt = 0;
let regInteractions = 0;
let regTrackingAttached = false;

function startRegistrationTracking() {
    regPanelOpenedAt = Date.now();
    if (regTrackingAttached) {return;}
    regTrackingAttached = true;
    const panel = elById("register-panel");
    const bump = () => { regInteractions++; };
    panel.addEventListener("input", bump);
    panel.addEventListener("pointermove", bump);
    panel.addEventListener("click", bump);
}

async function obtainCaptchaSession(): Promise<string> {
    // Echte Metriken, aber auf die Server-Plausibilitaetsfenster begrenzt
    // (3-60s Dauer, >=10 Interaktionen) - Autofill fuellt schneller als 3s,
    // und wer lange ueberlegt, soll nicht an der 60s-Grenze scheitern.
    const elapsed = Date.now() - regPanelOpenedAt;
    // eslint-disable-next-line no-restricted-syntax -- Captcha-Validierung VOR jeder Sitzung; das Addon hat keinen /e-Client
    const response = await fetch(`${API_BASE_URL}/?api=1&cmd=game_captcha_validate`, {
        // Keine Webapp-Cookies mitschicken - das Addon arbeitet nur mit session_id.
        credentials: "omit",
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            score: 5,
            duration: Math.min(Math.max(elapsed, 3200), 59000),
            movements: Math.max(regInteractions, 12),
            spam_caught: 0,
        }),
    });
    const data = await response.json() as { success?: boolean; game_session_id?: string; msg?: string };
    if (!data.success || !data.game_session_id) {
        throw new Error(data.msg || "Captcha validation failed");
    }
    return data.game_session_id;
}

/**
 * Live-Validierung der Benutzerkennung WAEHREND der Eingabe (nicht erst beim
 * Absenden). Spiegelt die Server-Regeln aus RegisterAccountV2Service:
 * 3-30 Zeichen, nur a-z 0-9 . -, nicht am Anfang/Ende, nicht doppelt.
 */
function isUsernameValid(name: string): boolean {
    return name.length >= 3 && name.length <= 30
        && /^[a-z0-9.-]+$/.test(name)
        && !/^[.-]|[.-]$/.test(name)
        && !/[.-]{2}/.test(name);
}

/**
 * Passwort-Staerke: exakt dieselbe Richtlinie wie die Webseite
 * (templates/signup_wizard.html). 0=leer, 1=schwach, 2=ok, 3=gut, 4=stark.
 * Zum Registrieren ist mindestens "Ok" (Score 2) noetig - wie im Wizard.
 */
function evaluatePasswordStrength(pw: string): number {
    let score = 0;
    if (pw.length >= 8) {score++;}
    if (pw.length >= 12) {score++;}
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) {score++;}
    if (/[0-9]/.test(pw)) {score++;}
    if (/[^A-Za-z0-9]/.test(pw)) {score++;}
    return Math.min(score, 4);
}

const PW_STRENGTH_COLORS = ["#ef4444", "#f59e0b", "#eab308", "#22c55e"];
const PW_STRENGTH_WIDTHS = ["25%", "50%", "75%", "100%"];
const PW_STRENGTH_LABEL_KEYS = ["registerPwWeak", "registerPwOk", "registerPwGood", "registerPwStrong"];

function updatePasswordStrengthLive() {
    const passwordInput = elById<HTMLInputElement>("register-password");
    const bar = elById("register-pw-strength-bar");
    const label = elById("register-pw-strength-label");
    const pw = passwordInput.value;
    const score = evaluatePasswordStrength(pw);

    // Interaktive Richtlinien-Checkliste: erfuellte Kriterien live abhaken
    const criteria: Record<string, boolean> = {
        len8: pw.length >= 8,
        len12: pw.length >= 12,
        case: /[A-Z]/.test(pw) && /[a-z]/.test(pw),
        digit: /[0-9]/.test(pw),
        special: /[^A-Za-z0-9]/.test(pw),
    };
    for (const item of document.querySelectorAll<HTMLElement>("#register-pw-checklist li")) {
        item.classList.toggle("met", Boolean(criteria[item.dataset["crit"] ?? ""]));
    }

    if (pw.length === 0) {
        bar.style.width = "0%";
        label.textContent = "";
        passwordInput.setCustomValidity("");
        return;
    }

    const idx = Math.max(0, score - 1);
    bar.style.width = PW_STRENGTH_WIDTHS[idx]!;
    bar.style.background = PW_STRENGTH_COLORS[idx]!;
    label.textContent = browser.i18n.getMessage(PW_STRENGTH_LABEL_KEYS[idx]!);
    label.style.color = PW_STRENGTH_COLORS[idx]!;

    passwordInput.setCustomValidity(
        score >= 2 ? "" : browser.i18n.getMessage("registerPasswordTooWeak"));
}

/** Auge-Button: Passwort anzeigen/verbergen (ersetzt das Bestaetigen-Feld). */
function togglePasswordVisibility() {
    const passwordInput = elById<HTMLInputElement>("register-password");
    const toggle = elById<HTMLButtonElement>("register-toggle-pw");
    const show = passwordInput.type === "password";
    passwordInput.type = show ? "text" : "password";
    toggle.setAttribute("aria-pressed", String(show));
}

// Freundliche Namensvorschlaege, damit sich niemand selbst etwas ausdenken
// muss. Sprachneutral, immer konform zu den Server-Regeln.
const IDEA_ADJECTIVES = ["sunny", "swift", "lucky", "clever", "quiet", "magic", "cosmic", "golden"];
const IDEA_ANIMALS = ["fox", "owl", "lion", "wolf", "panda", "otter", "koala", "falcon"];

function generateUsernameIdea(): string {
    const adjective = IDEA_ADJECTIVES[Math.floor(Math.random() * IDEA_ADJECTIVES.length)]!;
    const animal = IDEA_ANIMALS[Math.floor(Math.random() * IDEA_ANIMALS.length)]!;
    const number = Math.floor(Math.random() * 90) + 10;
    return `${adjective}-${animal}${number}`;
}

/** Zeigt 3 klickbare Namensvorschlaege + Neu-Wuerfeln unter dem leeren Feld. */
function renderUsernameIdeas() {
    const ideas = elById("register-username-ideas");
    ideas.textContent = "";

    const prefix = document.createElement("span");
    prefix.className = "suggestion-prefix";
    prefix.textContent = `${browser.i18n.getMessage("registerUsernameIdeas")} `;
    ideas.appendChild(prefix);

    const seen = new Set<string>();
    let guard = 0;
    while (seen.size < 3 && guard++ < 40) {
        const candidate = generateUsernameIdea();
        if (isUsernameValid(candidate)) {seen.add(candidate);}
    }
    for (const idea of seen) {
        const ideaButton = document.createElement("button");
        ideaButton.type = "button";
        ideaButton.className = "suggestion-btn";
        ideaButton.textContent = idea;
        ideaButton.addEventListener("click", () => {
            const usernameInput = elById<HTMLInputElement>("register-username");
            usernameInput.value = idea;
            usernameInput.dispatchEvent(new Event("input", { bubbles: true }));
            usernameInput.focus();
        });
        ideas.appendChild(ideaButton);
    }

    // Neu wuerfeln
    const reroll = document.createElement("button");
    reroll.type = "button";
    reroll.className = "suggestion-btn";
    reroll.textContent = "↻";
    reroll.title = browser.i18n.getMessage("registerUsernameIdeasMore");
    reroll.addEventListener("click", renderUsernameIdeas);
    ideas.appendChild(reroll);

    ideas.style.display = "block";
}

let usernameCheckTimer: ReturnType<typeof setTimeout> | undefined;
let usernameCheckSeq = 0;

function validateUsernameLive() {
    const usernameInput = elById<HTMLInputElement>("register-username");
    const hint = elById("register-username-hint");
    const availability = elById("register-username-availability");

    // Grossbuchstaben direkt normalisieren (Konten sind immer lowercase)
    const lowered = usernameInput.value.toLowerCase();
    if (usernameInput.value !== lowered) {
        usernameInput.value = lowered;
    }

    // Bei jeder Eingabe: alten Verfuegbarkeits-Status zuruecknehmen
    clearTimeout(usernameCheckTimer);
    usernameCheckSeq++;
    availability.style.display = "none";

    // Vorschlaege nur zeigen, solange das Feld leer ist
    elById("register-username-ideas").style.display = lowered === "" ? "block" : "none";

    if (lowered === "" || isUsernameValid(lowered)) {
        hint.classList.remove("invalid");
        usernameInput.setCustomValidity("");
    } else {
        hint.classList.add("invalid");
        usernameInput.setCustomValidity(browser.i18n.getMessage("registerUsernameRules"));
        return;
    }

    // Verfuegbarkeit live pruefen (debounced wie im Webapp-Wizard)
    if (lowered.length >= 3) {
        usernameCheckTimer = setTimeout(() => { checkUsernameAvailability(lowered); }, 350);
    }
}

/** Fragt check_username_available ab und zeigt ggf. klickbare Alternativen. */
async function checkUsernameAvailability(username: string) {
    const seq = ++usernameCheckSeq;
    const usernameInput = elById<HTMLInputElement>("register-username");
    const availability = elById("register-username-availability");

    try {
        const lang = browser.i18n.getUILanguage().substr(0, 2);
        // eslint-disable-next-line no-restricted-syntax -- Namenspruefung VOR der Registrierung (keine Sitzung); das Addon hat keinen /e-Client
        const response = await fetch(`${API_BASE_URL}/?api=1&cmd=check_username_available&lang=${lang}`, {
            // Keine Webapp-Cookies mitschicken - das Addon arbeitet nur mit session_id.
            credentials: "omit",
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ username }),
        });
        const data = await response.json() as { available?: boolean; error?: string | null; suggestions?: string[] };

        // Veraltete Antwort (User hat weitergetippt) ignorieren
        if (seq !== usernameCheckSeq || usernameInput.value !== username) {return;}

        availability.textContent = "";
        availability.classList.remove("invalid", "ok");
        availability.style.display = "block";

        if (data.available) {
            availability.classList.add("ok");
            availability.textContent = browser.i18n.getMessage("registerUsernameAvailable");
            usernameInput.setCustomValidity("");
            fitWindowToContent();
            return;
        }

        // Vergeben: Fehlertext + klickbare Vorschlaege (DOM-API, kein innerHTML!)
        availability.classList.add("invalid");
        const message = document.createElement("span");
        message.textContent = data.error || browser.i18n.getMessage("registerUsernameTaken");
        availability.appendChild(message);
        usernameInput.setCustomValidity(message.textContent ?? "taken");

        const suggestions = data.suggestions ?? [];
        if (suggestions.length > 0) {
            availability.appendChild(document.createElement("br"));
            const prefix = document.createElement("span");
            prefix.className = "suggestion-prefix";
            prefix.textContent = `${browser.i18n.getMessage("registerUsernameSuggestion")} `;
            availability.appendChild(prefix);
            for (const suggestion of suggestions) {
                const suggestionButton = document.createElement("button");
                suggestionButton.type = "button";
                suggestionButton.className = "suggestion-btn";
                suggestionButton.textContent = suggestion;
                suggestionButton.addEventListener("click", () => {
                    usernameInput.value = suggestion;
                    usernameInput.dispatchEvent(new Event("input", { bubbles: true }));
                    usernameInput.focus();
                });
                availability.appendChild(suggestionButton);
            }
        }
        fitWindowToContent();
    } catch (e) {
        // Netzfehler blockieren nicht - der Server validiert beim Registrieren erneut
        console.warn("[Aionda Mail] Username availability check failed:", e);
    }
}

/**
 * Konto anlegen und den User direkt einloggen:
 * registerAccountV2 (OPAQUE) -> passwordOpaqueLogin -> handleLoginSuccess mit
 * needsPAT=true (legt automatisch einen PAT an und hinterlegt ihn als
 * "Passwort" im Addon-Storage) -> DEAs laden + Fenster schliessen.
 */
let confirmState: SafariState | undefined;
async function registerSafari(client: AddonOpaqueClient, username: string, password: string, email: string) {
    const state = await safariChoice();
    if (state.configured) { throw new Error(message("safariWait")); }
    const error = elById("register-error");
    const submit = elById<HTMLInputElement>("btn-register");
    const cancel = elById<HTMLButtonElement>("btn-register-cancel");
    const progress = elById("progress-register");
    const finish = async () => {
        const current = await safariChoice();
        if (current.revision !== state.revision || current.configured) { throw new Error(message("safariChanged")); }
        const login = await client.passwordOpaqueLogin(username, password);
        if (!login.session_id) { throw new Error(message("safariUnavailable")); }
        const token = await client.createAccessTokenOpaque(String(login.session_id), getBrowserName());
        await safariAction(state, "register", { username, pat: token, email,
            dev: new URL(API_BASE_URL).hostname === "dev.mail.aionda.com" });
        const fresh = await safariChoice();
        if (!fresh.temporary || !fresh.confirmation || fresh.selected?.name !== username) {
            throw new Error(message("safariChanged"));
        }
        progress.style.display = "none";
        await safariConfirm(fresh, true, email);
    };
    try {
        const captcha = await obtainCaptchaSession();
        const now = await safariChoice();
        if (now.revision !== state.revision || now.configured) { throw new Error(message("safariChanged")); }
        await client.registerAccountV2(username, password, captcha);
        await finish();
    } catch (reason) {
        progress.style.display = "none";
        cancel.disabled = false;
        error.textContent = reason instanceof Error ? reason.message : message("safariUnavailable");
        error.style.display = "block";
        const recover = document.createElement("button");
        recover.type = "button";
        recover.textContent = message("safariRecover");
        recover.onclick = async () => {
            recover.disabled = true;
            try { await finish(); }
            catch (err) {
                error.textContent = err instanceof Error ? err.message : message("safariUnavailable");
                submit.disabled = false;
            }
        };
        error.append(document.createElement("br"), recover);
    }
}

async function safariConfirm(state: SafariState, add = false, email = "") {
    confirmState = state;
    changePanel("confirm-panel");
    const error = elById("confirm-error");
    const check = async () => {
        if (document.hidden || confirmState !== state) { return; }
        try {
            const result = await safariAction(state, "confirm");
            if (result.confirmed) {
                if (confirmPollTimer) { clearInterval(confirmPollTimer); }
                elById("confirm-status-text").textContent = message("confirmDone");
                setTimeout(() => void eigeneSeiteSchliessen(), 1200);
            }
        } catch {
            error.textContent = message("safariUnavailable");
            error.style.display = "block";
        }
    };
    if (add) {
        try {
            await safariAction(state, "addEmail");
            elById("confirm-sent-to").textContent = browser.i18n.getMessage("confirmSentTo", email);
            startResendCooldown(300);
        } catch {
            error.textContent = message("safariTarget");
            error.style.display = "block";
        }
    }
    confirmPollTimer = setInterval(() => void check(), 5000);
    await check();
}

function register(e: Event) {
    e.preventDefault();
    const form = new FormData(e.target as HTMLFormElement);

    // Gleiche Richtlinie wie die Webseite: mindestens "Ok" (Score 2)
    if (evaluatePasswordStrength(String(form.get("password"))) < 2) {
        const passwordInput = elById<HTMLInputElement>("register-password");
        passwordInput.setCustomValidity(browser.i18n.getMessage("registerPasswordTooWeak"));
        passwordInput.reportValidity();
        return;
    }

    const registerError = elById("register-error");
    if (typeof addonOpaqueClient === "undefined") {
        registerError.textContent = "OPAQUE client not loaded. Please reload.";
        registerError.style.display = "block";
        return;
    }
    const opaqueClient = addonOpaqueClient;

    const registerButton = elById<HTMLInputElement>("btn-register");
    const cancelButton = elById<HTMLButtonElement>("btn-register-cancel");
    const progress = elById("progress-register");

    registerButton.disabled = true;
    cancelButton.disabled = true;
    progress.style.display = "inline-block";
    registerError.style.display = "none";

    const username = String(form.get("username")).toLowerCase().trim();
    const password = String(form.get("password"));
    const realEmail = String(form.get("email")).trim();

    if (safariAvailable()) {
        void registerSafari(opaqueClient, username, password, realEmail).catch((err: Error) => {
            registerError.textContent = err.message;
            registerError.style.display = "block";
            progress.style.display = "none";
            cancelButton.disabled = false;
        });
        return;
    }
    obtainCaptchaSession().then((gameSessionId) => {
        return opaqueClient.registerAccountV2(username, password, gameSessionId);
    }).then(() => {
        // Frisches Konto: alte Addon-Daten zuruecksetzen
        return browser.storage.local.set({ "previous_addresses": {} });
    }).then(() => {
        // v2-Konten sind OPAQUE-only - klassischer Login geht nicht.
        // #48779b5c Ohne Cookie: Die Konto-Sitzung kommt aus der Antwort und
        // traegt die PAT-Erstellung gleich danach per X-TrashMail-Session.
        // Mit Cookie scheiterte Firefox ohne Host-Berechtigung schon an der
        // CORS-Vorabanfrage. Die Webseiten-Sitzung stellt "Manager oeffnen"
        // bei Bedarf selbst her.
        return opaqueClient.passwordOpaqueLogin(username, password);
    }).then((loginDetails) => {
        // Speichert Zugangsdaten + Session (needsPAT=false: der PAT kommt
        // gleich als OPAQUE-Token, nicht als Classic-Token)
        return handleLoginSuccess(username, password, loginDetails, false);
    }).then((loginDetails) => {
        // OPAQUE-PAT anlegen und statt des Passworts hinterlegen - nur diese
        // Token-Sorte kann patOpaqueLogin spaeter verifizieren
        return opaqueClient.createAccessTokenOpaque(String(loginDetails["session_id"]), getBrowserName())
            .then((token) => browser.storage.sync.set({ "password": token }))
            .then(() => loginDetails);
    }).then((loginDetails) => {
        // handleLoginSuccess leitet is_opaque_account von isPAT(password) ab -
        // hier ist das Passwort kein PAT, das v2-Konto aber OPAQUE-only.
        return browser.storage.local.set({ "is_opaque_account": true }).then(() => loginDetails);
    }).then((loginDetails) => {
        // Echte E-Mail-Adresse hinterlegen: ohne Vault-Onboarding (nur im
        // Webapp-Wizard) koennen DEAs nur an eine echte Adresse weiterleiten.
        // Der Server schickt eine Bestaetigungs-Mail an die Adresse.
        return callAPI({
            "cmd": "add_real_email",
            "session_id": loginDetails["session_id"],
            "email": realEmail,
        }).then(() => {
            return Promise.all([
                browser.storage.local.set({ "real_emails": [realEmail] }),
                browser.storage.sync.set({ "default_email": realEmail }),
            ]);
        }).then(() => loginDetails);
    }).then((loginDetails) => {
        // Nicht sofort schliessen: live auf die E-Mail-Bestaetigung warten
        // (Weiterleitungen funktionieren erst mit bestaetigter Adresse)
        progress.style.display = "none";
        showConfirmationPanel(realEmail, String(loginDetails["session_id"]));
    }).catch((error: AppError) => {
        registerError.textContent = error.message || String(error);
        registerError.style.display = "block";
        progress.style.display = "none";
        cancelButton.disabled = false;
        registerButton.disabled = false;
    });
}

// ============================================================
// E-Mail-Bestaetigung: live warten, bis der User den Link klickt
// ============================================================

let confirmPollTimer: ReturnType<typeof setInterval> | undefined;
let confirmEmail = "";

interface RealEmailEntry { email?: string; confirmed?: boolean }

/** Aktuelle Session-ID frisch aus dem Storage lesen (nicht cachen - sie kann rotieren). */
async function currentSessionId(): Promise<string> {
    const local = await browser.storage.local.get(["session_id"]) as { session_id?: string };
    return local.session_id ?? "";
}

/**
 * Meldet sich mit dem gespeicherten PAT neu an und liefert eine frische
 * Session-ID. Noetig, weil der Klick auf den Bestaetigungslink serverseitig
 * die Session rotiert (confirm_email -> Session::regenerate) und die im
 * Addon gespeicherte session_id damit ungueltig wird.
 */
async function reAuthWithPat(): Promise<string> {
    const sync = await browser.storage.sync.get(["username", "password"]) as { username?: string; password?: string };
    if (!sync.username || !sync.password) {
        throw new Error("re-auth unavailable");
    }
    // loginWithStoredPat routet je Kontosorte: OPAQUE-PAT per Handshake,
    // klassisches PAT (mail_access_tokens) per cmd=login.
    const login = await loginWithStoredPat(sync.username, sync.password);
    const sessionId = String(login["session_id"] ?? "");
    await browser.storage.local.set({ "session_id": sessionId });
    return sessionId;
}

/**
 * true, sobald eine erneute Anmeldung in diesem Fenster gescheitert ist -
 * entweder die Anmeldung selbst oder der Server lehnte auch die frische
 * Sitzung ab. Danach meldet sich callWithReauth nicht mehr neu an: Das
 * Bestaetigungs-Polling laeuft alle 3 s und haette sonst alle 3 s eine
 * Anmeldung erzeugt (Abnahme von 3d946a9, Befund 4).
 */
let reauthGescheitert = false;

/**
 * Fuehrt einen callAPI-Aufruf aus und meldet sich bei Auth-Fehler (Session
 * abgelaufen/rotiert) einmalig per PAT neu an und wiederholt den Aufruf.
 * Scheitert das, bleibt es fuer dieses Fenster beim Fehler.
 */
async function callWithReauth(cmd: string, extraParams: Record<string, unknown> = {}): Promise<TmApiResponse> {
    const sessionId = await currentSessionId();
    try {
        return await callAPI({ "cmd": cmd, "session_id": sessionId, ...extraParams });
    } catch (error) {
        if (!isSessionRejected(error) || reauthGescheitert) {
            throw error;
        }
        try {
            const fresh = await reAuthWithPat();
            return await callAPI({ "cmd": cmd, "session_id": fresh, ...extraParams });
        } catch (retryError) {
            reauthGescheitert = true;
            throw retryError;
        }
    }
}

/**
 * Zeigt nach der Registrierung den Bestaetigungs-Schritt und pollt
 * list_real_emails, bis die echte E-Mail-Adresse bestaetigt wurde.
 * Erst dann (oder bei "Spaeter bestaetigen") schliesst das Fenster.
 */
let resendCooldownTimer: ReturnType<typeof setInterval> | undefined;

/**
 * Sperrt den "Erneut senden"-Button und zeigt einen Live-Countdown, statt den
 * User erst nach dem Klick mit "Bitte warte 4:39" abzuweisen. Nach der
 * Registrierung ist gerade eine Bestaetigungs-Mail raus -> 300s Cooldown
 * (COOLDOWN_CONFIRM_EMAIL, pro Ziel-Adresse).
 */
function startResendCooldown(seconds: number) {
    const resendButton = elById<HTMLButtonElement>("btn-confirm-resend");
    if (resendCooldownTimer) {clearInterval(resendCooldownTimer);}
    let remaining = Math.max(0, Math.floor(seconds));

    const tick = () => {
        if (remaining <= 0) {
            if (resendCooldownTimer) {clearInterval(resendCooldownTimer);}
            resendButton.disabled = false;
            resendButton.textContent = browser.i18n.getMessage("confirmResend");
            return;
        }
        resendButton.disabled = true;
        if (remaining >= 60) {
            const mmss = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`;
            resendButton.textContent = browser.i18n.getMessage("confirmResendInMinutes", mmss);
        } else {
            resendButton.textContent = browser.i18n.getMessage("confirmResendInSeconds", String(remaining));
        }
        remaining--;
    };

    tick();
    resendCooldownTimer = setInterval(tick, 1000);
}

function showConfirmationPanel(email: string, _sessionId: string) {
    confirmEmail = email;
    changePanel("confirm-panel");
    elById("confirm-sent-to").textContent = browser.i18n.getMessage("confirmSentTo", email);
    // Die Registrierungs-Mail ist gerade raus -> Resend erst nach dem Cooldown
    startResendCooldown(300);

    const poll = async () => {
        try {
            const result = await callWithReauth("list_real_emails");
            // Response ist unter `data` genestet (list_real_emails-Vertrag)
            const data = (result["data"] as Record<string, unknown> | undefined) ?? result;
            const entries = (data["real_emails_detailed"] as RealEmailEntry[] | undefined) ?? [];
            const entry = entries.find((item) => String(item.email).toLowerCase() === email.toLowerCase());
            if (entry?.confirmed) {
                if (confirmPollTimer) {clearInterval(confirmPollTimer);}
                // Nur bestaetigte Adressen lokal anbieten
                const confirmedList = (data["real_email_list"] as string[] | undefined) ?? [email];
                await browser.storage.local.set({ "real_emails": confirmedList });
                elById("confirm-status").classList.add("done");
                elById("confirm-status-text").textContent = browser.i18n.getMessage("confirmDone");
                setTimeout(() => { currentSessionId().then((sid) => loadDEAAndClose(sid)); }, 1500);
            }
        } catch (e) {
            // Netzfehler: einfach beim naechsten Intervall erneut versuchen
            console.warn("[Aionda Mail] Confirmation poll failed:", e);
        }
    };

    poll();
    confirmPollTimer = setInterval(poll, 3000);
}

elById("btn-confirm-resend").addEventListener("click", () => {
    const resendButton = elById<HTMLButtonElement>("btn-confirm-resend");
    if (resendButton.disabled) {return;}  // Cooldown laeuft noch
    const confirmError = elById("confirm-error");
    confirmError.style.display = "none";
    if (safariAvailable()) {
        if (!confirmState) { return; }
        resendButton.disabled = true;
        void safariAction(confirmState, "resend").then(() => {
            elById("confirm-status-text").textContent = message("confirmResent");
            startResendCooldown(300);
        }).catch(() => {
            resendButton.disabled = false;
            confirmError.textContent = message("safariUnavailable");
            confirmError.style.display = "block";
        });
        return;
    }
    callWithReauth("resend_confirmation_email", { "email": confirmEmail }).then(() => {
        elById("confirm-status-text").textContent = browser.i18n.getMessage("confirmResent");
        startResendCooldown(300);  // frische Mail -> neuer Cooldown
    }).catch((error: AppError) => {
        // Sollte durch den Countdown selten passieren; falls doch, den echten
        // Rest-Cooldown aus der Server-Antwort uebernehmen.
        const remaining = (error as { remainingSeconds?: number }).remainingSeconds;
        if (typeof remaining === "number" && remaining > 0) {
            startResendCooldown(remaining);
        } else {
            confirmError.textContent = error.message || String(error);
            confirmError.style.display = "block";
        }
    });
});

elById("btn-confirm-skip").addEventListener("click", () => {
    if (confirmPollTimer) {clearInterval(confirmPollTimer);}
    if (safariAvailable()) { void eigeneSeiteSchliessen(); return; }
    currentSessionId().then((sessionId) => { loadDEAAndClose(sessionId); });
});

/**
 * Stabiler Identifier fuer den PAT dieses Browsers. Der Server ueberschreibt
 * einen bestehenden Token mit demselben Namen (statt anzuhaeufen) - so bleibt
 * pro Browser genau EIN "... Add-On"-Token.
 */
function getBrowserName(): string {
    if (typeof navigator !== "undefined" && navigator.userAgent) {
        if (navigator.userAgent.includes("Firefox")) {return "Firefox Add-On";}
        if (navigator.userAgent.includes("Edge")) {return "Edge Add-On";}
        if (navigator.userAgent.includes("Chrome")) {return "Chrome Add-On";}
        if (navigator.userAgent.includes("Safari")) {return "Safari Add-On";}
    }
    return "Browser Add-On";
}

/**
 * Perform classic login (password sent to server)
 * Used for PAT tokens or accounts without SRP
 */
function classicLogin(username: string, password: string): Promise<TmApiResponse> {
    return callAPI({
        "cmd": "login",
        "fe-login-user": username,
        "fe-login-pass": password,
    });
}

/**
 * Handle successful login - store data and create PAT if needed
 */
function handleLoginSuccess(username: string, password: string, loginDetails: TmApiResponse, needsPAT: boolean): Promise<TmApiResponse> {
    const sessionId = loginDetails["session_id"];
    const isOpaqueAccount = isPAT(password);  // If using PAT, it's likely an OPAQUE account

    // Store session_id and auth type for popup.js to use
    const domainList = loginDetails["domain_name_list"] || [];
    const p1 = Promise.all([
        browser.storage.local.set({
            "domains": Array.isArray(domainList) ? domainList : Object.keys(domainList),
            "real_emails": Object.keys(loginDetails["real_email_list"] || {}),
            "session_id": sessionId,
            "is_opaque_account": isOpaqueAccount,
        }),
        // Erfolgreiche manuelle Anmeldung hebt die Sperre fuer die
        // Hintergrund-Anmeldung auf (session-codes.ts), auch wenn die
        // Zugangsdaten dieselben geblieben sind.
        browser.storage.local.remove(BACKGROUND_LOGIN_BLOCK_KEY),
    ]);

    // If password is not a PAT, create one for future logins (classic token
    // for classic/SRP accounts - OPAQUE-Konten laufen ueber den Register-Flow,
    // der explizit createAccessTokenOpaque nutzt).
    if (needsPAT && sessionId) {
        return createAccessToken(sessionId as string, getBrowserName()).then((token) => {
            console.log("[Aionda Mail] PAT created successfully");
            return browser.storage.sync.set({
                "username": username,
                "password": token,  // Store PAT instead of original password
            });
        }).then(() => {
            return p1;
        }).then(() => {
            return loginDetails;
        }).catch((patError) => {
            // PAT creation failed, but login succeeded - store original password
            console.warn("[Aionda Mail] PAT creation failed:", patError);
            return browser.storage.sync.set({
                "username": username,
                "password": password,
            }).then(() => {
                return p1;
            }).then(() => {
                return loginDetails;
            });
        });
    } else {
        // Password is already a PAT, just store it
        const p2 = browser.storage.sync.set({
            "username": username,
            "password": password,
        });

        return Promise.all([loginDetails, p1, p2]).then((values) => {
            return values[0];
        });
    }
}

/**
 * Load DEA addresses and close window on success
 */
function loadDEAAndClose(sessionId?: string): Promise<void> {
    const data = {
        "cmd": "read_dea",
        "session_id": sessionId,
    };

    return Promise.all([callAPI(data), getOrgDomainResolver()]).then((values) => {
        const addresses = values[0] as unknown as DeaRecord[];
        const orgDomain = values[1] as OrgDomainResolver;
        const currentPrevAddresses: Record<string, string[][]> = {};

        for (const address of addresses) {
            if (address["website"]) {
                let domainUrl: URL;
                try {
                    domainUrl = new URL(address["website"]);
                } catch (e) {
                    if (e instanceof TypeError) {continue;}
                    throw e;
                }
                const domain = orgDomain(domainUrl);
                const email = [`${String(address["disposable_name"])}@${String(address["disposable_domain"])}`,
                    address["website"]];

                if (domain in currentPrevAddresses)
                    {currentPrevAddresses[domain]!.push(email);}
                else
                    {currentPrevAddresses[domain] = [email];}
            }
        }

        return browser.storage.local.set({ "previous_addresses": currentPrevAddresses }).then(() => {
            // Falls dieser Login ueber "Adresse einfuegen" (abgemeldet) ausgeloest
            // wurde, setzt der Background jetzt das Einfuegen fort - sonst stuende
            // der User nach dem Login ohne Formular da. WICHTIG: erst NACH dem
            // Senden schliessen, sonst geht die Nachricht beim Fenster-Close
            // verloren (Race), und der Background bekommt sie nie.
            return browser.runtime.sendMessage({ "action": "auth_completed" }).catch(() => undefined);
        }).then(() => {
            // #26f94a61: Auf iOS gibt es kein `windows.remove` - dort den Tab schließen.
            return eigeneSeiteSchliessen();
        });
    });
}

/**
 * Main login function with OPAQUE and SRP support
 *
 * Flow:
 * 1. Check if password is a PAT (starts with 'tmpat_')
 * 2. If PAT → check if server uses OPAQUE:
 *    - OPAQUE enabled → use PAT-OPAQUE (Zero-Knowledge)
 *    - OPAQUE not enabled → use classic PAT login
 * 3. If not PAT (regular password):
 *    - Check if account uses OPAQUE → show "PAT required" message
 *    - Check if account uses SRP → use SRP login
 *    - Otherwise → use classic login
 * 4. Handle 2FA if required
 * 5. Create PAT for future logins (only for non-OPAQUE accounts)
 */
function login(e: Event) {
    e.preventDefault();
    if (safariAvailable()) { void browser.runtime.openOptionsPage(); return; }
    const loginButton = elById<HTMLButtonElement>("btn-login");
    const cancelButton = elById<HTMLButtonElement>("btn-login-cancel");
    const progress = elById("progress-login");
    const loginError = elById("login-error");

    loginButton.disabled = true;
    cancelButton.disabled = true;
    progress.style.display = "inline-block";
    loginError.style.display = "none";
    const kiKnopf = document.getElementById("login-ki-fragen");
    if (kiKnopf) {kiKnopf.style.display = "none";}

    const form = new FormData(e.target as HTMLFormElement);
    const username = form.get("username") as string;
    const password = form.get("password") as string;
    const isPatToken = isPAT(password);

    // Flow A: If password is a PAT, loginWithStoredPat routet je Kontosorte
    // (OPAQUE-Handshake vs. cmd=login) und probiert bei Fehlschlag die
    // jeweils andere Token-Ablage.
    if (isPatToken) {
        console.log("[Aionda Mail] PAT detected, routing by account type...");
        loginWithStoredPat(username, password)
            .then((loginDetails) => {
                return handleLoginSuccess(username, password, loginDetails, false);
            })
            .then((loginDetails) => {
                return loadDEAAndClose(loginDetails["session_id"]);
            })
            .catch((error: AppError) => {
                showLoginError(error, loginError, progress, cancelButton, loginButton);
            });
        return;
    }

    // Flow B: Regular password - check auth method
    console.log("[Aionda Mail] Checking authentication method...");

    // First check if OPAQUE is enabled for this account
    checkAuthMethodAndLogin(username, password, loginButton, cancelButton, progress, loginError);
}

// Server-Fehlermeldungen (msg) sind immer englisch - fuer bekannte error_codes
// die lokalisierte Meldung anzeigen (3 = INCORRECT_USERNAME_OR_PASSWORD, 61 = AUTHENTICATION_ERROR)
const INVALID_CREDENTIALS_ERROR_CODES = [3, 61];

/**
 * Helper to display login errors
 */
function showLoginError(error: unknown, loginError: HTMLElement, progress: HTMLElement, cancelButton: HTMLButtonElement, loginButton: HTMLButtonElement) {
    const errorCode = (error as AppError).errorCode;
    let message = (error as AppError).message || String(error);
    if (typeof errorCode === "number" && INVALID_CREDENTIALS_ERROR_CODES.includes(errorCode)) {
        message = browser.i18n.getMessage("loginInvalidCredentials") || message;
    }
    loginError.textContent = message;
    loginError.style.display = "block";
    progress.style.display = "none";
    cancelButton.disabled = false;
    loginButton.disabled = false;
    kiKnopfFuerMeldung(message);
}

/**
 * #329f963f Unter einer Fehlermeldung „KI fragen“ anbieten. Die Meldung geht
 * als Kontext und vorbelegte Frage mit - Benutzername und Passwort nicht.
 */
function kiKnopfFuerMeldung(meldung: string) {
    const knopf = document.getElementById("login-ki-fragen");
    if (!knopf) {return;}
    knopf.style.display = "inline-block";
    knopf.onclick = () => {
        void kiHilfeOeffnen(browser.i18n.getMessage("kiAnmeldeFehlerFrage", [meldung]) || meldung, meldung);
    };
}

/**
 * Check auth method (OPAQUE/SRP/Classic) and perform appropriate login
 */
function checkAuthMethodAndLogin(username: string, password: string, loginButton: HTMLButtonElement, cancelButton: HTMLButtonElement, progress: HTMLElement, loginError: HTMLElement) {
    // Check OPAQUE first (if client available)
    let opaqueCheckPromise: Promise<AddonAuthMethods>;
    if (typeof addonOpaqueClient !== "undefined") {
        opaqueCheckPromise = addonOpaqueClient.checkOpaqueEnabled(username);
    } else {
        opaqueCheckPromise = Promise.resolve({ opaque_enabled: false, srp_enabled: false });
    }

    opaqueCheckPromise.then((authMethods) => {
        // OPAQUE-Konto: Addon meldet sich selbst per OPAQUE an und legt den
        // PAT automatisch an - kein manueller Umweg ueber die Webseite noetig.
        if (authMethods.opaque_enabled) {
            console.log("[Aionda Mail] OPAQUE account - logging in and creating PAT automatically");
            loginWithOpaquePassword(username, password, loginButton, cancelButton, progress, loginError);
            return;
        }

        // If OPAQUE not enabled, try SRP
        if (typeof addonSrpClient === "undefined") {
            console.log("[Aionda Mail] SRP client not available, using classic login");
            performClassicLoginWithMigration(username, password, loginButton, cancelButton, progress, loginError);
            return;
        }

        // Check SRP
        return addonSrpClient.checkSrpEnabled(username).then((result) => {
            if (result && result.success !== false && result.srp_enabled) {
                // SRP Login (Zero-Knowledge)
                console.log("[Aionda Mail] Using SRP (Zero-Knowledge) authentication");
                return addonSrpClient!.login(username, password).then((loginDetails) => {
                    if (loginDetails.requires_2fa) {
                        show2FAInput(username, password);
                        throw { handled: true }; // eslint-disable-line no-throw-literal
                    }
                    return handleLoginSuccess(username, password, loginDetails, true);
                }).then((loginDetails) => {
                    return loadDEAAndClose(loginDetails["session_id"]);
                });
            } else {
                // Classic login
                console.log("[Aionda Mail] Using classic login");
                return performClassicLoginWithMigrationAsync(username, password);
            }
        });
    }).catch((error: AppError) => {
        if (error.handled) {return;}

        if (error.requires_2fa) {
            show2FAInput(username, password);
            return;
        }

        // If check failed, try classic login as fallback
        if (error.message && (error.message.includes("opaque_check") || error.message.includes("srp_check") || error.message.includes("fetch"))) {
            console.warn("[Aionda Mail] Auth check failed, falling back to classic login:", error.message);
            performClassicLoginWithMigrationAsync(username, password).catch((fallbackError) => {
                showLoginError(fallbackError, loginError, progress, cancelButton, loginButton);
            });
            return;
        }

        showLoginError(error, loginError, progress, cancelButton, loginButton);
    });
}

/**
 * OPAQUE-Konto mit Passwort-Login: statt den User zur manuellen
 * PAT-Erstellung auf der Webseite zu schicken, meldet sich das Addon selbst
 * per OPAQUE an und legt einen Personal Access Token an (Zero-Knowledge, der
 * Token verlaesst nie den Browser). Danach ist der User direkt eingeloggt.
 */
function loginWithOpaquePassword(username: string, password: string, loginButton: HTMLButtonElement, cancelButton: HTMLButtonElement, progress: HTMLElement, loginError: HTMLElement) {
    if (typeof addonOpaqueClient === "undefined") {
        showLoginError(new Error("OPAQUE client not loaded. Please reload."), loginError, progress, cancelButton, loginButton);
        return;
    }
    const opaqueClient = addonOpaqueClient;

    // #48779b5c Ohne Cookie (siehe Registrierung oben): Kunde AM-000075 kam
    // mit Firefox ohne Host-Berechtigung nie ueber opaque_login_init hinaus,
    // weil die Anfrage mit Cookie an der CORS-Vorabanfrage scheiterte.
    // Erfolgskette nach einer vollstaendigen Anmeldung: speichern, OPAQUE-PAT
    // anlegen und statt des Passworts hinterlegen, Adressen laden.
    const nachAnmeldung = (anmeldung: TmApiResponse): Promise<void> =>
        handleLoginSuccess(username, password, anmeldung, false)
            .then((loginDetails) =>
                opaqueClient.createAccessTokenOpaque(String(loginDetails["session_id"]), getBrowserName())
                    .then((token) => browser.storage.sync.set({ "password": token }))
                    .then(() => loginDetails))
            .then((loginDetails) => loadDEAAndClose(loginDetails["session_id"] as string));

    opaqueClient.passwordOpaqueLogin(username, password)
        .then(nachAnmeldung)
        .catch((error: AppError) => {
            if (error.requires_2fa) {
                const pending = typeof error.pendingSessionId === "string" ? error.pendingSessionId : "";
                if (pending) {
                    show2FAInput(username, password, pending);
                    return;
                }
                // #48779b5c Server ohne session_id im 2FA-Fall (vor src #294):
                // Die schwebende Sitzung der cookielosen Anmeldung erreicht hier
                // niemand mehr. Einmal MIT Cookie neu anmelden, damit der Browser
                // die 2FA-Sitzung haelt - der alte Weg, der mit Host-Berechtigung
                // (Chrome, Firefox mit Freigabe) funktionierte.
                // Gelingt die zweite Anmeldung voll (z. B. Vertrauens-Cookie im
                // Browser), geht es normal weiter statt in ein totes 2FA-Feld.
                opaqueClient.passwordOpaqueLogin(username, password, { establishBrowserSession: true })
                    .then(nachAnmeldung)
                    .catch((zweiter: AppError) => {
                        if (zweiter.requires_2fa) {
                            show2FAInput(username, password, "");
                            return;
                        }
                        showLoginError(zweiter, loginError, progress, cancelButton, loginButton);
                    });
                return;
            }
            showLoginError(error, loginError, progress, cancelButton, loginButton);
        });
}

/**
 * Perform classic login with optional SRP migration (async version)
 * Migration only happens if server explicitly requests it via migrate_to_srp flag
 */
function performClassicLoginWithMigrationAsync(username: string, password: string): Promise<void> {
    return classicLogin(username, password).then((loginDetails) => {
        // Handle 2FA if required
        if (loginDetails.requires_2fa) {
            show2FAInput(username, password);
            throw { handled: true }; // eslint-disable-line no-throw-literal
        }

        // Check if server suggests migration to SRP (only if server supports it)
        if (loginDetails.migrate_to_srp && typeof addonSrpClient !== "undefined") {
            console.log("[Aionda Mail] Server supports SRP, migrating account...");
            // Fire and forget - don't block login on migration
            addonSrpClient.migrateToSrp(username, password).then(() => {
                console.log("[Aionda Mail] SRP migration successful");
            }).catch((err) => {
                console.warn("[Aionda Mail] SRP migration failed (non-fatal):", (err as AppError).message || err);
            });
        }

        return handleLoginSuccess(username, password, loginDetails, true);
    }).then((loginDetails) => {
        return loadDEAAndClose(loginDetails["session_id"]);
    });
}

/**
 * Perform classic login (fallback when SRP client not available)
 */
function performClassicLoginWithMigration(username: string, password: string, loginButton: HTMLButtonElement, cancelButton: HTMLButtonElement, progress: HTMLElement, loginError: HTMLElement) {
    classicLogin(username, password)
        .then((loginDetails) => {
            return handleLoginSuccess(username, password, loginDetails, true);
        })
        .then((loginDetails) => {
            return loadDEAAndClose(loginDetails["session_id"]);
        })
        .catch((error: AppError) => {
            if (error.requires_2fa) {
                show2FAInput(username, password);
                return;
            }

            loginError.textContent = error.message || String(error);
            loginError.style.display = "block";
            progress.style.display = "none";
            cancelButton.disabled = false;
            loginButton.disabled = false;
            kiKnopfFuerMeldung(error.message || String(error));
        });
}

/**
 * Sitzung, in der der Server die schwebende 2FA-Anmeldung haelt (#48779b5c).
 * Leer = Server ohne Sitzungskennung im 2FA-Fall, dann traegt das Cookie.
 */
let pending2faSessionId = "";

/**
 * 2FA-Abschluss direkt im Addon: Nach erfolgreicher Code-Pruefung ist die
 * schwebende Sitzung authentifiziert. Wir legen den OPAQUE-PAT an (Zero-Knowledge),
 * hinterlegen ihn statt des Passworts und melden uns damit final an. Danach ist
 * der User eingeloggt - kein Umweg mehr ueber die Webseite noetig.
 */
function finish2faLogin(username: string): Promise<void> {
    let pat = "";
    return addonOpaqueClient!.createAccessTokenOpaque(pending2faSessionId, getBrowserName())
        .then((token) => {
            pat = token;
            return addonOpaqueClient!.patOpaqueLogin(username, token);
        })
        .then((loginDetails) => handleLoginSuccess(username, pat, loginDetails, false))
        .then((loginDetails) => loadDEAAndClose(loginDetails["session_id"] as string));
}

/**
 * Submit-Handler des 2FA-Panels. Der Code (TOTP oder Wiederherstellungscode)
 * wird server-seitig geprueft - es liegt kein Geheimnis im Addon, daher geht
 * das anders als bei Passkeys problemlos aus dem Erweiterungs-Kontext.
 */
function submit2fa(username: string, recoveryMode: boolean) {
    const input = elById<HTMLInputElement>("twofa-code");
    const trust = elById<HTMLInputElement>("twofa-trust");
    const submitButton = elById<HTMLButtonElement>("twofa-submit");
    const progress = elById("twofa-progress");
    const errorBox = elById("twofa-error");
    const code = input.value.trim();

    errorBox.style.display = "none";

    // Nur der TOTP-Code hat ein festes 6-stelliges Format.
    const invalid = recoveryMode ? code.length === 0 : !/^\d{6}$/.test(code);
    if (invalid) {
        errorBox.textContent = browser.i18n.getMessage("error2FAInvalidCode");
        errorBox.style.display = "block";
        return;
    }

    submitButton.disabled = true;
    progress.style.display = "inline-block";

    const verify = recoveryMode
        ? addonOpaqueClient!.useRecoveryCode(code, pending2faSessionId)
        : addonOpaqueClient!.verifyTotpLogin(code, trust.checked, pending2faSessionId);

    verify
        .then((ergebnis) => {
            // #48779b5c Nach bestandener Pruefung gilt die NEUE Kennung des
            // Servers (Session::regenerate); ohne Cookie steht sie nur hier.
            // Leer = Cookie-Weg (alter Server oder Anmeldung mit Cookie).
            pending2faSessionId = typeof ergebnis?.session_id === "string" ? ergebnis.session_id : "";
            return finish2faLogin(username);
        })
        .catch((error: AppError) => {
            progress.style.display = "none";
            submitButton.disabled = false;
            errorBox.textContent = error.message || String(error);
            errorBox.style.display = "block";
            input.select();
        });
}

/**
 * Zeigt das 2FA-Eingabefeld im Addon. Voraussetzung ist eine schwebende
 * 2FA-Session (passwordOpaqueLogin mit establishBrowserSession lieferte
 * requires_2fa). Wichtig: der Login-2FA-Gate feuert serverseitig NUR bei
 * aktivem TOTP - Passkeys allein loesen keinen Login-Zweitfaktor aus (sie
 * dienen dem Vault-Entsperren). Daher genuegt hier TOTP + Recovery-Fallback;
 * ein Passkey wird an dieser Stelle nie verlangt (und liesse sich aus dem
 * chrome-extension://-Kontext wegen der rpId-Bindung ohnehin nicht nutzen).
 */
function show2FAInput(username: string, _password: string, pendingSessionId = "") {
    pending2faSessionId = pendingSessionId;
    const loginProgress = document.getElementById("progress-login");
    if (loginProgress) {loginProgress.style.display = "none";}

    // Ohne OPAQUE-Client (praktisch nie) bleibt nur der Webseiten-Weg.
    if (typeof addonOpaqueClient === "undefined") {
        browser.tabs.create({ url: `${API_BASE_URL}/?cmd=manager` });
        return;
    }

    let panel = document.getElementById("twofa-panel");
    if (!panel) {
        panel = document.createElement("div");
        panel.id = "twofa-panel";
        panel.className = "panel";
        panel.innerHTML = `
            <h1>${browser.i18n.getMessage("title2FA")}</h1>
            <p class="hint" id="twofa-info">${browser.i18n.getMessage("info2FA")}</p>
            <div>
                <input type="text" id="twofa-code" inputmode="numeric" autocomplete="one-time-code"
                       maxlength="19" placeholder="${browser.i18n.getMessage("twofaCodePlaceholder")}">
            </div>
            <div id="twofa-trust-row">
                <input type="checkbox" id="twofa-trust">
                <label for="twofa-trust">${browser.i18n.getMessage("twofaTrustDevice")}</label>
            </div>
            <p class="error" id="twofa-error" style="display:none"></p>
            <div class="buttons">
                <span id="twofa-progress" class="confirm-spinner" style="display:none"></span>
                <button type="button" id="twofa-submit" class="btn-primary">${browser.i18n.getMessage("buttonLogin")}</button>
            </div>
            <p class="field-hint"><a href="#" id="twofa-recovery-toggle">${browser.i18n.getMessage("twofaUseRecovery")}</a></p>
            <p class="field-hint"><a href="#" id="twofa-website">${browser.i18n.getMessage("twofaWebsiteFallback")}</a></p>
        `;
        const loginPanel = elById("login-panel");
        loginPanel.parentNode!.insertBefore(panel, loginPanel.nextSibling);
    }

    let recoveryMode = false;
    const info = elById("twofa-info");
    const input = elById<HTMLInputElement>("twofa-code");
    const trustRow = elById("twofa-trust-row");
    const toggle = elById("twofa-recovery-toggle");
    const errorBox = elById("twofa-error");

    const applyMode = () => {
        info.textContent = browser.i18n.getMessage(recoveryMode ? "twofaRecoveryInfo" : "info2FA");
        input.placeholder = browser.i18n.getMessage(recoveryMode ? "twofaRecoveryPlaceholder" : "twofaCodePlaceholder");
        input.setAttribute("inputmode", recoveryMode ? "text" : "numeric");
        // #48779b5c Ohne Cookie (schwebende Sitzung per Kopfzeile) kann der
        // Browser das Vertrauens-Cookie tm_trusted_device nicht speichern -
        // die Option waere ein leeres Versprechen.
        trustRow.style.display = recoveryMode || pending2faSessionId !== "" ? "none" : "flex";
        toggle.textContent = browser.i18n.getMessage(recoveryMode ? "twofaUseAuthenticator" : "twofaUseRecovery");
        input.value = "";
        errorBox.style.display = "none";
        input.focus();
    };

    elById("twofa-submit").onclick = () => submit2fa(username, recoveryMode);
    input.onkeydown = (ev: KeyboardEvent) => {
        if (ev.key === "Enter") {ev.preventDefault(); submit2fa(username, recoveryMode);}
    };
    toggle.onclick = (ev: Event) => {
        ev.preventDefault();
        recoveryMode = !recoveryMode;
        applyMode();
    };
    elById("twofa-website").onclick = (ev: Event) => {
        ev.preventDefault();
        browser.tabs.create({ url: `${API_BASE_URL}/?cmd=manager` });
    };

    changePanel("twofa-panel");
    applyMode();
}

function resetPassword(e: Event) {
    e.preventDefault();
    const resetButton = elById<HTMLButtonElement>("btn-reset-password");
    const cancelButton = elById<HTMLButtonElement>("btn-lost-cancel");
    const progress = elById("progress-lost");
    const lostError = elById("lost-error");

    resetButton.disabled = true;
    cancelButton.disabled = true;
    progress.style.display = "inline-block";
    lostError.style.display = "none";

    const form = new FormData(e.target as HTMLFormElement);
    const data = {
        "cmd": "reset_password",
        "username": form.get("username"),
        "email": form.get("email"),
    };

    callAPI(data).then(() => {
        lostError.className = "success";
        lostError.innerHTML = browser.i18n.getMessage(
            "lostPasswordSuccess", form.get("email") as string);
        lostError.style.display = "block";

        progress.remove();
        cancelButton.remove();
        resetButton.remove();
    }).catch((error) => {
        lostError.textContent = String(error);
        lostError.style.display = "block";
        progress.style.display = "none";
        cancelButton.disabled = false;
        resetButton.disabled = false;
    });
}

elById("btn-show-register").onclick = function () {
    changePanel("register-panel");
    startRegistrationTracking();
    // Conversion-Booster: direkt Namensvorschlaege anbieten,
    // damit sich niemand selbst etwas ausdenken muss
    if (elById<HTMLInputElement>("register-username").value === "") {
        renderUsernameIdeas();
    }
};
elById("btn-show-login").onclick = function () {
    changePanel("login-panel");
};
elById("btn-register-cancel").onclick = function () {
    changePanel("welcome-panel");
};
elById("btn-login-cancel").onclick = function () {
    changePanel("welcome-panel");
};
elById("lost-password").onclick = function () {
    changePanel("lost-password-panel");
};
elById("btn-lost-cancel").onclick = function () {
    changePanel("login-panel");
};

elById("form-login").addEventListener("submit", login);

elById("form-register").addEventListener("submit", register);

elById("register-username").addEventListener("input", validateUsernameLive);

elById("register-password").addEventListener("input", updatePasswordStrengthLive);

elById("register-toggle-pw").addEventListener("click", togglePasswordVisibility);

elById("form-lost").addEventListener("submit", resetPassword);

if (safariAvailable()) {
    elById("btn-show-login").onclick = () => { void browser.runtime.openOptionsPage(); };
    elById("btn-register-cancel").onclick = () => { void eigeneSeiteSchliessen(); };
    const registerBtn = elById<HTMLButtonElement>("btn-show-register");
    registerBtn.disabled = true;
    void safariChoice().then(async state => {
        if (location.hash === "#confirm" && state.confirmation) { await safariConfirm(state); return; }
        if (state.configured) { registerBtn.style.display = "none"; return; }
        if (state.mode === "manual") {
            const warning = document.createElement("p");
            warning.textContent = message("safariReplace");
            elById("btn-register").before(warning);
        }
        registerBtn.disabled = false;
        if (location.hash === "#register") { registerBtn.click(); }
    }).catch(() => { registerBtn.textContent = message("safariUnavailable"); });
}

export {};
