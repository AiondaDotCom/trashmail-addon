import { EClient } from "../e-client";

type Client = "chrome" | "firefox" | "opera" | "opera-store";

function identifyClient(api: typeof chrome): Client
{
    if (api.runtime.getURL("").startsWith("moz-extension://")) { return "firefox"; }
    // Opera kann dasselbe Paket aus zwei Stores mit unterschiedlichen Rückgabeadressen laden.
    if (api.runtime.id === "jppphpdfjiggbgnkbbblmhfheinbflnd") { return "opera-store"; }
    return navigator.userAgent.includes("OPR/") ? "opera" : "chrome";
}

function base64Url(bytes: Uint8Array): string
{
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function nonce(): string
{
    return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

function launch(api: typeof chrome, client: Client, url: string): Promise<string | undefined>
{
    const options = { url, interactive: true };
    if (client === "firefox")
    {
        return api.identity.launchWebAuthFlow(options);
    }
    // Opera unterstützt auch Versionen mit ausschließlich callbackbasierter Identity-API.
    return new Promise((resolve, reject) =>
    {
        api.identity.launchWebAuthFlow(options, result =>
        {
            if (api.runtime.lastError) { reject(new Error("Authorization interrupted")); }
            else { resolve(result); }
        });
    });
}

function callbackCode(result: string, redirect: string, state: string): string | undefined
{
    const callback = new URL(result);
    const params = new URLSearchParams(callback.hash.slice(1));
    callback.hash = "";
    if (callback.href !== redirect || params.get("state") !== state || [...params].length !== 2)
    {
        throw new Error("Unexpected authorization response");
    }
    if (params.get("error") === "access_denied") { return undefined; }
    const code = params.get("code");
    if (!code || !/^[A-Za-z0-9_-]{43}$/.test(code)) { throw new Error("Invalid authorization code"); }
    return code;
}

export async function connectAccount(api: typeof chrome, baseUrl: string)
{
    if (baseUrl !== "https://mail.aionda.com" && baseUrl !== "https://dev.mail.aionda.com")
    {
        throw new Error("Unexpected server");
    }
    const browser = identifyClient(api);
    const redirect = api.identity.getRedirectURL?.("connect") ?? `https://${api.runtime.id}.chromiumapp.org/connect`;
    const state = nonce();
    const verifier = nonce();
    const challenge = base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
    const result = await launch(api, browser, `${baseUrl}/?cmd=manager#addon-connect=${browser}.${state}.${challenge}`);
    const code = result && callbackCode(result, redirect, state);
    if (!code) { return { status: "cancelled" } as const; }

    const language = api.i18n.getUILanguage?.() || navigator.language;
    const client = new EClient(baseUrl, language.slice(0, 2));
    const response = await client.senden("addon_connect", { action: "exchange", code, state, browser, verifier });
    const data = response.data;
    if (response.success !== true || !data || typeof data !== "object" || Array.isArray(data))
    {
        throw new Error("Authorization failed");
    }
    const { username, token } = data as Record<string, unknown>;
    if (typeof username !== "string" || !username || typeof token !== "string" || !token)
    {
        throw new Error("Incomplete authorization");
    }
    return { status: "connected", username, token, data: data as Record<string, unknown> } as const;
}
