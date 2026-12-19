"use strict";

import { connectedAccount, connectedRequest, type ConnectedAccount } from "../connected-account";
import { eigeneSeiteSchliessen, fensterAnpassen } from "../fenster";
import { getOrgDomainResolver } from "../public-suffix";
import { refreshRealEmails, updateEmailSelect } from "../real-emails";
import { safariAccount, safariAvailable, safariCreate, safariDefaults, type SafariAccount } from "../safari";
import { isSessionRejected } from "../session-codes";

// Compatibility layer for browser and chrome
const browser: typeof chrome = (globalThis as { browser?: typeof chrome }).browser ?? chrome;
const lang = (browser.i18n.getUILanguage?.() ?? navigator.language).substring(0, 2);
const mailFaker = new MailFaker(lang);

interface CreateAddressSync {
    username?: string;
    password?: string;
    default_email?: string;
    [key: string]: unknown;
}

interface CreateAddressLocal {
    domains?: string[] | Record<string, unknown>;
    real_emails?: string[] | Record<string, unknown>;
    session_id?: string;
    previous_addresses?: Record<string, unknown>;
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

/**
 * Check if password is a Personal Access Token
 */
function isPAT(password: unknown): boolean {
    return Boolean(password) && typeof password === "string" && password.startsWith("tmpat_") && password.length > 6;
}

// create_dea faellt bei ungueltiger Session still auf den anonymen Pfad
// (accountId=0) zurueck und meldet dann je nach Ziel:
//  - 25: echte Ziel-E-Mail ist "nicht registriert" (Real-Email-DEA)
//  - sonst die gemeinsamen Sitzungs-Codes aus session-codes.ts (u.a. 2 vom
//    Vault-Guard bei einer Vault-DEA ohne Account)
// In beiden Faellen einmal neu anmelden und wiederholen.
const ERROR_CODE_UNREGISTERED_REAL_EMAIL_ADDRESS = 25;

function isCreateDeaSessionError(error: unknown): boolean {
    const code = (error as { errorCode?: unknown } | null | undefined)?.errorCode;
    return isSessionRejected(error) || code === ERROR_CODE_UNREGISTERED_REAL_EMAIL_ADDRESS;
}

/**
 * Holt eine frische Session, wenn die gespeicherte abgelaufen ist. OPAQUE-Konten
 * (PAT hinterlegt) melden sich per patOpaqueLogin an - dafuer sind libopaque.js
 * und opaque-client.js in create-address.html eingebunden. Klassische Konten
 * nutzen den Passwort-Login. Die neue session_id wird persistiert und
 * zurueckgegeben.
 */
async function reauthAndGetSession(): Promise<string> {
    const sync = await (browser.storage.sync ?? browser.storage.local).get(["username", "password"]) as CreateAddressSync;
    const username = sync["username"];
    const password = sync["password"];
    if (!username || !password) {
        throw new Error(browser.i18n.getMessage("errorSessionExpired")
            || "Sitzung abgelaufen. Bitte in den Optionen erneut anmelden.");
    }

    if (isPAT(password)) {
        // loginWithStoredPat routet je Kontosorte: OPAQUE-PAT per Handshake,
        // klassisches PAT (mail_access_tokens) per cmd=login.
        const login = await loginWithStoredPat(username, password);
        const sessionId = String(login["session_id"]);
        await browser.storage.local.set({ "session_id": sessionId });
        return sessionId;
    }

    // Klassisches Konto: Passwort-Login
    const response = await callAPI({
        "cmd": "login",
        "fe-login-user": username,
        "fe-login-pass": password,
    }) as unknown as { session_id?: string };
    const sessionId = String(response.session_id);
    await browser.storage.local.set({ "session_id": sessionId });
    return sessionId;
}

let parentUrl: string | undefined;
let tabId: number | undefined;
let frameId: number | undefined;

/**
 * #8d29c6d5 #26f94a61: Aus dem Popup aufgerufen (Knopf „Adresse fuer diese
 * Seite"), steht der Ziel-Tab in der Adresszeile statt in einer Nachricht des
 * Hintergrunds. In diesem Fall ist das Formular KEIN eigenes Fenster: Ein
 * `windows.remove(getCurrent())` schloesse das Browserfenster des Kunden.
 */
const aufruf = new URLSearchParams(window.location.search);
const imPopup = aufruf.get("popup") === "1";

/**
 * Formular schliessen. Im Popup laeuft es als Rahmen (iframe) in popup.html:
 * Safari schliesst das Popup per `window.close()` nur aus der Seite, mit der es
 * geoeffnet wurde - gemessen am 28.10.2026 in Safari 26.6 auf macOS, nachdem
 * das Formular per Navigation IM Popup lag: weder „Abbruch" noch das
 * erfolgreiche Einfuegen schlossen es. Deshalb bittet der Rahmen die
 * Popup-Seite darum.
 */
function schliessen(): void {
    if (imPopup) {
        if (window.parent !== window) {
            window.parent.postMessage({ "aiondaAktion": "popup-schliessen" }, window.location.origin);
        } else {
            // Im Popup NIE die Fenster-API: `windows.getCurrent` wäre dort das
            // Browserfenster des Kunden.
            window.close();
        }
        return;
    }
    // #26f94a61: Als Tab (iOS, oder wenn die Fenster-API wirft) schließt
    // `window.close()` nicht zuverlässig - deshalb Stufe für Stufe: eigenes
    // Popup-Fenster, eigener Tab, zuletzt `window.close()`.
    eigeneSeiteSchliessen().catch((err: unknown) => console.warn("[Aionda Mail] Schließen gescheitert:", err));
}
if (aufruf.has("tab")) {
    const tab = Number(aufruf.get("tab"));
    tabId = Number.isInteger(tab) ? tab : undefined;
    frameId = Number(aufruf.get("frame") ?? "0") || 0;
    parentUrl = aufruf.get("url") ?? undefined;
}
const p1 = (browser.storage.sync ?? browser.storage.local).get();
let connection: ConnectedAccount | undefined;
let appAccount: SafariAccount | undefined;
async function loadLocal(): Promise<CreateAddressLocal> {
    if (safariAvailable()) {
        appAccount = await safariAccount();
        if (!appAccount) { throw new Error(browser.i18n.getMessage("errorSessionExpired")); }
        const account = appAccount;
        const check = async () => {
            if (document.hidden) { return; }
            const now = await safariAccount().catch(() => undefined);
            if (!now || now.revision !== account.revision || now.id !== account.id) {
                for (const id of ["email", "domain"]) { elById(id).replaceChildren(); }
                elById<HTMLButtonElement>("btn-create").disabled = true;
                const msg = elById("error_msg");
                msg.textContent = browser.i18n.getMessage("safariChanged");
                msg.style.display = "block";
                window.clearInterval(timer);
            }
        };
        const timer = window.setInterval(() => void check(), 3000);
        window.addEventListener("focus", () => void check());
        return safariDefaults(account);
    }
    connection = await connectedAccount();
    return browser.storage.local.get(["domains", "real_emails", "session_id"]);
}
const p2 = loadLocal();

// Set variables passed from background script.
browser.runtime.onMessage.addListener((message) => {
    // Only handle array messages (from context menu / paste action)
    // Ignore other messages like {action: 'get_guardian_status'}
    if (!Array.isArray(message)) {
        return; // Not for us, ignore silently
    }

    if (message.length >= 4) {
        // Index 1 (Fenster-ID des Eltern-Tabs) wird nicht mehr gebraucht, seit
        // der Manager-Knopf ueber openAddressManagerAuthenticated oeffnet.
        [parentUrl, , tabId, frameId] = message;
    } else {
        console.error("Unexpected message format:", message);
        return;
    }

    // Event-Listener nur einmal registrieren
    function closeOnParentTabRemoved(id: number) {
        if (id === tabId) {
            eigeneSeiteSchliessen().catch((error: unknown) => console.error("Fenster konnte nicht geschlossen werden:", error));
        }
    }

    if (!browser.tabs.onRemoved.hasListener(closeOnParentTabRemoved)) {
        browser.tabs.onRemoved.addListener(closeOnParentTabRemoved);
    }
});


const loginDetails: Promise<TmApiResponse> = Promise.all([p1, p2]).then((result: [CreateAddressSync, CreateAddressLocal]) => {
    const [sync, local] = result;

    // Initialise all the fields in the window from user preferences.
    const pairs: [string, string][] = [["real_emails", "email"], ["domains", "domain"]];
    for (const [list, prop] of pairs) {
        const select = elById<HTMLSelectElement>(prop);

        // Add "Internal Mailbox" as first option for email dropdown
        if (prop === "email") {
            const vaultOption = document.createElement("option");
            vaultOption.value = "vault";
            vaultOption.text = browser.i18n.getMessage("optionsInternalMailbox") || "Internal Mailbox";
            if (sync["default_email"] === "vault")
                {vaultOption.selected = true;}
            select.add(vaultOption);
        }

        // Storage may be empty (fresh profile) or hold an object from older versions
        const raw = local[list];
        const items = Array.isArray(raw) ? raw : Object.keys((raw as Record<string, unknown> | undefined) || {});
        for (const item of items) {
            const option = document.createElement("option");
            option.value = option.text = item;

            if (item === sync[`default_${prop}`])
                {option.selected = true;}

            select.add(option);
        }
    }

    let props = ["forwards", "expire"];
    for (const prop of props) {
        const key = `default_${prop}`;
        if (key in sync)
            {elById<HTMLInputElement>(prop).value = String(sync[key]);}
    }

    props = ["masq", "notify", "send"];
    for (const prop of props) {
        const key = `default_${prop}`;
        if (key in sync)
            {elById<HTMLInputElement>(prop).checked = Boolean(sync[key]);}
    }


    elById<HTMLInputElement>("disposable-name").value = mailFaker.localPart();

    return result;  // Return both sync and local
}).then((result: [CreateAddressSync, CreateAddressLocal]) => {
    const [sync, local] = result;

    if (appAccount || connection) { return {}; }

    // If we have a stored session_id, use it directly. Falls sie serverseitig
    // abgelaufen ist, faengt der Retry in createAddress() das ab (create_dea
    // liefert dann Code 25) und meldet per PAT neu an.
    if (local.session_id) {
        console.log("[TrashMail] Using stored session_id");
        return { session_id: local.session_id };
    }

    // OPAQUE-Konto (PAT hinterlegt): frische Session direkt im Popup per PAT holen.
    if (isPAT(sync["password"])) {
        return reauthAndGetSession().then((sessionId) => ({ session_id: sessionId }));
    }

    // For non-OPAQUE accounts, use classic login
    const data = {
        "cmd": "login",
        "fe-login-user": sync["username"],
        "fe-login-pass": sync["password"],
    };

    return callAPI(data).then((response) => {
        // Store the new session_id
        browser.storage.local.set({ "session_id": response.session_id });
        return response;
    });
});

// #0e21f82b: Vor dem Erstellen auf die Aktualisierung warten, damit weder
// eine entfernte Zieladresse noch eine inzwischen erneuerte Sitzung benutzt wird.
const refreshedLogin = loginDetails.then(async (login) => {
    if (appAccount) { return login; }
    try {
        const refreshed = await refreshRealEmails(login.session_id, connection);
        if (refreshed) {
            updateEmailSelect(elById<HTMLSelectElement>("email"), refreshed);
            return { ...login, session_id: refreshed.sessionId };
        }
    } catch (error) {
        console.warn("[Aionda Mail] Address refresh failed:", error);
    }
    return login;
});
void refreshedLogin.catch(() => undefined);

// loginDetails wird erst beim Absenden (createAddress) abgewartet und dort
// angezeigt. Bis dahin darf eine Ablehnung (z. B. PAT-Konto ohne Sitzung,
// erneute Anmeldung gescheitert) nicht als "Unhandled Rejection" auflaufen:
// Bis 6.1.2 fing der Manager-Knopf sie mit ab, seit er ohne loginDetails
// auskommt, hing sie lose (Abnahme von 3d946a9).
loginDetails.catch((error: unknown) => {
    if (safariAvailable()) {
        elById<HTMLButtonElement>("btn-create").disabled = true;
        const message = elById("error_msg");
        message.textContent = browser.i18n.getMessage("safariUnavailable");
        message.style.display = "block";
    }
    console.warn("[TrashMail] Login for create-address failed:", (error as { message?: string })?.message ?? error);
});

async function addressManager() {
    try {
        // POST-Login mit Cookies setzt die Browser-Sitzung - der Manager-Tab
        // oeffnet ohne session_id in der URL (wie Popup und Optionen). Bis
        // 6.1.2 stand hier `?cmd=manager&session_id=...`, und die Sitzung
        // landete im Zugriffsprotokoll.
        await openAddressManagerAuthenticated();
        window.close();
    } catch (error) {
        const errorMsg = elById("error_msg");
        // .message statt String(error) - sonst haengt bei Error-Objekten ein
        // "Error:"-Praefix davor.
        errorMsg.textContent = (error as { message?: string }).message || String(error);
        errorMsg.style.display = "block";
    }
}

async function createAddress(e: Event) {
    e.preventDefault();

    const createButton = elById<HTMLButtonElement>("btn-create");
    const progress = elById("progress");
    const error = elById("error_msg");


    createButton.disabled = true;
    progress.style.display = "block";
    error.style.display = "none";

    try {
        // Login-Daten abrufen
        const login = await refreshedLogin;
        const form = new FormData(e.target as HTMLFormElement);

        const data: { cmd: string; session_id: unknown } = {
            "cmd": "create_dea",
            "session_id": login["session_id"],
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
                "website": form.get("send") ? (parentUrl ?? "") : "",
            },
        };

        if (appAccount) {
            await safariCreate(appAccount, json.data);
        } else if (connection) {
            await connectedRequest(connection, "create_dea", json.data);
        } else {
            try {
                await callAPI(data, json);
            } catch (err) {
                // create_dea faellt bei ungueltiger Session still auf anonym zurueck.
                // Bei den bekannten Session-Codes (25 Real-Email, 2 Vault-Guard)
                // einmal per PAT neu anmelden und wiederholen.
                if (isCreateDeaSessionError(err)) {
                    data.session_id = await reauthAndGetSession();
                    await callAPI(data, json);
                } else {
                    throw err;
                }
            }
        }

        const address: [string, string | undefined] = [`${String(form.get("disposable_name"))}@${String(form.get("domain"))}`, parentUrl];

        // Für App-Konten verbleibt der Verlauf beim Server.
        if (!appAccount) {
            // **Resolver und Storage abrufen**
            const [storage, orgDomain] = await Promise.all([
                browser.storage.local.get("previous_addresses"),
                getOrgDomainResolver(),
            ]);

            const addresses = (storage["previous_addresses"] || {}) as Record<string, Array<[string, string | undefined]>>; // Initialisiere, falls nicht vorhanden

            let domain: string;
            try {
                domain = orgDomain(new URL(parentUrl as string));
            } catch (e) {
                console.error("Ungültige URL:", parentUrl, e);
                domain = "mail.aionda.com"; // Fallback-Domain
            }

            if (domain in addresses) {
                addresses[domain]!.push(address);
            } else {
                addresses[domain] = [address];
            }

            await browser.storage.local.set({ "previous_addresses": addresses });
        }

        // ** Add address into active tab **
        // Ab hier ist die Adresse SCHON angelegt. Ein Fehlschlag beim Einfuegen
        // oder beim Menue darf deshalb nicht wie ein Abbruch aussehen - vorher
        // landete die rohe Browsermeldung "Error message from listener couldn't
        // be parsed or was empty." im Fehlerkasten, waehrend alles geklappt hatte.
        let pasted = true;
        try {
            const antwort = await browser.tabs.sendMessage(tabId!, address[0], { "frameId": frameId }) as { pasted?: boolean } | undefined;
            // Aeltere Content-Scripts antworten nichts - das gilt als eingefuegt.
            if (antwort && antwort.pasted === false) {
                pasted = false;
            }
        } catch (err) {
            console.warn("[Aionda Mail] Adresse konnte nicht ins Feld eingetragen werden:", err);
            pasted = false;
        }

        // Send message to the background service to update the menu.
        // Im Popup NICHT darauf warten: Das Menue gibt es dort (iOS) nicht,
        // und ein schlafender Hintergrund darf das Schliessen nicht aufhalten.
        const menue = browser.runtime.sendMessage({
            action: "update_menu",
            tabId: tabId,
        }).catch((err: unknown) => {
            console.warn("[Aionda Mail] Menue konnte nicht aktualisiert werden:", err);
        });
        if (!imPopup) {
            await menue;
        }

        if (!pasted) {
            // Fenster offen lassen und die Adresse zum Kopieren zeigen - sonst
            // ist sie vom Bildschirm weg, ohne im Formular zu stehen.
            error.innerText = browser.i18n.getMessage("errorAddressNotPasted", [address[0]])
                || `The address ${address[0]} was created, but could not be inserted into the form. Please copy it manually.`;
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

        // **Popup schließen**
        await eigeneSeiteSchliessen();

    } catch (msg) {
        error.innerText = msg instanceof Error ? msg.message : String(msg);
        const disconnected = connection && (await connectedAccount())?.token !== connection.token;
        if (safariAvailable() || disconnected) {
            const settings = document.createElement("button");
            settings.type = "button";
            settings.textContent = browser.i18n.getMessage("optionsSettingsTitle");
            settings.onclick = () => { void browser.runtime.openOptionsPage(); };
            error.append(document.createElement("br"), settings);
        }
        error.style.display = "block";
        progress.style.display = "none";
        createButton.disabled = Boolean(disconnected);
        if (imPopup) { error.scrollIntoView?.({ block: "nearest" }); }
    }
}


/**
 * #26f94a61: Kopierknopf neben der Meldung „nicht eingefuegt". Auf iOS ist
 * Kopieren oft der einzige Weg: Die Seite hat kein Feld im Fokus, und von Hand
 * markieren laesst sich der Meldungstext im Popup schlecht.
 */
/**
 * Die zuletzt erstellte, nicht eingefügte Adresse. Kopieren und Teilen lesen
 * sie erst beim Antippen: Legt der Kunde danach noch eine Adresse an, bleiben
 * die Knöpfe stehen - sie dürfen dann nicht die alte Adresse liefern.
 */
let angezeigteAdresse = "";

function showCopyButton(address: string): void {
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

/**
 * #26f94a61: Auf iPhone/iPad zusätzlich das native Teilen-Blatt anbieten
 * (Nachrichten, Notizen, AirDrop …). Nur dort - der Desktop bleibt wie er ist.
 */
function showShareButton(): void {
    if (!document.documentElement.classList.contains("ios") || typeof navigator.share !== "function"
        || document.getElementById("btn-share-address")) {
        return;
    }
    const button = document.createElement("button");
    button.id = "btn-share-address";
    button.type = "button";
    button.className = "btn btn-secondary";
    button.textContent = browser.i18n.getMessage("buttonShareAddress") || "Share address";
    button.addEventListener("click", () => {
        navigator.share({ "text": angezeigteAdresse }).catch((err: unknown) => {
            // Abbrechen im Teilen-Blatt ist kein Fehler.
            console.warn("[Aionda Mail] Teilen beendet:", err);
        });
    });
    elById("error_msg").after(button);
}

document.querySelector("form")!.addEventListener("submit", createAddress);

elById("btn-address-manager").addEventListener("click", addressManager);

elById("btn-close").addEventListener("click", () => {
    schliessen();
});

// Auto-resize window to fit content
document.addEventListener("DOMContentLoaded", () => {
    // Im Popup bestimmt der Browser die Groesse; `windows.update` traefe dort
    // das Browserfenster des Kunden.
    if (imPopup) {
        document.body.classList.add("im-popup");
        return;
    }
    setTimeout(async () => {
        try {
            const card = document.querySelector<HTMLElement>(".card")!;
            const header = document.querySelector<HTMLElement>(".header")!;
            const container = document.querySelector<HTMLElement>(".container")!;

            const contentHeight = header.offsetHeight + container.offsetHeight + 40; // padding
            const contentWidth = Math.max(card.offsetWidth + 40, 500);

            await fensterAnpassen((currentWindow) => {
                // Calculate the difference between window size and viewport
                const chromeHeight = currentWindow.height! - window.innerHeight;
                const chromeWidth = currentWindow.width! - window.innerWidth;

                // New window size = content + browser chrome
                const newHeight = Math.min(contentHeight + chromeHeight, screen.availHeight - 100);
                const newWidth = Math.min(contentWidth + chromeWidth, 650);

                // Center on screen
                return {
                    width: newWidth,
                    height: newHeight,
                    left: Math.round((screen.width - newWidth) / 2),
                    top: Math.round((screen.height - newHeight) / 2),
                };
            });
        } catch (err) {
            console.log("[Create Address] Auto-resize failed:", err);
        }
    }, 100); // Small delay to ensure content is rendered
});

export {};
