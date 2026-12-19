import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectedAccount, connectedRequest, disconnectConnectedAccount, saveConnectedAccount } from '../../ts/connected-account';
import { EClient } from '../../ts/e-client';
import { refreshRealEmails } from '../../ts/real-emails';
import { installBrowserMock, type BrowserMock } from '../helpers/browser-mock';

const baseUrl = 'https://dev.mail.aionda.com';
const account = { username: 'test', token: 'addon_' + 't'.repeat(43), baseUrl };
const defaults = { domains: ['test.invalid'], real_emails: ['old@test.invalid'] };
let mock: BrowserMock;
beforeEach(async () => {
    mock = installBrowserMock();
    await mock.storage.local.set({ session_id: 'old', previous_addresses: { old: [] } });
    await mock.storage.sync.set({ username: 'old', password: 'tmpat_old' });
    await saveConnectedAccount(account.username, account.token, defaults, baseUrl);
});
afterEach(() => { vi.restoreAllMocks(); });

describe('Zugang der Erweiterung', () => {
    it('hält den Zugang lokal und trennt alte Sitzungen und Adressen', async () => {
        expect(await connectedAccount()).toEqual(account);
        expect(await mock.storage.sync.get()).toEqual({});
        expect(await mock.storage.local.get()).toEqual({ connectedAccount: account, ...defaults, previous_addresses: {} });
    });
    it('verwirft fremde Server und Vollzugänge ohne die Verbindung zu ersetzen', async () => {
        await expect(saveConnectedAccount('new', account.token, defaults, 'https://invalid.test')).rejects.toThrow();
        await expect(saveConnectedAccount('new', 'tmpat_test', defaults, baseUrl)).rejects.toThrow();
        expect(await connectedAccount()).toEqual(account);
    });
    it('aktualisiert Zieladressen über die Freigabe und legt keine Sitzung an', async () => {
        const send = vi.spyOn(EClient.prototype, 'senden').mockResolvedValue({
            success: true, data: { real_email_list: ['new@test.invalid'] },
        });
        expect((await refreshRealEmails(undefined, account))?.emails).toEqual(['new@test.invalid']);
        expect(send).toHaveBeenCalledExactlyOnceWith('addon_connect', {
            action: 'request', command: 'list_real_emails', params: {}, token: account.token,
        });
        expect(mock.storage.local.data.has('session_id')).toBe(false);
    });
    it('trennt eine widerrufene Verbindung, behält sie aber bei Netzfehlern', async () => {
        vi.spyOn(EClient.prototype, 'senden').mockRejectedValueOnce(new Error('offline'))
            .mockResolvedValueOnce({ success: false, error_code: 10 });
        await expect(connectedRequest(account, 'read_dea')).rejects.toThrow('offline');
        expect(await connectedAccount()).toEqual(account);
        await expect(connectedRequest(account, 'read_dea')).rejects.toThrow('errorSessionExpired');
        expect(await mock.storage.local.get()).toEqual({});
    });
    it('sendet nach Kontowechsel keine alte Anlage und verwirft veraltete Antworten', async () => {
        const next = { ...account, token: 'addon_' + 'n'.repeat(43) };
        const send = vi.spyOn(EClient.prototype, 'senden').mockImplementation(async () => {
            await mock.storage.local.set({ connectedAccount: next });
            return { success: false, error_code: 10 };
        });
        await expect(connectedRequest(account, 'read_dea')).rejects.toThrow();
        await expect(connectedRequest(account, 'create_dea')).rejects.toThrow();
        expect(send).toHaveBeenCalledTimes(1);
        expect(await connectedAccount()).toEqual(next);
    });
    it('widerruft genau die lokale Verbindung beim Abmelden', async () => {
        const send = vi.spyOn(EClient.prototype, 'senden').mockResolvedValue({ success: true });
        await disconnectConnectedAccount();
        expect(send).toHaveBeenCalledExactlyOnceWith('addon_connect', { action: 'revoke', token: account.token });
        expect(await mock.storage.local.get()).toEqual({});
    });
});
