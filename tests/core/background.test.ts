/**
 * Unit tests for ts/background.ts (ported from background.js).
 *
 * background.ts has import-time side effects (context menu, listener
 * registration, auto-login chain), so every test does a fresh
 * vi.resetModules() + re-import. It talks to the rest of the extension purely
 * through globals: `callAPI` (from api.js) and `org_domain` (from
 * publicsuffixlist.js) — both stubbed on globalThis before import. importScripts
 * is undefined under jsdom, so the Chrome service-worker require() is skipped.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installBrowserMock, type BrowserMock } from '../helpers/browser-mock';

const flush = async (): Promise<void> => { await new Promise((resolve) => setTimeout(resolve, 0)); await new Promise((resolve) => setTimeout(resolve, 0)); };

let mock: BrowserMock;
let callAPI: ReturnType<typeof vi.fn>;
let orgDomain: ReturnType<typeof vi.fn>;

/** Stubs fetch so background's public_suffix.json load resolves to [rules, exceptions]. */
function stubSuffixFetch(): void {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => [{}, {}] })));
}

function setGuardianGlobals(values: Record<string, unknown>): void {
    for (const [key, value] of Object.entries(values)) {
        (globalThis as Record<string, unknown>)[key] = value;
    }
}

function clearGuardianGlobals(): void {
    for (const key of ['guardianEnabled', 'guardianInitialized', 'publicKeys', 'tabSecurityStatus', 'isProtectedHost', 'ed25519Supported', 'ServiceWorkerGlobalScope']) {
        delete (globalThis as Record<string, unknown>)[key];
    }
}

async function importBackground(): Promise<void> {
    await import('../../ts/background');
    await flush();
}

beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
    clearGuardianGlobals();
    mock = installBrowserMock();
    callAPI = vi.fn(async () => ({}));
    orgDomain = vi.fn((url: URL) => url.hostname);
    (globalThis as Record<string, unknown>)['callAPI'] = callAPI;
    (globalThis as Record<string, unknown>)['org_domain'] = orgDomain;
    stubSuffixFetch();
});

afterEach(() => {
    clearGuardianGlobals();
});

describe('install / onInstalled', () => {
    it('opens the connection page directly after a new installation', async () => {
        await importBackground();
        mock.runtime.onInstalled.trigger({ reason: 'install' });
        await flush();
        expect(mock.tabs.list.map(tab => tab.url)).toEqual([mock.runtime.getURL('options/welcome.html')]);
    });

    it('does not open a tab when the user has credentials', async () => {
        await mock.storage.sync.set({ username: 'alice', password: 'tmpat_test' });
        await importBackground();
        mock.runtime.onInstalled.trigger({ reason: 'install' });
        await flush();
        expect(mock.tabs.list).toHaveLength(0);
    });

    it('does not interrupt the user during a service worker update', async () => {
        setGuardianGlobals({ ServiceWorkerGlobalScope: class {} });
        await importBackground();
        mock.runtime.onInstalled.trigger({ reason: 'update' });
        await flush();
        expect(mock.tabs.list).toHaveLength(0);
    });
});

describe('context menu bootstrap', () => {
    it('creates the paste-email root entry on load', async () => {
        await importBackground();
        expect(mock.contextMenus.entries.some((entry) => entry['id'] === 'paste-email')).toBe(true);
    });

    it('calls importScripts in a service-worker context', async () => {
        const importScriptsMock = vi.fn();
        (globalThis as Record<string, unknown>)['importScripts'] = importScriptsMock;
        try {
            await importBackground();
            expect(importScriptsMock).toHaveBeenCalledWith('api.js', 'publicsuffixlist.js', 'guardian.js');
        } finally {
            delete (globalThis as Record<string, unknown>)['importScripts'];
        }
    });
});

describe('paste-address shortcut', () => {
    it('uses the supplied tab and ignores unrelated commands', async () => {
        await importBackground();
        const tab = { id: 8, windowId: 2, url: 'https://shop.test/' };
        mock.commands.onCommand.trigger('other', tab);
        await flush();
        expect(mock.windows.created).toHaveLength(0);
        mock.commands.onCommand.trigger('paste-address', tab);
        await flush();
        expect(mock.storage.local.data.get('pending_create_address')).toMatchObject({ tabId: 8, frameId: 0 });
        expect(mock.windows.created[0]?.url).toContain('welcome.html');
    });
    it('uses the active tab when the browser omits the tab', async () => {
        await mock.storage.sync.set({ username: 'bob', password: 'tmpat_test' });
        await importBackground();
        mock.commands.onCommand.trigger('paste-address');
        await flush();
        expect(mock.windows.created).toHaveLength(0);
        await mock.tabs.create({ url: 'https://shop.test/' });
        mock.commands.onCommand.trigger('paste-address');
        await flush();
        expect(mock.windows.created[0]?.url).toContain('create-address.html');
    });
});

describe('contextMenus.onClicked', () => {
    it('opens the create-address popup window for the paste-email item when logged in', async () => {
        await mock.storage.sync.set({ username: 'bob', password: 'tmpat_x' });
        await importBackground();
        mock.contextMenus.onClicked.trigger(
            { menuItemId: 'paste-email', frameId: 0 },
            { id: 7, url: 'https://site.test/', windowId: 1 },
        );
        await flush();
        expect(mock.windows.created.length).toBe(1);
        expect(mock.windows.created[0]!['type']).toBe('popup');
        expect(String(mock.windows.created[0]!['url'])).toContain('create-address');
    });

    it('opens the login window and remembers the intent when logged out', async () => {
        // Kein username/password -> nach Logout darf nicht das leere Formular kommen.
        await importBackground();
        mock.contextMenus.onClicked.trigger(
            { menuItemId: 'paste-email', frameId: 0 },
            { id: 7, url: 'https://site.test/', windowId: 1 },
        );
        await flush();
        expect(mock.windows.created.length).toBe(1);
        expect(String(mock.windows.created[0]!['url'])).toContain('welcome.html');
        // Absicht gemerkt, damit sie nach dem Login fortgesetzt werden kann.
        const pending = mock.storage.local.data.get('pending_create_address') as { url?: string; tabId?: number; frameId?: number; ts?: number };
        expect(pending).toMatchObject({ url: 'https://site.test/', tabId: 7, frameId: 0 });
        expect(typeof pending.ts).toBe('number');
    });

    it('resumes the pending create-address after auth_completed', async () => {
        await mock.storage.local.set({ pending_create_address: { url: 'https://p.test/', windowId: 3, tabId: 7, frameId: 0, ts: Date.now() } });
        await importBackground();

        mock.runtime.onMessage.trigger({ action: 'auth_completed' }, {}, () => undefined);
        await flush();

        // Formular geoeffnet und Pending-Absicht verbraucht.
        expect(mock.windows.created.length).toBe(1);
        expect(String(mock.windows.created[0]!['url'])).toContain('create-address');
        expect(mock.storage.local.data.has('pending_create_address')).toBe(false);

        // Kontext wird an das neue Fenster durchgereicht.
        const popupTabId = 100;
        mock.tabs.onUpdated.trigger(popupTabId, { status: 'complete' }, { id: popupTabId, url: 'about:blank', windowId: 500 });
        await flush();
        expect(mock.tabs.sentMessages).toContainEqual({ tabId: popupTabId, message: ['https://p.test/', 3, 7, 0] });
    });

    it('does NOT resume a stale pending intent (older than 2 min)', async () => {
        await mock.storage.local.set({ pending_create_address: { url: 'https://old.test/', windowId: 3, tabId: 7, frameId: 0, ts: Date.now() - 130_000 } });
        await importBackground();

        mock.runtime.onMessage.trigger({ action: 'auth_completed' }, {}, () => undefined);
        await flush();

        // Kein Formular, aber die veraltete Absicht ist aufgeraeumt.
        expect(mock.windows.created.length).toBe(0);
        expect(mock.storage.local.data.has('pending_create_address')).toBe(false);
    });

    it('pastes a previous address by sending the menu id to the tab', async () => {
        await importBackground();
        mock.contextMenus.onClicked.trigger(
            { menuItemId: 'foo@trashmail.com', frameId: 3 },
            { id: 9, url: 'https://site.test/', windowId: 1 },
        );
        await flush();
        expect(mock.tabs.sentMessages).toContainEqual({ tabId: 9, message: 'foo@trashmail.com' });
    });

    it('forwards the parent context to the popup once its tab finishes loading', async () => {
        await mock.storage.sync.set({ username: 'bob', password: 'tmpat_x' });
        await importBackground();
        mock.contextMenus.onClicked.trigger(
            { menuItemId: 'paste-email', frameId: 0 },
            { id: 7, url: 'https://parent.test/', windowId: 3 },
        );
        await flush();
        // The mock's windows.create returns a fresh popup tab (id 100 in a fresh mock).
        const popupTabId = 100;
        // status !== "complete" → handler must ignore it.
        mock.tabs.onUpdated.trigger(popupTabId, { status: 'loading' }, { id: popupTabId, url: 'about:blank', windowId: 500 });
        expect(mock.tabs.sentMessages.some((m) => Array.isArray(m.message))).toBe(false);
        // status === "complete" → parent context is delivered.
        mock.tabs.onUpdated.trigger(popupTabId, { status: 'complete' }, { id: popupTabId, url: 'about:blank', windowId: 500 });
        await flush();
        expect(mock.tabs.sentMessages).toContainEqual({ tabId: popupTabId, message: ['https://parent.test/', 3, 7, 0] });
    });
});

describe('iOS ohne Fenster-API (#26f94a61)', () => {
    it('WAECHTER: öffnet das Formular als Tab und reicht den Eltern-Kontext an DIESEN Tab durch', async () => {
        delete (mock as unknown as Record<string, unknown>)['windows'];
        await mock.storage.sync.set({ username: 'bob', password: 'tmpat_x' });
        await importBackground();
        mock.contextMenus.onClicked.trigger(
            { menuItemId: 'paste-email', frameId: 0 },
            { id: 7, url: 'https://parent.test/', windowId: 3 },
        );
        await flush();
        expect(mock.tabs.list).toHaveLength(1);
        const formTab = mock.tabs.list[0]!;
        expect(formTab.url).toContain('create-address/create-address.html');
        // Ein fremder Tab darf den Kontext nicht bekommen.
        mock.tabs.onUpdated.trigger(formTab.id + 1, { status: 'complete' }, { id: formTab.id + 1 });
        mock.tabs.onUpdated.trigger(formTab.id, { status: 'complete' }, { id: formTab.id });
        await flush();
        expect(mock.tabs.sentMessages.filter((m) => Array.isArray(m.message)))
            .toEqual([{ tabId: formTab.id, message: ['https://parent.test/', 3, 7, 0] }]);
    });

    it('öffnet die Anmeldung als Tab, wenn abgemeldet', async () => {
        delete (mock as unknown as Record<string, unknown>)['windows'];
        await importBackground();
        mock.contextMenus.onClicked.trigger(
            { menuItemId: 'paste-email', frameId: 0 },
            { id: 7, url: 'https://site.test/', windowId: 1 },
        );
        await flush();
        expect(mock.tabs.list.map((t) => t.url)).toEqual([expect.stringContaining('options/welcome.html')]);
    });
});

describe('updateContextMenu (via tabs.onUpdated)', () => {
    it('adds a previous-address entry using organizational-domain suffix matching', async () => {
        await mock.storage.local.set({ previous_addresses: { 'example.com': [['addr@dev', 'https://example.com/']] } });
        mock.i18n.messages.set('menuPastePrevious', '$1');
        await importBackground();

        mock.tabs.onUpdated.trigger(1, {}, { id: 1, url: 'https://sub.example.com/', windowId: 1 });
        await flush();

        const entry = mock.contextMenus.entries.find((item) => item['id'] === 'addr@dev');
        expect(entry).toBeDefined();
        expect(entry!['title']).toBe('addr@dev (example.com)');
    });

    it('returns early when the tab has no url', async () => {
        await importBackground();
        const removeAll = vi.spyOn(mock.contextMenus, 'removeAll');
        await Promise.all(mock.tabs.onUpdated.trigger(1, {}, { id: 1, url: '', windowId: 1 }));
        await flush();
        expect(removeAll).not.toHaveBeenCalled();
    });

    it('returns early on an invalid tab url without throwing', async () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        await importBackground();
        await Promise.all(mock.tabs.onUpdated.trigger(1, {}, { id: 1, url: 'http://[::bad url', windowId: 1 }));
        await flush();
        expect(errorSpy).toHaveBeenCalledWith('Error while parsing the URL:', 'http://[::bad url', expect.anything());
        errorSpy.mockRestore();
    });

    it('skips a repeated identical domain but re-runs after a storage.onChanged invalidation', async () => {
        await importBackground();
        const removeAll = vi.spyOn(mock.contextMenus, 'removeAll');

        await Promise.all(mock.tabs.onUpdated.trigger(1, {}, { id: 1, url: 'https://a.test/', windowId: 1 }));
        await flush();
        expect(removeAll).toHaveBeenCalledTimes(1);

        // Same domain again → early return, no rebuild.
        await Promise.all(mock.tabs.onUpdated.trigger(1, {}, { id: 1, url: 'https://a.test/x', windowId: 1 }));
        await flush();
        expect(removeAll).toHaveBeenCalledTimes(1);

        // Invalidate cached domain, then the same domain rebuilds again.
        mock.storage.onChanged.trigger({ previous_addresses: { newValue: {} } }, 'local');
        await Promise.all(mock.tabs.onUpdated.trigger(1, {}, { id: 1, url: 'https://a.test/', windowId: 1 }));
        await flush();
        expect(removeAll).toHaveBeenCalledTimes(2);
    });

    it('updates the menu when the active tab changes (onActivated)', async () => {
        mock.tabs.list.push({ id: 5, url: 'https://activated.test/', windowId: 1, active: true });
        await importBackground();
        const removeAll = vi.spyOn(mock.contextMenus, 'removeAll');
        mock.tabs.onActivated.trigger({ tabId: 5 });
        await flush();
        expect(removeAll).toHaveBeenCalled();
    });
});

describe('auto-login chain', () => {
    it('skips silently when no credentials are stored', async () => {
        await importBackground();
        expect(callAPI).not.toHaveBeenCalled();
        expect(mock.storage.local.data.has('previous_addresses')).toBe(false);
    });

    it('classic login stores domains (array), real emails and previous addresses', async () => {
        await mock.storage.sync.set({ username: 'bob', password: 'plainpass' });
        callAPI.mockImplementation(async (data: { cmd: string }) => {
            if (data.cmd === 'login') {
                return { session_id: 's1', domain_name_list: ['a.com', 'b.com'], real_email_list: { 'me@x.com': 1 } };
            }
            return [{ website: 'https://shop.example.com', disposable_name: 'foo', disposable_domain: 'trashmail.com' }];
        });
        await importBackground();

        expect(mock.storage.local.data.get('domains')).toEqual(['a.com', 'b.com']);
        expect(mock.storage.local.data.get('real_emails')).toEqual(['me@x.com']);
        expect(mock.storage.local.data.get('previous_addresses')).toEqual({
            'shop.example.com': [['foo@trashmail.com', 'https://shop.example.com']],
        });
        expect(orgDomain).toHaveBeenCalled();
    });

    it('REGRESSION: domain_name_list as an OBJECT is reduced to its keys (Array.isArray guard)', async () => {
        await mock.storage.sync.set({ username: 'bob', password: 'plainpass' });
        callAPI.mockImplementation(async (data: { cmd: string }) => {
            if (data.cmd === 'login') {
                return { session_id: 's1', domain_name_list: { 'a.com': 1, 'b.com': 1 }, real_email_list: { 'me@x.com': 1 } };
            }
            return [];
        });
        await importBackground();
        expect(mock.storage.local.data.get('domains')).toEqual(['a.com', 'b.com']);
    });

    it('survives a failing public_suffix.json load (rejected → caught, no addresses stored)', async () => {
        await mock.storage.sync.set({ username: 'bob', password: 'plainpass' });
        callAPI.mockImplementation(async (data: { cmd: string }) => {
            if (data.cmd === 'login') {
                return { session_id: 's1', domain_name_list: ['a.com'], real_email_list: { 'me@x.com': 1 } };
            }
            return [{ website: 'https://shop.example.com', disposable_name: 'foo', disposable_domain: 'trashmail.com' }];
        });
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, json: async () => [{}, {}] })));
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        await importBackground();
        // The suffix load rejects with a clear Error → propagates through the chain →
        // the outer .catch logs it and aborts the update, so no previous_addresses are
        // written (no confusing "undefined is not iterable" detour anymore).
        expect(mock.storage.local.data.has('previous_addresses')).toBe(false);
        expect(warnSpy).toHaveBeenCalledWith(
            '[TrashMail] Auto-login failed:',
            'Public Suffix List konnte nicht geladen werden',
        );
        warnSpy.mockRestore();
    });

    it('PAT account uses the stored session_id and calls read_dea only', async () => {
        await mock.storage.sync.set({ username: 'bob', password: 'tmpat_secrettoken' });
        await mock.storage.local.set({ session_id: 'stored-sess' });
        callAPI.mockResolvedValue([]); // read_dea returns an (empty) address list
        await importBackground();

        expect(callAPI).toHaveBeenCalledTimes(1);
        expect(callAPI).toHaveBeenCalledWith({ cmd: 'read_dea', session_id: 'stored-sess' });
    });
});

/**
 * Sitzung wiederverwenden statt bei jedem Aufwachen anmelden (Version 6.1.3).
 *
 * Unter MV3 wird das Hintergrundskript ständig entladen und neu geweckt;
 * jedes Aufwachen ist ein neuer Import dieses Moduls. Bis 6.1.2 stand auf
 * oberster Ebene ein unbedingtes cmd=login (Prod, 03.11.2026: ~48.000
 * Anmeldungen am Tag von ~766 Konten). Diese Tests importieren das Modul
 * deshalb mehrfach hintereinander auf DEMSELBEN Speicher - genau das, was
 * der Browser tut.
 */
describe('Sitzung wiederverwenden (kein cmd=login pro Aufwachen)', () => {
    const sessionRejected = (): Error => Object.assign(new Error('Nicht eingeloggt oder Session abgelaufen.'), { errorCode: 2 });

    /** Server-Attrappe: kennt genau die Sitzungen in `valid`; login vergibt eine neue. */
    function fakeServer(valid: Set<string>): { logins: () => number } {
        let counter = 0;
        callAPI.mockImplementation(async (data: { cmd: string; session_id?: string }) => {
            if (data.cmd === 'login') {
                counter += 1;
                const sid = `neu-${counter}`;
                valid.add(sid);
                return { session_id: sid, domain_name_list: ['a.com'], real_email_list: { 'me@x.com': 1 } };
            }
            if (data.cmd === 'read_dea') {
                if (!data.session_id || !valid.has(data.session_id)) {
                    throw sessionRejected();
                }
                return [];
            }
            throw new Error(`unerwarteter Befehl ${data.cmd}`);
        });
        return { logins: () => counter };
    }

    async function wakeAgain(): Promise<void> {
        vi.resetModules();
        await importBackground();
    }

    const cmds = (): string[] => callAPI.mock.calls.map((call) => (call[0] as { cmd: string }).cmd);

    it('(a) zweiter Start mit gespeicherter gültiger Sitzung: kein cmd=login, read_dea mit der gespeicherten Sitzung', async () => {
        await mock.storage.sync.set({ username: 'bob', password: 'plainpass' });
        const server = fakeServer(new Set());

        await importBackground();            // erster Start: keine Sitzung → genau eine Anmeldung
        expect(server.logins()).toBe(1);
        expect(mock.storage.local.data.get('session_id')).toBe('neu-1');

        callAPI.mockClear();
        await wakeAgain();                   // zweites Aufwachen
        await wakeAgain();                   // drittes Aufwachen
        expect(cmds()).toEqual(['read_dea', 'read_dea']);
        expect(callAPI).toHaveBeenCalledWith({ cmd: 'read_dea', session_id: 'neu-1' });
        expect(server.logins()).toBe(1);
    });

    it('(a) gespeicherte gültige Sitzung schon beim ERSTEN Start: kein cmd=login', async () => {
        await mock.storage.sync.set({ username: 'bob', password: 'plainpass' });
        await mock.storage.local.set({ session_id: 'gespeichert' });
        const server = fakeServer(new Set(['gespeichert']));
        await importBackground();
        expect(cmds()).toEqual(['read_dea']);
        expect(server.logins()).toBe(0);
    });

    it('(b) Server lehnt die gespeicherte Sitzung ab: genau eine Anmeldung, neue Sitzung gespeichert, read_dea wiederholt', async () => {
        await mock.storage.sync.set({ username: 'bob', password: 'plainpass' });
        await mock.storage.local.set({ session_id: 'abgelaufen' });
        const server = fakeServer(new Set());
        await importBackground();

        expect(cmds()).toEqual(['read_dea', 'login', 'read_dea']);
        expect(callAPI.mock.calls[0]![0]).toEqual({ cmd: 'read_dea', session_id: 'abgelaufen' });
        expect(callAPI.mock.calls[2]![0]).toEqual({ cmd: 'read_dea', session_id: 'neu-1' });
        expect(server.logins()).toBe(1);
        expect(mock.storage.local.data.get('session_id')).toBe('neu-1');
        expect(mock.storage.local.data.get('domains')).toEqual(['a.com']);

        // Und danach wieder Ruhe: das nächste Aufwachen nutzt die neue Sitzung.
        callAPI.mockClear();
        await wakeAgain();
        expect(cmds()).toEqual(['read_dea']);
    });

    it('(b) anderer Fehler als „Sitzung abgelehnt" (Netz, 500): KEINE Anmeldung', async () => {
        await mock.storage.sync.set({ username: 'bob', password: 'plainpass' });
        await mock.storage.local.set({ session_id: 'gespeichert' });
        callAPI.mockImplementation(async (data: { cmd: string }) => {
            if (data.cmd === 'read_dea') {
                throw Object.assign(new Error('502 Bad Gateway'), { httpStatus: 502 });
            }
            return { session_id: 'darf-nicht-entstehen' };
        });
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        await importBackground();
        warnSpy.mockRestore();
        expect(cmds()).toEqual(['read_dea']);
        expect(mock.storage.local.data.get('session_id')).toBe('gespeichert');
    });

    it('(b) abgelehnte Sitzung bei PAT-Konto: KEINE Anmeldung im Hintergrund (OPAQUE läuft dort nicht)', async () => {
        await mock.storage.sync.set({ username: 'bob', password: 'tmpat_secrettoken' });
        await mock.storage.local.set({ session_id: 'abgelaufen' });
        const server = fakeServer(new Set());
        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        await importBackground();
        warnSpy.mockRestore();
        expect(cmds()).toEqual(['read_dea']);
        expect(server.logins()).toBe(0);
    });
});

/**
 * Nacharbeit nach der Abnahme von 3d946a9 (Befunde M3, M7 und Sperre).
 */
describe('Hintergrund-Anmeldung: höchstens eine je Aufwachen, Sperre nach Fehlschlag', () => {
    const SPERRE = 'background_login_block';
    const SECHS_STUNDEN = 6 * 60 * 60 * 1000;
    const rejectedWith = (code: number): Error => Object.assign(new Error(`code ${code}`), { errorCode: code });

    const cmds = (): string[] => callAPI.mock.calls.map((call) => (call[0] as { cmd: string }).cmd);
    const logins = (): number => cmds().filter((c) => c === 'login').length;

    async function wakeAgain(): Promise<void> {
        vi.resetModules();
        await importBackground();
    }

    beforeEach(async () => {
        await mock.storage.sync.set({ username: 'bob', password: 'plainpass' });
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    it('M3: lehnt der Server auch die FRISCHE Sitzung ab, bleibt es bei einer Anmeldung und das Aufwachen bricht ab', async () => {
        await mock.storage.local.set({ session_id: 'abgelaufen' });
        callAPI.mockImplementation(async (data: { cmd: string }) => {
            if (data.cmd === 'login') { return { session_id: 'frisch-aber-abgelehnt' }; }
            throw rejectedWith(2);
        });
        await importBackground();
        expect(cmds()).toEqual(['read_dea', 'login', 'read_dea']);
        expect(logins()).toBe(1);
    });

    for (const code of [2, 61]) {
        it(`M7: Ablehnungscode ${code} führt zu genau einer Neuanmeldung`, async () => {
            await mock.storage.local.set({ session_id: 'abgelaufen' });
            callAPI.mockImplementation(async (data: { cmd: string; session_id?: string }) => {
                if (data.cmd === 'login') { return { session_id: 'neu' }; }
                if (data.session_id === 'abgelaufen') { throw rejectedWith(code); }
                return [];
            });
            await importBackground();
            expect(cmds()).toEqual(['read_dea', 'login', 'read_dea']);
        });
    }

    for (const code of [3, 25, 429]) {
        it(`M7: Code ${code} beim read_dea ist KEINE Sitzungsablehnung → keine Anmeldung`, async () => {
            await mock.storage.local.set({ session_id: 'gespeichert' });
            callAPI.mockImplementation(async (data: { cmd: string }) => {
                if (data.cmd === 'login') { return { session_id: 'darf-nicht-entstehen' }; }
                throw rejectedWith(code);
            });
            await importBackground();
            expect(cmds()).toEqual(['read_dea']);
        });
    }

    it('Sperre: fehlgeschlagene Anmeldung (Code 3) → keine weitere Anmeldung über mehrere Aufwachen hinweg', async () => {
        callAPI.mockImplementation(async (data: { cmd: string }) => {
            if (data.cmd === 'login') { throw Object.assign(new Error('falsches Passwort'), { errorCode: 3 }); }
            return [];
        });
        const vorher = Date.now();
        await importBackground();
        await wakeAgain();
        await wakeAgain();
        expect(logins()).toBe(1);
        const sperre = mock.storage.local.data.get(SPERRE) as { until: number; error_code?: number };
        expect(sperre.error_code).toBe(3);
        expect(sperre.until).toBeGreaterThanOrEqual(vorher + SECHS_STUNDEN);
    });

    it('Sperre: 2FA-Pflicht beim Hintergrund-Login sperrt ebenfalls', async () => {
        callAPI.mockImplementation(async (data: { cmd: string }) => {
            if (data.cmd === 'login') { throw Object.assign(new Error('2FA'), { requires_2fa: true }); }
            return [];
        });
        await importBackground();
        await wakeAgain();
        expect(logins()).toBe(1);
    });

    it('Sperre: geänderte Zugangsdaten heben sie auf, das nächste Aufwachen meldet sich wieder an', async () => {
        let richtig = false;
        callAPI.mockImplementation(async (data: { cmd: string }) => {
            if (data.cmd === 'login') {
                if (!richtig) { throw Object.assign(new Error('falsches Passwort'), { errorCode: 3 }); }
                return { session_id: 'neu' };
            }
            return [];
        });
        await importBackground();
        expect(mock.storage.local.data.has(SPERRE)).toBe(true);

        richtig = true;
        await mock.storage.sync.set({ password: 'neues-passwort' });   // Optionen speichern neue Zugangsdaten
        await flush();
        expect(mock.storage.local.data.has(SPERRE)).toBe(false);

        await wakeAgain();
        expect(logins()).toBe(2);
        expect(mock.storage.local.data.get('session_id')).toBe('neu');
    });

    it('Sperre: abgelaufene Sperre erlaubt wieder eine Anmeldung und wird nach Erfolg entfernt', async () => {
        await mock.storage.local.set({ [SPERRE]: { until: Date.now() - 1000, error_code: 3 } });
        callAPI.mockImplementation(async (data: { cmd: string }) => (data.cmd === 'login' ? { session_id: 'neu' } : []));
        await importBackground();
        expect(logins()).toBe(1);
        expect(mock.storage.local.data.has(SPERRE)).toBe(false);
    });

    it('Sperre: 429 mit langer Wartezeit sperrt mindestens so lange wie der Server verlangt', async () => {
        callAPI.mockImplementation(async (data: { cmd: string }) => {
            if (data.cmd === 'login') {
                throw Object.assign(new Error('zu viele Versuche'), { errorCode: 7, httpStatus: 429, remainingSeconds: 86400 });
            }
            return [];
        });
        const vorher = Date.now();
        await importBackground();
        await wakeAgain();
        expect(logins()).toBe(1);
        const sperre = mock.storage.local.data.get(SPERRE) as { until: number; http_status?: number };
        expect(sperre.http_status).toBe(429);
        expect(sperre.until).toBeGreaterThanOrEqual(vorher + 86400 * 1000);
    });

    it('Sperre: eine gültige gespeicherte Sitzung wird trotz Sperre weiter benutzt (die Sperre gilt nur der Anmeldung)', async () => {
        await mock.storage.local.set({ session_id: 'gueltig', [SPERRE]: { until: Date.now() + SECHS_STUNDEN } });
        callAPI.mockResolvedValue([]);
        await importBackground();
        expect(cmds()).toEqual(['read_dea']);
    });
});

describe('runtime message: get_guardian_status', () => {
    it('reports guardian state and the active tab', async () => {
        mock.tabs.list.push({ id: 42, url: 'https://protected.test/page', windowId: 1, active: true });
        setGuardianGlobals({
            guardianEnabled: true,
            guardianInitialized: true,
            publicKeys: new Map([['k1', {}], ['k2', {}]]),
            tabSecurityStatus: new Map([[42, { status: 'secure', verified: 1, unsigned: 0, failed: [] }]]),
            isProtectedHost: (hostname: string) => hostname === 'protected.test',
            ed25519Supported: true,
        });
        await importBackground();

        const response = await mock.runtime.sendMessage({ action: 'get_guardian_status' }) as Record<string, unknown>;
        expect(response['enabled']).toBe(true);
        expect(response['initialized']).toBe(true);
        expect(response['keysLoaded']).toBe(2);
        expect(response['isProtected']).toBe(true);
        expect(response['tabId']).toBe(42);
        expect(response['hostname']).toBe('protected.test');
        expect((response['status'] as { status: string }).status).toBe('secure');
    });

    it('reports safe defaults with an active tab when guardian.js has not loaded its globals', async () => {
        mock.tabs.list.push({ id: 8, url: 'https://plain.test/', windowId: 1, active: true });
        // No guardian globals set at all (cleared in beforeEach).
        await importBackground();
        const response = await mock.runtime.sendMessage({ action: 'get_guardian_status' }) as Record<string, unknown>;
        expect(response['enabled']).toBe(false);
        expect(response['initialized']).toBe(false);
        expect(response['keysLoaded']).toBe(0);
        expect(response['isProtected']).toBe(false);
        expect(response['status']).toBeNull();
        expect(response['tabId']).toBe(8);
        expect(response['hostname']).toBe('plain.test');
    });

    it('flags Firefox limited mode via webRequest.getSecurityInfo', async () => {
        mock.tabs.list.push({ id: 8, url: 'https://plain.test/', windowId: 1, active: true });
        mock.webRequest.getSecurityInfo = vi.fn(async () => ({}));
        await importBackground();
        const response = await mock.runtime.sendMessage({ action: 'get_guardian_status' }) as Record<string, unknown>;
        expect(response['isFirefox']).toBe(true);
        expect(response['limitedMode']).toBe(false);
    });

    it('returns a no-tab fallback object when no active tab exists', async () => {
        setGuardianGlobals({ guardianEnabled: false, guardianInitialized: true, publicKeys: new Map() });
        await importBackground();
        const response = await mock.runtime.sendMessage({ action: 'get_guardian_status' }) as Record<string, unknown>;
        expect(response['enabled']).toBe(false);
        expect(response['initialized']).toBe(true);
        expect(response['isProtected']).toBe(false);
        expect(response['status']).toBeNull();
    });
});

describe('runtime message: update_menu', () => {
    it('updates the menu for an explicit tabId and returns success', async () => {
        mock.tabs.list.push({ id: 11, url: 'https://explicit.test/', windowId: 1, active: false });
        await importBackground();
        const response = await mock.runtime.sendMessage({ action: 'update_menu', tabId: 11 });
        expect(response).toEqual({ status: 'success' });
    });

    it('updates the menu for the active tab when no tabId is given', async () => {
        mock.tabs.list.push({ id: 12, url: 'https://active.test/', windowId: 1, active: true });
        await importBackground();
        const response = await mock.runtime.sendMessage({ action: 'update_menu' });
        expect(response).toEqual({ status: 'success' });
    });

    it('returns an error when there is no active tab', async () => {
        await importBackground();
        const response = await mock.runtime.sendMessage({ action: 'update_menu' });
        expect(response).toEqual({ status: 'error', message: 'No active tab available.' });
    });

    it('ignores unknown message actions (listener returns false)', async () => {
        await importBackground();
        const response = await mock.runtime.sendMessage({ action: 'totally_unknown' });
        expect(response).toBeUndefined();
    });
});

/**
 * #26f94a61: Safari auf iOS/iPadOS hat kein `contextMenus`. Vorher warf der
 * blanke Zugriff `browser.contextMenus.onClicked.addListener` beim Laden, das
 * Hintergrundskript brach ab, und der Nachrichtenkanal fuer Popup und
 * Formular entstand nie.
 */
describe('ohne contextMenus (Safari auf iOS)', () => {
    it('WAECHTER: laedt trotzdem und beantwortet Nachrichten', async () => {
        delete (mock as unknown as Record<string, unknown>)['contextMenus'];
        mock.tabs.list.push({ id: 7, url: 'https://shop.test/', windowId: 1, active: true });
        await importBackground();

        const status = await mock.runtime.sendMessage({ action: 'get_guardian_status' }) as Record<string, unknown>;
        expect(status['tabId']).toBe(7);
        const menu = await mock.runtime.sendMessage({ action: 'update_menu', tabId: 7 }) as Record<string, unknown>;
        expect(menu['status']).toBe('success');
    });

    it('legt bei einem Tab-Wechsel keine Menues an und wirft nicht', async () => {
        delete (mock as unknown as Record<string, unknown>)['contextMenus'];
        mock.tabs.list.push({ id: 8, url: 'https://shop.test/', windowId: 1, active: true });
        await importBackground();
        mock.tabs.onActivated.trigger({ tabId: 8, windowId: 1 } as never);
        await flush();
        const status = await mock.runtime.sendMessage({ action: 'get_guardian_status' }) as Record<string, unknown>;
        expect(status['tabId']).toBe(8);
    });
});
