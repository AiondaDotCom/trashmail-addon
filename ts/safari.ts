// #38abb67f. SafariServices liefert die Profilkennung. Die Erweiterungsseiten
// erhalten nur den öffentlichen Zustand und eine Bindung an dessen Stand.
const api = (): typeof chrome => (globalThis as { browser?: typeof chrome }).browser ?? chrome;
export interface SafariAccount {
    id: string;
    name: string;
    host: string;
    revision?: string;
}
export interface SafariState {
    revision: string;
    mode: "auto" | "manual" | "off" | "unknown";
    selected?: SafariAccount;
    app?: SafariAccount;
    configured: boolean;
    temporary: boolean;
    rejected: boolean;
    pending?: string;
    confirmation: boolean;
    cleanup: boolean;
}
export function safariAvailable(): boolean {
    const runtime = api().runtime;
    return typeof runtime.sendNativeMessage === "function" &&
        runtime.getURL("").startsWith("safari-web-extension://") &&
        Boolean(runtime.getManifest().permissions?.includes("nativeMessaging"));
}

function account(value: unknown): value is SafariAccount {
    const a = value as Partial<SafariAccount> | null;
    return typeof a?.name === "string" && typeof a.id === "string" && Boolean(a.id) &&
        (a.host === "mail.aionda.com" || a.host === "dev.mail.aionda.com");
}

export const message = (key: string) => api().i18n.getMessage(key);
const reasons: Record<string, string> = {
    token: "safariRejected", signedOut: "errorSessionExpired", changed: "safariChanged",
    storage: "safariStorage", pending: "safariPending", invalid: "safariTarget",
    "12": "safariTaken", "24": "safariTaken", "27": "safariLimit", "29": "safariLimit",
    "73": "safariVault", "147": "safariTarget",
};
async function native(payload: object): Promise<Record<string, unknown>> {
    let result: Record<string, unknown> | null;
    try {
        result = await api().runtime.sendNativeMessage("com.aionda.iOS-MainApp", payload);
    } catch { throw new Error(message("safariUnavailable")); }
    if (!result || result.error) {
        throw new Error(message(reasons[String(result?.code ?? result?.error)] ?? "safariUnavailable"));
    }
    return result;
}

const legacyKeys = ["session_id", "real_emails", "domains", "previous_addresses",
    "is_opaque_account", "pending_create_address", "safariAccount"];
export async function safariChoice(): Promise<SafariState> {
    const storage = api().storage;
    const local = await storage.local.get(["safariAccount", "safariMigrated"]);
    const migrating = local.safariMigrated !== true;
    const old = migrating ? await storage.sync.get(["username", "password"]) : {};
    const valid = typeof old.username === "string" && Boolean(old.username) &&
        typeof old.password === "string" && old.password.startsWith("tmpat_");
    const result = await native({ action: "accounts", ...(migrating ? {
        manual: local.safariAccount === "manual",
        invalid: !valid && Boolean(old.username || old.password),
        ...(valid ? { username: old.username, pat: old.password } : {}),
    } : {}) });
    const revision = result.revision;
    const mode = result.mode;
    if (typeof revision !== "string" || !["auto", "manual", "off", "unknown"].includes(String(mode))) {
        throw new Error(message("safariUnavailable"));
    }
    let cleanup = false;
    if (migrating && mode !== "unknown") {
        try {
            // Der native Import ist bereits dauerhaft. Keine neueren Daten löschen.
            const current = await storage.sync.get(["username", "password"]);
            if (current.username === old.username && current.password === old.password) {
                if (old.username || old.password) { await storage.sync.remove(["username", "password"]); }
                await storage.local.remove(legacyKeys);
                await storage.local.set({ safariMigrated: true });
            } else { cleanup = true; }
        } catch { cleanup = true; }
    }
    const selected = Array.isArray(result.accounts) && result.accounts.length === 1 &&
        account(result.accounts[0]) ? { ...result.accounts[0], revision } : undefined;
    return { selected, revision, mode: mode as SafariState["mode"], cleanup,
        app: account(result.app) ? result.app : undefined, configured: result.configured === true,
        temporary: result.temporary === true, rejected: result.rejected === true,
        confirmation: result.confirmation === true, pending: typeof result.pending === "string" ? result.pending : undefined };
}

export async function safariAccount(): Promise<SafariAccount | undefined> {
    if (!safariAvailable()) { return undefined; }
    return (await safariChoice()).selected;
}

export async function safariAction(state: SafariState, action: string, data: object = {}) {
    const result = await native({ ...data, action, revision: state.revision,
        ...(state.selected ? { id: state.selected.id } : {}),
        ...(state.pending ? { pending: state.pending } : {}) });
    if (["manual", "register", "connect", "disconnect"].includes(action)) {
        await api().storage.local.set({ safariChanged: Date.now() }).catch(() => undefined);
    }
    return result;
}

export function safariStatus(state: SafariState): string {
    if (state.rejected) { return message("safariRejected"); }
    if (state.mode === "unknown") { return message("safariUnknown"); }
    if (state.mode === "off") { return message("optionsNotLoggedIn"); }
    const mode = message(state.temporary ? "safariTemporary" : state.mode === "manual" ? "safariToken" : "safariAuto");
    if (!state.selected) { return `${mode} · ${message(state.configured ? "safariWait" : "optionsNotLoggedIn")}`; }
    return `${mode} · ${state.selected.name}${state.selected.host === "mail.aionda.com" ? "" : ` · ${state.selected.host}`}`;
}

export async function safariDefaults(a: SafariAccount) {
    const result = await native({ action: "defaults", id: a.id, revision: a.revision });
    const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === "string");
    if (!strings(result.emails) || !strings(result.domains) || !result.domains.length) {
        throw new Error(message("safariUnavailable"));
    }
    return { real_emails: result.emails, domains: result.domains };
}

// Ausschließlich der bewusste Klick auf „Adresse hinzufügen“ darf nach
// einer Safari-Abmeldung neu verbinden. Ein manueller PAT bleibt maßgeblich.
export async function safariPrepareAddress(): Promise<boolean> {
    try {
        const state = await safariChoice();
        if (state.mode === "off" && state.app) {
            await safariAction(state, "connect");
            const connected = await safariChoice();
            return connected.mode === "auto" && connected.selected?.id === state.app.id && !connected.pending;
        }
        if (!state.selected || state.pending) { return false; }
        await safariDefaults(state.selected);
        return true;
    } catch { return false; }
}

export async function safariCreate(a: SafariAccount, data: object): Promise<void> {
    const now = await safariAccount();
    if (!now || now.id !== a.id || now.revision !== a.revision) { throw new Error(message("safariChanged")); }
    const result = await native({ action: "create", id: a.id, revision: a.revision, data });
    if (result.created !== true) { throw new Error(message("safariPending")); }
}

export async function safariAddresses(a: SafariAccount): Promise<[string, string][]> {
    const result = await native({ action: "addresses", id: a.id, revision: a.revision });
    const pairs: [string, string][] = [];
    if (Array.isArray(result.addresses)) {
        for (const entry of result.addresses as { address?: unknown; website?: unknown }[]) {
            if (typeof entry.address === "string" && typeof entry.website === "string" && entry.website) {
                pairs.push([entry.address, entry.website]);
            }
        }
    }
    return pairs;
}
