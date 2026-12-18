// #c204188e - nur aus Erweiterungsseiten und dem Hintergrund aufrufen.
// Im lokalen Browserprofil liegt ausschließlich die Auswahl, kein Anmeldemittel.
const api = (): typeof chrome => (globalThis as { browser?: typeof chrome }).browser ?? chrome;
const selectionKey = "safariAccount";

export interface SafariAccount {
    id: string;
    name: string;
    host: string;
}

interface Choice {
    accounts: SafariAccount[];
    selected?: SafariAccount;
    manual: boolean;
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

export function choose(accounts: SafariAccount[], saved: unknown): Choice {
    const manual = saved === "manual";
    const selected = manual ? undefined : accounts.find(a => a.id === saved) ??
        (accounts.length === 1 && !saved ? accounts[0] : undefined);
    return { accounts, selected, manual };
}

async function native(message: object): Promise<Record<string, unknown>> {
    const response: unknown = await api().runtime.sendNativeMessage("com.aionda.iOS-MainApp", message);
    const result = response as Record<string, unknown> | null;
    if (!result || result.error) {
        throw new Error(api().i18n.getMessage(result?.error === "signedOut" ? "errorSessionExpired" : "safariUnavailable"));
    }
    return result;
}

export async function safariChoice(): Promise<Choice> {
    if (!safariAvailable()) { return choose([], undefined); }
    try {
        const [response, local] = await Promise.all([
            native({ action: "accounts" }), api().storage.local.get(selectionKey),
        ]);
        return choose(Array.isArray(response.accounts) ? response.accounts.filter(account) : [], local[selectionKey]);
    } catch {
        // Auch ältere App-Versionen ohne Nachrichtenweg müssen PATs weiter annehmen.
        return choose([], undefined);
    }
}

export async function safariAccount(): Promise<SafariAccount | undefined> {
    if (!safariAvailable()) { return undefined; }
    const sync = await api().storage.sync.get(["username", "password"]);
    if (sync.username && sync.password) { return undefined; }
    return (await safariChoice()).selected;
}

export async function selectSafari(id: string): Promise<void> {
    await api().storage.local.set({ [selectionKey]: id });
}

export function showAccounts(choice: Choice, before: HTMLElement, manual: () => void): void {
    if (!choice.accounts.length) { return; }
    const select = document.createElement("select");
    select.setAttribute("aria-label", api().i18n.getMessage("optionsCurrentAccount"));
    select.className = "safari-account";
    if (!choice.selected && !choice.manual) {
        const prompt = new Option(api().i18n.getMessage("safariChoose"), "");
        prompt.disabled = true;
        select.add(prompt);
    }
    for (const a of choice.accounts) {
        const label = a.host === "mail.aionda.com" && choice.accounts.length === 1 ? a.name : `${a.name} · ${a.host}`;
        select.add(new Option(label, a.id));
    }
    select.add(new Option(api().i18n.getMessage("safariManual"), "manual"));
    select.value = choice.selected?.id ?? (choice.manual ? "manual" : "");
    select.addEventListener("change", async () => {
        await selectSafari(select.value);
        if (select.value === "manual") { manual(); }
        else { window.location.reload(); }
    });
    before.before(select);
}

function strings(items: unknown): items is string[] {
    return Array.isArray(items) && items.every(item => typeof item === "string");
}

export async function safariDefaults(a: SafariAccount) {
    const result = await native({ action: "defaults", id: a.id });
    if (!strings(result.emails) || !strings(result.domains) || !result.domains.length) {
        throw new Error(api().i18n.getMessage("safariUnavailable"));
    }
    return { real_emails: result.emails, domains: result.domains };
}

export async function safariCreate(a: SafariAccount, data: object): Promise<void> {
    if ((await safariAccount())?.id !== a.id) { throw new Error(api().i18n.getMessage("errorSessionExpired")); }
    const result = await native({ action: "create", id: a.id, data });
    if (result.created !== true) { throw new Error(api().i18n.getMessage("safariUnavailable")); }
}

export async function safariAddresses(a: SafariAccount): Promise<[string, string][]> {
    const result = await native({ action: "addresses", id: a.id });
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
