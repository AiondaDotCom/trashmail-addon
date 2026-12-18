import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installBrowserMock, type BrowserMock } from "../helpers/browser-mock";
import { loadHtmlBody, resetDocumentListeners, stubCommonGlobals, stubWindowNavigation, tick } from "./_helpers";
import { safariChoice, safariAccount, safariCreate, safariDefaults, safariAction } from "../../ts/safari";

const first = { id: "one", name: "Anne", host: "mail.aionda.com" };
const second = { id: "two", name: "Bert", host: "dev.mail.aionda.com" };
let mock: BrowserMock;
let accounts: typeof first[];
let mode = "auto";
let revision = "r1";
const send = vi.fn(async (_app: string, request: {action: string}) => {
    switch (request.action) {
        case "accounts": return { accounts: mode === "off" ? [] : accounts, revision, mode, app: accounts[0] };
        case "disconnect": mode = "off"; return {};
        case "connect": mode = "auto"; return {};
        case "defaults": return { emails: ["test@dev.mail.aionda.com"], domains: ["dev.mail.aionda.com"] };
        case "create": return { created: true };
        default: throw new Error();
    }
});

describe("Safari App-Anmeldung #c204188e", () => {
    beforeEach(() => {
        vi.resetModules();
        resetDocumentListeners();
        mock = installBrowserMock();
        send.mockClear();
        accounts = [first];
        mode = "auto";
        revision = "r1";
        Object.assign(mock.runtime, {
            getURL: (path: string) => "safari-web-extension://app/" + path,
            getManifest: () => ({ permissions: ["nativeMessaging"] }),
            sendNativeMessage: send,
        });
        stubCommonGlobals();
        stubWindowNavigation();
    });
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it("uses the only account without writing credentials", async () => {
        expect(await safariAccount()).toEqual({ ...first, revision });
        expect(mock.storage.sync.data.size).toBe(0);
        expect([...mock.storage.local.data.keys()]).toEqual(["safariMigrated"]);
    });
    it("follows the active app without showing a selector or guessing between accounts", async () => {
        await mock.storage.local.set({safariAccount: "old-selection"});
        loadHtmlBody("popup/popup.html");
        await import("../../ts/popup/popup");
        await tick();
        expect(document.querySelector("select")).toBeNull();
        expect(document.querySelector("#safari-state")?.textContent).toContain(first.name);
        accounts = [second];
        expect((await safariAccount())?.id).toBe(second.id);
        accounts = [first, second];
        expect(await safariAccount()).toBeUndefined();
    });
    it("keeps the existing login button with no configured app", async () => {
        accounts = [];
        loadHtmlBody("popup/popup.html");
        await import("../../ts/popup/popup");
        await tick();
        expect(document.querySelector("select")).toBeNull();
        expect(document.querySelector("#btn-address-manager span:last-child")?.hasAttribute("data-i18n")).toBe(false);
        expect(document.querySelector("#btn-address-manager")?.textContent).toContain("popupLoginButton");
    });
    it("respects disconnect across app changes until explicitly reconnected", async () => {
        await safariAction(await safariChoice(), "disconnect");
        accounts = [second];
        expect(await safariAccount()).toBeUndefined();
        await safariAction(await safariChoice(), "connect");
        expect((await safariAccount())?.id).toBe(second.id);
    });
    it.each(["popup", "menu"])("reconnects only on explicit address creation via %s", async source => {
        mode = "off";
        accounts = [second];
        if (source === "popup") {
            loadHtmlBody("popup/popup.html");
            await import("../../ts/popup/popup");
        } else {
            await import("../../ts/background");
        }
        await tick();
        expect(mode).toBe("off");
        if (source === "popup") {
            document.getElementById("btn-create-address")!.click();
        } else {
            mock.contextMenus.onClicked.trigger({ menuItemId: "paste-email", frameId: 2 },
                { id: 21, windowId: 4, url: "https://shop.test/" });
        }
        await tick(8);
        expect(mock.runtime.openOptionsPageCalls).toBe(0);
        expect(mode).toBe("auto");
        expect(send.mock.calls.filter(([, r]) => r.action === "connect")).toHaveLength(1);
        expect(send.mock.calls.some(([, r]) => r.action === "create")).toBe(false);
        if (source === "popup") { expect(document.querySelector("iframe")?.src).toContain("create-address.html"); }
        else { expect(mock.windows.created[0]?.url).toContain("create-address.html"); }
    });
    it.each(["missing", "offline", "manual"])("uses settings if direct connection fails (%s)", async reason => {
        mode = reason === "manual" ? "manual" : "off";
        if (reason === "missing") { accounts = []; }
        loadHtmlBody("popup/popup.html");
        await import("../../ts/popup/popup");
        await tick();
        const original = send.getMockImplementation()!;
        send.mockImplementation(async (app, request) => {
            if (request.action === "connect" || request.action === "defaults") { throw new Error(); }
            return original(app, request);
        });
        try {
            document.getElementById("btn-create-address")!.click();
            await tick(8);
            expect(mock.runtime.openOptionsPageCalls).toBe(1);
            expect(document.querySelector("iframe")).toBeNull();
            expect(send.mock.calls.some(([, r]) => r.action === "connect")).toBe(reason === "offline");
        } finally { send.mockImplementation(original); }
    });
    it("migrates a PAT once and drops the legacy data after native storage succeeds", async () => {
        await mock.storage.sync.set({ username: "test", password: "tmpat_test" });
        await safariChoice();
        expect(send.mock.calls[0][1]).toMatchObject({username: "test", pat: "tmpat_test"});
        expect(mock.storage.sync.data.has("password")).toBe(false);
        await safariChoice();
        expect(send.mock.calls[1][1]).toEqual({action:"accounts"});
    });
    it("refuses stale forms even on the same account", async () => {
        const account = await safariAccount();
        revision = "r2";
        await expect(safariCreate(account!, {})).rejects.toThrow();
        expect(send.mock.calls.some(([, r]) => r.action === "create")).toBe(false);
    });
    it("never sends native messages on Chrome", async () => {
        mock.runtime.getURL = () => "chrome-extension://app/";
        expect(await safariAccount()).toBeUndefined();
        expect(send).not.toHaveBeenCalled();
    });
    it("keeps legacy access on failed migration", async () => {
        await mock.storage.sync.set({ username:"test", password:"tmpat_test" });
        send.mockRejectedValueOnce(new Error());
        await expect(safariChoice()).rejects.toThrow();
        expect(mock.storage.sync.data.get("password")).toBe("tmpat_test");
    });
    it("rejects malformed defaults", async () => {
        send.mockResolvedValueOnce({ emails: [], domains: [] });
        await expect(safariDefaults(first)).rejects.toThrow();
    });
    it("blocks an open form if the app signed out", async () => {
        accounts = [];
        await expect(safariCreate(first, {})).rejects.toThrow();
        expect(send.mock.calls.map(([, request]) => request.action)).toEqual(["accounts"]);
    });
    it("creates through the app and never stores the session or the address", async () => {
        loadHtmlBody("create-address/create-address.html");
        const globals = stubCommonGlobals();
        await import("../../ts/create-address/mailfaker");
        await import("../../ts/create-address/create-address");
        await tick();
        mock.runtime.onMessage.trigger(["https://shop.test/", 7, 42, 0] as never);
        (document.getElementById("disposable-name") as HTMLInputElement).value = "safari";
        document.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
        await tick(8);
        expect(send).toHaveBeenCalledWith("com.aionda.iOS-MainApp", {
            action: "create", id: "one", revision, data: expect.objectContaining({disposable_name: "safari", disposable_domain: "dev.mail.aionda.com"}),
        });
        expect(globals.callAPI).not.toHaveBeenCalled();
        expect(mock.tabs.sentMessages).toContainEqual({ tabId: 42, message: "safari@dev.mail.aionda.com" });
        expect(mock.storage.local.data.has("session_id")).toBe(false);
        expect(mock.storage.local.data.has("previous_addresses")).toBe(false);
    });
});
