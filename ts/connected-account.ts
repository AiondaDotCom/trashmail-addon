import { EClient } from "./e-client";

const api = (): typeof chrome => (globalThis as { browser?: typeof chrome }).browser ?? chrome;
const origins = new Set(["https://mail.aionda.com", "https://dev.mail.aionda.com"]);
const localKeys = ["connectedAccount", "session_id", "is_opaque_account", "real_emails", "domains", "previous_addresses"];

export interface ConnectedAccount {
    username: string;
    token: string;
    baseUrl: string;
}

function valid(value: unknown): value is ConnectedAccount {
    const account = value as Partial<ConnectedAccount> | undefined;
    return typeof account?.username === "string" && account.username.length > 0 &&
        typeof account.token === "string" && /^addon_[A-Za-z0-9_-]{43}$/.test(account.token) &&
        typeof account.baseUrl === "string" && origins.has(account.baseUrl);
}

// Die Freigabe gehört genau diesem Browserprofil. Auch nach einem Wechsel
// des Debug-Servers darf sie nur zurück an den ausstellenden Server gehen.
export async function connectedAccount(): Promise<ConnectedAccount | undefined> {
    const { connectedAccount: account } = await api().storage.local.get("connectedAccount");
    return valid(account) ? account : undefined;
}

function client(account: ConnectedAccount): EClient {
    return new EClient(account.baseUrl, (api().i18n.getUILanguage?.() ?? navigator.language).slice(0, 2));
}

async function revoke(account: ConnectedAccount): Promise<void> {
    const response = await client(account).senden("addon_connect", { action: "revoke", token: account.token });
    if (!response.success && response.error_code !== 10) {
        throw new Error(api().i18n.getMessage("errorSessionExpired"));
    }
}

export async function disconnectConnectedAccount(): Promise<void> {
    const account = await connectedAccount();
    if (!account) { return; }
    await revoke(account);
    if ((await connectedAccount())?.token === account.token) {
        await api().storage.local.remove(localKeys);
    }
}

export async function saveConnectedAccount(username: string, token: string, data: Record<string, unknown>, baseUrl: string): Promise<void> {
    const account = { username, token, baseUrl };
    const strings = (list: unknown): list is string[] => Array.isArray(list) && list.every(item => typeof item === "string");
    if (!valid(account) || !strings(data.domains) || !data.domains.length || !strings(data.real_emails)) {
        throw new Error(api().i18n.getMessage("errorSessionExpired"));
    }
    const storage = api().storage;
    const previous = await connectedAccount();
    try {
        await (storage.sync ?? storage.local).remove(["username", "password"]);
        await storage.local.remove(["session_id", "is_opaque_account"]);
        await storage.local.set({
            connectedAccount: account, domains: data.domains, real_emails: data.real_emails, previous_addresses: {},
        });
    } catch (error) {
        await revoke(account).catch(() => undefined);
        throw error;
    }
    if (previous && previous.token !== token) {
        await revoke(previous).catch(() => undefined);
    }
}

export async function connectedRequest(account: ConnectedAccount, command: "create_dea" | "list_real_emails" | "read_dea",
    params: Record<string, unknown> = {}): Promise<unknown> {
    const expired = () => new Error(api().i18n.getMessage("errorSessionExpired"));
    if ((await connectedAccount())?.token !== account.token) { throw expired(); }
    const result = await client(account).senden("addon_connect", { action: "request", token: account.token, command, params });
    if ((await connectedAccount())?.token !== account.token) { throw expired(); }
    if (result.success !== true) {
        if (result.error_code === 10) {
            await api().storage.local.remove(localKeys);
            throw expired();
        }
        throw new Error(typeof result.msg === "string" ? result.msg : api().i18n.getMessage("errorGenericServer"));
    }
    return result.data;
}
