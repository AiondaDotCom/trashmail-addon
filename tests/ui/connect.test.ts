import { createHash, webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connectAccount } from "../../ts/options/connect";
import { EClient } from "../../ts/e-client";

const baseUrl = "https://mail.aionda.com";
const chromium = "https://fihbdpohplcdnhllhliaeapefmmpcdjo.chromiumapp.org/connect";
const operaStore = "https://jppphpdfjiggbgnkbbblmhfheinbflnd.chromiumapp.org/connect";
const firefox = "https://e9b7feddeef90688342725c284e56b3137295317.extensions.allizom.org/connect";
const code = "c".repeat(43);
const data = { username: "test", token: "addon_" + "t".repeat(43), domains: ["example.org"], real_emails: [] };

function setup(browser: string, callback = (url: string, state: string) => url + "#code=" + code + "&state=" + state) {
    const isFirefox = browser === "firefox";
    const opera = browser === "opera" || browser === "opera-store";
    const redirect = isFirefox ? firefox : browser === "opera-store" ? operaStore : chromium;
    if (opera) { vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Chrome/140 OPR/120"); }
    const launchWebAuthFlow = vi.fn(({ url, interactive }: chrome.identity.WebAuthFlowDetails, done?: (result: string) => void) => {
        expect(interactive).toBe(true);
        const state = url.split(".").at(-2)!;
        const result = callback(redirect, state);
        if (isFirefox) { return Promise.resolve(result); }
        done!(result);
    });
    const api = {
        runtime: { id: browser === "opera-store" ? "jppphpdfjiggbgnkbbblmhfheinbflnd" : "fihbdpohplcdnhllhliaeapefmmpcdjo", getURL: () => isFirefox ? "moz-extension://id/" : "chrome-extension://id/" },
        identity: { launchWebAuthFlow, getRedirectURL: opera ? undefined : () => redirect },
        i18n: { getUILanguage: opera ? undefined : () => "de" },
    } as unknown as typeof chrome;
    const exchange = vi.spyOn(EClient.prototype, "senden").mockResolvedValue({ success: true, data });
    return { api, exchange, launchWebAuthFlow };
}

describe("browser connection", () => {
    beforeEach(() => { vi.stubGlobal("crypto", webcrypto); });
    afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
    it.each(["firefox", "chrome", "opera", "opera-store"])("binds the %s callback to a fresh PKCE verifier", async browser => {
        const { api, exchange, launchWebAuthFlow } = setup(browser);
        await expect(connectAccount(api, baseUrl)).resolves.toMatchObject({ status: "connected", data });
        const url = launchWebAuthFlow.mock.calls[0]![0].url;
        const [state, challenge] = url.split(".").slice(-2);
        expect(state).toMatch(/^[a-zA-Z0-9_-]{43}$/);
        expect(url).toBe(baseUrl + "/?cmd=manager#addon-connect=" + browser + "." + state + "." + challenge);
        const verifier = exchange.mock.calls[0]![1].verifier as string;
        expect(verifier).toMatch(/^[a-zA-Z0-9_-]{43}$/);
        expect(url).not.toContain(verifier);
        expect(createHash("sha256").update(verifier).digest("base64url")).toEqual(challenge);
        expect(exchange).toHaveBeenCalledWith("addon_connect", { action: "exchange", code, state, browser, verifier });
        await connectAccount(api, baseUrl);
        expect(exchange.mock.calls[1]![1].state).not.toBe(state);
        expect(exchange.mock.calls[1]![1].verifier).not.toBe(verifier);
    });
    it.each(["wrong-origin", "wrong-path", "wrong-state", "duplicate-state", "duplicate-code", "malformed-code"])("rejects %s before exchange", async reason => {
        const { api, exchange } = setup("chrome", (url, state) => {
            if (reason === "wrong-origin") { url = "https://example.com/connect"; }
            if (reason === "wrong-path") { url += "/"; }
            if (reason === "wrong-state") { state = "x".repeat(43); }
            const result = url + "#code=" + (reason === "malformed-code" ? "short" : code) + "&state=" + state;
            return result + (reason === "duplicate-state" ? "&state=" + state : reason === "duplicate-code" ? "&code=" + code : "");
        });
        await expect(connectAccount(api, baseUrl)).rejects.toThrow();
        expect(exchange).not.toHaveBeenCalled();
    });
    it("rejects a Chrome Web Store callback in the Opera Store installation", async () => {
        const { api, exchange } = setup("opera-store", (_url, state) => chromium + "#code=" + code + "&state=" + state);
        await expect(connectAccount(api, baseUrl)).rejects.toThrow();
        expect(exchange).not.toHaveBeenCalled();
    });
    it("does not exchange a denial", async () => {
        const { api, exchange } = setup("firefox", (url, state) => url + "#error=access_denied&state=" + state);
        await expect(connectAccount(api, baseUrl)).resolves.toEqual({ status: "cancelled" });
        expect(exchange).not.toHaveBeenCalled();
    });
    it("refuses a custom host before launching", async () => {
        const { api, launchWebAuthFlow } = setup("chrome");
        await expect(connectAccount(api, "https://mail.aionda.com.example.org")).rejects.toThrow();
        expect(launchWebAuthFlow).not.toHaveBeenCalled();
    });
    it("does not report success on missing credentials", async () => {
        const { api, exchange } = setup("chrome");
        exchange.mockResolvedValue({ success: true, data: {} });
        await expect(connectAccount(api, baseUrl)).rejects.toThrow();
    });
});
