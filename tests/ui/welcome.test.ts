import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { installBrowserMock, type BrowserMock } from '../helpers/browser-mock';
import { loadHtmlBody, stubCommonGlobals, fireDomReady, tick, resetDocumentListeners, clearAuthClients, type CommonGlobals } from './_helpers';

let mock: BrowserMock;
let globals: CommonGlobals;

async function importWelcome(): Promise<void> {
    await import('../../ts/options/welcome');
}

function $(id: string): HTMLElement {
    return document.getElementById(id)!;
}
function input(id: string): HTMLInputElement {
    return document.getElementById(id) as HTMLInputElement;
}

/** Standard-callAPI-Router für die Login-/Register-Flows. */
function routeCallApi(loginResult: Record<string, unknown>): void {
    globals.callAPI.mockImplementation(async (data: { cmd: string }) => {
        if (data.cmd === 'login') return loginResult;
        if (data.cmd === 'read_dea') return [];
        return {};
    });
}

function setOpaqueClient(client: unknown): void {
    (globalThis as Record<string, unknown>)['addonOpaqueClient'] = client;
}

describe('welcome.ts', () => {
    beforeEach(() => {
        vi.resetModules();
        resetDocumentListeners();
        mock = installBrowserMock();
        loadHtmlBody('options/welcome.html');
        globals = stubCommonGlobals();
        clearAuthClients();
        // loadDEAAndClose lädt public_suffix.json.
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => [{}, {}] })));
    });
    afterEach(() => {
        // Fake-Timer aufraeumen, falls ein Test sie (auch bei Assertion-Fehler)
        // liegen liess - sonst timeouten alle folgenden Tests mit await tick().
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    describe('connect Aionda Mail', () => {
        it('offers the manual flow when identity is unavailable', async () => {
            await importWelcome();
            expect($('btn-connect').hidden).toBe(true);
            $('btn-show-login').click();
            expect($('login-panel').style.display).toBe('block');
        });

        it('retains the current account and offers retry after denial or failure', async () => {
            Object.assign(mock, { identity: { launchWebAuthFlow: vi.fn() } });
            await mock.storage.sync.set({ username: 'previous' });
            const connect = vi.spyOn(await import('../../ts/options/connect'), 'connectAccount')
                .mockResolvedValueOnce({ status: 'cancelled' })
                .mockRejectedValueOnce(new Error('private diagnostic'));
            await importWelcome();
            expect($('btn-connect').hidden).toBe(false);
            $('btn-connect').click();
            $('btn-connect').click();
            expect($('connect-status').textContent).toBe('connectWaiting');
            expect(input('btn-show-login').disabled).toBe(true);
            await tick(3);
            expect(connect).toHaveBeenCalledTimes(1);
            expect($('connect-status').textContent).toBe('connectCancelled');
            $('btn-connect').click();
            await tick(3);
            expect($('connect-status').textContent).toBe('connectFailed');
            expect(input('btn-show-login').disabled).toBe(false);
            expect(mock.storage.sync.data.get('username')).toBe('previous');
        });

        it('stores the restricted access locally and resumes the pending address action', async () => {
            Object.assign(mock, { identity: { launchWebAuthFlow: vi.fn() } });
            const token = 'addon_' + 't'.repeat(43);
            const sent = vi.spyOn(mock.runtime, 'sendMessage');
            vi.spyOn(await import('../../ts/options/connect'), 'connectAccount').mockResolvedValue({
                status: 'connected', username: 'test', token, data: { domains: ['example.org'], real_emails: [] },
            });
            await importWelcome();
            $('btn-connect').click();
            await tick(8);
            expect(mock.storage.local.data.get('connectedAccount')).toMatchObject({ username: 'test', token });
            expect(mock.storage.sync.data.has('password')).toBe(false);
            expect(sent).toHaveBeenCalledWith({ action: 'auth_completed' });
            expect($('connect-status').textContent).toBe('connectSuccess');
        });
    });

    describe('panel switching', () => {
        it('shows the login / lost-password panels on demand', async () => {
            await importWelcome();
            $('btn-show-login').dispatchEvent(new MouseEvent('click'));
            expect($('login-panel').style.display).toBe('block');
            expect($('welcome-panel').style.display).toBe('none');

            $('lost-password').dispatchEvent(new MouseEvent('click'));
            expect($('lost-password-panel').style.display).toBe('block');

            $('btn-lost-cancel').dispatchEvent(new MouseEvent('click'));
            expect($('login-panel').style.display).toBe('block');
        });
    });

    describe('register (register_account_v2, unsichtbarer Bot-Check)', () => {
        /** Routet fetch: unsichtbare Captcha-Validierung + public_suffix.json. */
        function routeFetch(captchaResponse: Record<string, unknown>): ReturnType<typeof vi.fn> {
            const fetchMock = vi.fn(async (url: string) => {
                if (String(url).includes('game_captcha_validate')) {
                    return { ok: true, json: async () => captchaResponse };
                }
                return { ok: true, json: async () => [{}, {}] };
            });
            vi.stubGlobal('fetch', fetchMock);
            return fetchMock;
        }

        function fillForm(username = 'newuser', password = 'secret123', email = 'real@example.com'): void {
            input('register-username').value = username;
            input('register-password').value = password;
            input('register-email').value = email;
        }

        it('toggles password visibility with the eye button (replaces the confirm field)', async () => {
            await importWelcome();
            $('btn-show-register').dispatchEvent(new MouseEvent('click'));

            expect(document.getElementById('register-confirm')).toBeNull();
            const pw = input('register-password');
            expect(pw.type).toBe('password');

            $('register-toggle-pw').dispatchEvent(new MouseEvent('click'));
            expect(pw.type).toBe('text');
            expect($('register-toggle-pw').getAttribute('aria-pressed')).toBe('true');

            $('register-toggle-pw').dispatchEvent(new MouseEvent('click'));
            expect(pw.type).toBe('password');
        });

        it('ticks off the password policy checklist interactively', async () => {
            await importWelcome();
            $('btn-show-register').dispatchEvent(new MouseEvent('click'));
            const pw = input('register-password');
            const met = () => Array.from(document.querySelectorAll('#register-pw-checklist li.met'))
                .map((li) => (li as HTMLElement).dataset['crit']);

            pw.value = 'abc';
            pw.dispatchEvent(new Event('input', { bubbles: true }));
            expect(met()).toEqual([]);

            pw.value = 'abcdefg1';
            pw.dispatchEvent(new Event('input', { bubbles: true }));
            expect(met()).toEqual(['len8', 'digit']);

            pw.value = 'Abcdefgh123!x';
            pw.dispatchEvent(new Event('input', { bubbles: true }));
            expect(met()).toEqual(['len8', 'len12', 'case', 'digit', 'special']);
        });

        it('offers clickable username ideas when the field is empty (conversion booster)', async () => {
            mock.i18n.messages.set('registerUsernameIdeas', 'Vorschlaege:');
            const fetchMock = vi.fn(async (url: string) => {
                if (String(url).includes('check_username_available')) {
                    return { ok: true, json: async () => ({ available: true, error: null, suggestions: [] }) };
                }
                return { ok: true, json: async () => [{}, {}] };
            });
            vi.stubGlobal('fetch', fetchMock);
            await importWelcome();
            $('btn-show-register').dispatchEvent(new MouseEvent('click'));

            const ideas = $('register-username-ideas');
            expect(ideas.style.display).toBe('block');
            const pills = ideas.querySelectorAll('button.suggestion-btn');
            // 3 Vorschlaege + Neu-Wuerfeln-Button
            expect(pills.length).toBe(4);
            const firstIdea = pills[0]!.textContent!;
            // Vorschlaege sind immer regelkonform (adjektiv-tier + Zahl)
            expect(firstIdea).toMatch(/^[a-z]+-[a-z]+\d{2}$/);

            // Klick uebernimmt den Vorschlag und blendet die Ideen aus
            (pills[0] as HTMLButtonElement).dispatchEvent(new MouseEvent('click'));
            expect(input('register-username').value).toBe(firstIdea);
            expect(ideas.style.display).toBe('none');
        });

        it('checks username availability live and applies clickable suggestions', async () => {
            mock.i18n.messages.set('registerUsernameSuggestion', 'Wie waere es mit:');
            mock.i18n.messages.set('registerUsernameAvailable', 'Verfuegbar');
            const fetchMock = vi.fn(async (url: string, options?: { body?: string }) => {
                if (String(url).includes('check_username_available')) {
                    const requested = JSON.parse(options?.body ?? '{}').username as string;
                    if (requested === 'vergeben') {
                        return { ok: true, json: async () => ({ available: false, error: 'Schon weg.', suggestions: ['vergeben1', 'vergeben2'] }) };
                    }
                    return { ok: true, json: async () => ({ available: true, error: null, suggestions: [] }) };
                }
                return { ok: true, json: async () => [{}, {}] };
            });
            vi.stubGlobal('fetch', fetchMock);
            vi.useFakeTimers();
            await importWelcome();
            $('btn-show-register').dispatchEvent(new MouseEvent('click'));
            const usernameInput = input('register-username');
            const availability = $('register-username-availability');

            usernameInput.value = 'vergeben';
            usernameInput.dispatchEvent(new Event('input', { bubbles: true }));
            await vi.advanceTimersByTimeAsync(400);
            vi.useRealTimers();
            await tick();

            // Vergeben: roter Hinweis + Server-Fehlertext + Vorschlags-Buttons, Submit blockiert
            expect(availability.style.display).toBe('block');
            expect(availability.classList.contains('invalid')).toBe(true);
            expect(availability.textContent).toContain('Schon weg.');
            expect(usernameInput.validationMessage).toBe('Schon weg.');
            const suggestionButtons = availability.querySelectorAll('button.suggestion-btn');
            expect(suggestionButtons.length).toBe(2);
            expect(suggestionButtons[0]!.textContent).toBe('vergeben1');

            // Klick auf Vorschlag uebernimmt den Namen und prueft erneut
            vi.useFakeTimers();
            (suggestionButtons[0] as HTMLButtonElement).dispatchEvent(new MouseEvent('click'));
            expect(usernameInput.value).toBe('vergeben1');
            await vi.advanceTimersByTimeAsync(400);
            vi.useRealTimers();
            await tick();

            expect(availability.classList.contains('ok')).toBe(true);
            expect(availability.textContent).toBe('Verfuegbar');
            expect(usernameInput.validationMessage).toBe('');
        });

        it('blocks passwords below "Ok" (score < 2) like the website does', async () => {
            mock.i18n.messages.set('registerPasswordTooWeak', 'ZU SCHWACH');
            routeFetch({ success: true, game_session_id: 'gs1' });
            const registerAccountV2 = vi.fn();
            setOpaqueClient({ registerAccountV2 });
            await importWelcome();
            $('btn-show-register').dispatchEvent(new MouseEvent('click'));

            fillForm('newuser', 'abcdefgh');  // nur Laenge >= 8 -> Score 1 = Schwach
            $('form-register').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            await tick();

            expect(input('register-password').validationMessage).toBe('ZU SCHWACH');
            expect(registerAccountV2).not.toHaveBeenCalled();
        });

        it('shows the password strength interactively while typing (website policy)', async () => {
            mock.i18n.messages.set('registerPwWeak', 'Schwach');
            mock.i18n.messages.set('registerPwOk', 'Ok');
            mock.i18n.messages.set('registerPwStrong', 'Stark');
            mock.i18n.messages.set('registerPasswordTooWeak', 'ZU SCHWACH');
            await importWelcome();
            $('btn-show-register').dispatchEvent(new MouseEvent('click'));
            const pw = input('register-password');
            const bar = $('register-pw-strength-bar');
            const label = $('register-pw-strength-label');

            pw.value = 'abcdefgh';  // Score 1 = Schwach
            pw.dispatchEvent(new Event('input', { bubbles: true }));
            expect(bar.style.width).toBe('25%');
            expect(label.textContent).toBe('Schwach');
            expect(pw.validationMessage).toBe('ZU SCHWACH');

            pw.value = 'secret123';  // Score 2 = Ok -> gueltig
            pw.dispatchEvent(new Event('input', { bubbles: true }));
            expect(bar.style.width).toBe('50%');
            expect(label.textContent).toBe('Ok');
            expect(pw.validationMessage).toBe('');

            pw.value = 'Abcdefgh123!x';  // alle Kriterien -> Score 4 = Stark
            pw.dispatchEvent(new Event('input', { bubbles: true }));
            expect(bar.style.width).toBe('100%');
            expect(label.textContent).toBe('Stark');

            pw.value = '';
            pw.dispatchEvent(new Event('input', { bubbles: true }));
            expect(bar.style.width).toBe('0%');
            expect(label.textContent).toBe('');
        });

        it('registers via OPAQUE with an invisible captcha, auto-creates a PAT, stores the real email and closes the window', async () => {
            mock.i18n.messages.set('confirmSentTo', 'Mail an $1 geschickt.');
            const fetchMock = routeFetch({ success: true, game_session_id: 'gs1' });
            const registerAccountV2 = vi.fn().mockResolvedValue({ success: true, account_id: 42, username: 'newuser' });
            const passwordOpaqueLogin = vi.fn().mockResolvedValue({
                success: true, session_id: 's9', domain_name_list: ['a.com'], real_email_list: {},
            });
            const createAccessTokenOpaque = vi.fn().mockResolvedValue('tmpat_fresh');
            setOpaqueClient({ registerAccountV2, passwordOpaqueLogin, createAccessTokenOpaque });
            globals.callAPI.mockImplementation(async (data: { cmd: string }) => (data.cmd === 'read_dea' ? [] : { success: true }));
            const windowsRemove = vi.spyOn(mock.windows, 'remove');
            await importWelcome();

            $('btn-show-register').dispatchEvent(new MouseEvent('click'));
            fillForm('NewUser');  // wird lowercased
            $('form-register').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            await tick();
            await tick();
            await tick();
            await tick();

            // Unsichtbarer Bot-Check beim Absenden: Metriken innerhalb der
            // Server-Plausibilitaetsfenster (>=3.2s, >=12 Interaktionen)
            const captchaCall = fetchMock.mock.calls.find((c) => String(c[0]).includes('game_captcha_validate'))!;
            const body = JSON.parse((captchaCall[1] as { body: string }).body);
            expect(body.score).toBe(5);
            expect(body.duration).toBeGreaterThanOrEqual(3200);
            expect(body.movements).toBeGreaterThanOrEqual(12);
            expect(body.spam_caught).toBe(0);

            expect(registerAccountV2).toHaveBeenCalledWith('newuser', 'secret123', 'gs1');
            // v2-Konten sind OPAQUE-only -> Login via OPAQUE, nicht classic
            // #48779b5c WAECHTER: ohne Optionen = ohne Cookie (mit Cookie scheitert Firefox ohne Host-Berechtigung an der CORS-Vorabanfrage)
            expect(passwordOpaqueLogin).toHaveBeenCalledWith('newuser', 'secret123');
            // OPAQUE-PAT automatisch angelegt (pat_opaque_create_*, NICHT
            // create_access_token - Classic-Tokens kann patOpaqueLogin nicht
            // verifizieren) und statt des Passworts hinterlegt
            expect(createAccessTokenOpaque).toHaveBeenCalledWith('s9', expect.any(String));
            expect(globals.createAccessToken).not.toHaveBeenCalled();
            expect(mock.storage.sync.data.get('username')).toBe('newuser');
            expect(mock.storage.sync.data.get('password')).toBe('tmpat_fresh');
            expect(mock.storage.local.data.get('session_id')).toBe('s9');
            expect(mock.storage.local.data.get('is_opaque_account')).toBe(true);
            // Echte E-Mail-Adresse wird serverseitig hinterlegt (Bestaetigungs-Mail)
            expect(globals.callAPI).toHaveBeenCalledWith(expect.objectContaining({
                cmd: 'add_real_email', session_id: 's9', email: 'real@example.com',
            }));
            expect(mock.storage.local.data.get('real_emails')).toEqual(['real@example.com']);
            expect(mock.storage.sync.data.get('default_email')).toBe('real@example.com');
            // Fenster schliesst NICHT sofort - erst der Bestaetigungs-Schritt
            expect(windowsRemove).not.toHaveBeenCalled();
            expect($('confirm-panel').style.display).toBe('block');
            expect($('confirm-sent-to').textContent).toContain('real@example.com');
        });

        it('waits live for the email confirmation, then stores confirmed list and closes', async () => {
            vi.useFakeTimers();
            routeFetch({ success: true, game_session_id: 'gs1' });
            setOpaqueClient({
                registerAccountV2: vi.fn().mockResolvedValue({ success: true }),
                passwordOpaqueLogin: vi.fn().mockResolvedValue({ success: true, session_id: 's9', domain_name_list: [], real_email_list: {} }),
                createAccessTokenOpaque: vi.fn().mockResolvedValue('tmpat_fresh'),
            });
            let confirmed = false;
            globals.callAPI.mockImplementation(async (data: { cmd: string }) => {
                if (data.cmd === 'list_real_emails') {
                    return {
                        success: true,
                        data: {
                            real_emails_detailed: [{ email: 'real@example.com', confirmed }],
                            real_email_list: confirmed ? ['real@example.com'] : [],
                        },
                    };
                }
                return data.cmd === 'read_dea' ? [] : { success: true };
            });
            const windowsRemove = vi.spyOn(mock.windows, 'remove');
            await importWelcome();

            $('btn-show-register').dispatchEvent(new MouseEvent('click'));
            fillForm();
            $('form-register').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            for (let flush = 0; flush < 8; flush++) { await vi.advanceTimersByTimeAsync(1); }

            // Panel wartet (erster Poll: unbestaetigt)
            expect($('confirm-panel').style.display).toBe('block');
            expect($('confirm-status').classList.contains('done')).toBe(false);
            expect(windowsRemove).not.toHaveBeenCalled();

            // User klickt den Link -> naechster Poll (3s) erkennt die Bestaetigung
            confirmed = true;
            await vi.advanceTimersByTimeAsync(3100);
            expect($('confirm-status').classList.contains('done')).toBe(true);
            // Nur die bestaetigte Liste landet im Storage
            expect(mock.storage.local.data.get('real_emails')).toEqual(['real@example.com']);

            // Nach kurzem Erfolgsmoment schliesst das Fenster
            await vi.advanceTimersByTimeAsync(1600);
            expect(windowsRemove).toHaveBeenCalled();
            vi.useRealTimers();
        });

        it('Befund 4: lehnt der Server auch die frische Sitzung ab, meldet sich das 3-s-Polling höchstens EINMAL neu an', async () => {
            vi.useFakeTimers();
            routeFetch({ success: true, game_session_id: 'gs1' });
            setOpaqueClient({
                registerAccountV2: vi.fn().mockResolvedValue({ success: true }),
                passwordOpaqueLogin: vi.fn().mockResolvedValue({ success: true, session_id: 's9', domain_name_list: [], real_email_list: {} }),
                createAccessTokenOpaque: vi.fn().mockResolvedValue('tmpat_fresh'),
            });
            globals.loginWithStoredPat.mockResolvedValue({ session_id: 'frisch-aber-abgelehnt' });
            globals.callAPI.mockImplementation(async (data: { cmd: string }) => {
                if (data.cmd === 'list_real_emails') {
                    throw Object.assign(new Error('Nicht eingeloggt'), { errorCode: 2 });
                }
                return data.cmd === 'read_dea' ? [] : { success: true };
            });
            vi.spyOn(console, 'warn').mockImplementation(() => undefined);
            await importWelcome();

            $('btn-show-register').dispatchEvent(new MouseEvent('click'));
            fillForm();
            $('form-register').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            for (let flush = 0; flush < 8; flush++) { await vi.advanceTimersByTimeAsync(1); }
            // fünf weitere Polling-Runden à 3 s
            await vi.advanceTimersByTimeAsync(5 * 3000 + 100);

            const polls = globals.callAPI.mock.calls.filter((c) => (c[0] as { cmd: string }).cmd === 'list_real_emails').length;
            expect(polls).toBeGreaterThanOrEqual(6);
            expect(globals.loginWithStoredPat).toHaveBeenCalledTimes(1);
            vi.useRealTimers();
        });

        it('gates resend behind a live countdown, then allows resending or skipping', async () => {
            vi.useFakeTimers();
            mock.i18n.messages.set('confirmResendInMinutes', 'Erneut senden in $1 Min.');
            mock.i18n.messages.set('confirmResend', 'E-Mail erneut senden');
            routeFetch({ success: true, game_session_id: 'gs1' });
            setOpaqueClient({
                registerAccountV2: vi.fn().mockResolvedValue({ success: true }),
                passwordOpaqueLogin: vi.fn().mockResolvedValue({ success: true, session_id: 's9', domain_name_list: [], real_email_list: {} }),
                createAccessTokenOpaque: vi.fn().mockResolvedValue('tmpat_fresh'),
            });
            globals.callAPI.mockImplementation(async (data: { cmd: string }) => (data.cmd === 'read_dea' ? [] : { success: true }));
            const windowsRemove = vi.spyOn(mock.windows, 'remove');
            await importWelcome();

            $('btn-show-register').dispatchEvent(new MouseEvent('click'));
            fillForm();
            $('form-register').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            await vi.advanceTimersByTimeAsync(5);
            expect($('confirm-panel').style.display).toBe('block');

            // Direkt nach der Registrierung: Resend gesperrt mit Countdown-Label
            const resendBtn = document.getElementById('btn-confirm-resend') as HTMLButtonElement;
            expect(resendBtn.disabled).toBe(true);
            expect(resendBtn.textContent).toBe('Erneut senden in 5:00 Min.');  // $1-Substitution

            // Klick waehrend Cooldown -> kein API-Call
            resendBtn.dispatchEvent(new MouseEvent('click'));
            await vi.advanceTimersByTimeAsync(1);
            expect(globals.callAPI).not.toHaveBeenCalledWith(expect.objectContaining({ cmd: 'resend_confirmation_email' }));

            // Cooldown ablaufen lassen -> Button frei
            await vi.advanceTimersByTimeAsync(300_000);
            expect(resendBtn.disabled).toBe(false);
            expect(resendBtn.textContent).toBe('E-Mail erneut senden');

            // Jetzt erneut senden -> API-Call
            resendBtn.dispatchEvent(new MouseEvent('click'));
            await vi.advanceTimersByTimeAsync(1);
            expect(globals.callAPI).toHaveBeenCalledWith(expect.objectContaining({
                cmd: 'resend_confirmation_email', session_id: 's9', email: 'real@example.com',
            }));

            // Spaeter bestaetigen -> Fenster schliesst
            $('btn-confirm-skip').dispatchEvent(new MouseEvent('click'));
            await vi.advanceTimersByTimeAsync(1);
            vi.useRealTimers();
            await tick();
            expect(windowsRemove).toHaveBeenCalled();
        });

        it('validates the username LIVE while typing (server rules, lowercased)', async () => {
            mock.i18n.messages.set('registerUsernameRules', 'REGELN');
            await importWelcome();
            $('btn-show-register').dispatchEvent(new MouseEvent('click'));
            const usernameInput = input('register-username');
            const hint = $('register-username-hint');

            // Grossbuchstaben werden beim Tippen normalisiert
            usernameInput.value = 'MaxMustermann';
            usernameInput.dispatchEvent(new Event('input', { bubbles: true }));
            expect(usernameInput.value).toBe('maxmustermann');
            expect(hint.classList.contains('invalid')).toBe(false);
            expect(usernameInput.validationMessage).toBe('');

            // Ungueltige Zeichen -> Hinweis wird sofort rot, Formular blockiert
            usernameInput.value = 'max mustermann!';
            usernameInput.dispatchEvent(new Event('input', { bubbles: true }));
            expect(hint.classList.contains('invalid')).toBe(true);
            expect(usernameInput.validationMessage).toBe('REGELN');

            // Punkt am Ende -> ungueltig; gueltiger Name -> wieder ok
            usernameInput.value = 'max.mustermann.';
            usernameInput.dispatchEvent(new Event('input', { bubbles: true }));
            expect(hint.classList.contains('invalid')).toBe(true);

            usernameInput.value = 'max.muster-mann';
            usernameInput.dispatchEvent(new Event('input', { bubbles: true }));
            expect(hint.classList.contains('invalid')).toBe(false);
            expect(usernameInput.validationMessage).toBe('');
        });

        it('shows the error when the invisible captcha validation is rejected', async () => {
            routeFetch({ success: false, msg: 'Captcha abgelehnt' });
            const registerAccountV2 = vi.fn();
            setOpaqueClient({ registerAccountV2 });
            await importWelcome();

            $('btn-show-register').dispatchEvent(new MouseEvent('click'));
            fillForm();
            $('form-register').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            await tick();
            await tick();

            expect($('register-error').style.display).toBe('block');
            expect($('register-error').textContent).toContain('Captcha');
            expect(registerAccountV2).not.toHaveBeenCalled();
            // Buttons wieder frei fuer einen neuen Versuch
            expect(input('btn-register').disabled).toBe(false);
        });

        it('shows the server error when the registration itself fails', async () => {
            routeFetch({ success: true, game_session_id: 'gs1' });
            const serverError = Object.assign(new Error('Benutzername bereits vergeben'), { errorCode: 71 });
            setOpaqueClient({ registerAccountV2: vi.fn().mockRejectedValue(serverError) });
            await importWelcome();

            $('btn-show-register').dispatchEvent(new MouseEvent('click'));
            fillForm();
            $('form-register').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            await tick();
            await tick();
            await tick();

            expect($('register-error').style.display).toBe('block');
            expect($('register-error').textContent).toContain('vergeben');
            expect(input('btn-register').disabled).toBe(false);
        });

        it('keeps the window open and shows the error when add_real_email fails', async () => {
            routeFetch({ success: true, game_session_id: 'gs1' });
            setOpaqueClient({
                registerAccountV2: vi.fn().mockResolvedValue({ success: true }),
                passwordOpaqueLogin: vi.fn().mockResolvedValue({ success: true, session_id: 's9', domain_name_list: [], real_email_list: {} }),
                createAccessTokenOpaque: vi.fn().mockResolvedValue('tmpat_fresh'),
            });
            globals.callAPI.mockImplementation(async (data: { cmd: string }) => {
                if (data.cmd === 'add_real_email') { throw new Error('Ungültige E-Mail-Adresse'); }
                return data.cmd === 'read_dea' ? [] : { success: true };
            });
            const windowsRemove = vi.spyOn(mock.windows, 'remove');
            await importWelcome();

            $('btn-show-register').dispatchEvent(new MouseEvent('click'));
            fillForm('newuser', 'secret123', 'kaputt@example.com');
            $('form-register').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            await tick();
            await tick();
            await tick();
            await tick();

            // Konto + PAT existieren, aber der Fehler wird gezeigt, Fenster bleibt offen
            expect(mock.storage.sync.data.get('password')).toBe('tmpat_fresh');
            expect($('register-error').style.display).toBe('block');
            expect($('register-error').textContent).toContain('E-Mail');
            expect(windowsRemove).not.toHaveBeenCalled();
        });
    });

    describe('login – classic password', () => {
        it('logs in, creates a PAT and stores session data', async () => {
            routeCallApi({ session_id: 's1', domain_name_list: ['a.com'], real_email_list: { 'x@y.com': 1 } });
            globals.createAccessToken.mockResolvedValue('tmpat_token');
            await importWelcome();

            input('login-username').value = 'bob';
            input('login-password').value = 'plainpw';
            $('form-login').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            await tick(8);

            expect(globals.callAPI).toHaveBeenCalledWith(expect.objectContaining({ cmd: 'login' }));
            expect(globals.createAccessToken).toHaveBeenCalled();
            expect(mock.storage.sync.data.get('password')).toBe('tmpat_token');
            expect(mock.storage.local.data.get('session_id')).toBe('s1');
            expect(mock.storage.local.data.get('domains')).toEqual(['a.com']);
        });

        it('Sperre: eine erfolgreiche manuelle Anmeldung hebt die Hintergrund-Anmeldesperre auf - auch bei gleichen Zugangsdaten', async () => {
            globals.loginWithStoredPat.mockResolvedValue({ session_id: 's1', domain_name_list: ['a.com'], real_email_list: {} });
            routeCallApi({});
            await mock.storage.sync.set({ username: 'bob', password: 'tmpat_token' });
            await mock.storage.local.set({ background_login_block: { until: Date.now() + 6 * 3600 * 1000, error_code: 3 } });
            await importWelcome();

            input('login-username').value = 'bob';
            input('login-password').value = 'tmpat_token';
            $('form-login').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            await tick(8);

            expect(mock.storage.local.data.get('session_id')).toBe('s1');
            expect(mock.storage.local.data.has('background_login_block')).toBe(false);
        });

        it('keeps credentials and session untouched when token creation fails', async () => {
            routeCallApi({ session_id: 's1', domain_name_list: [], real_email_list: {} });
            globals.createAccessToken.mockRejectedValue(new Error('pat failed'));
            await importWelcome();

            input('login-username').value = 'bob';
            input('login-password').value = 'plainpw';
            $('form-login').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            await tick(8);

            expect(mock.storage.sync.data.has('password')).toBe(false);
            expect(mock.storage.local.data.has('session_id')).toBe(false);
            expect($('login-error').style.display).toBe('block');
        });

        it('REGRESSION: domain_name_list as an OBJECT is normalised via Object.keys', async () => {
            routeCallApi({ session_id: 's1', domain_name_list: { 'a.com': 1, 'b.com': 1 }, real_email_list: {} });
            globals.createAccessToken.mockResolvedValue('tmpat_token');
            await importWelcome();

            input('login-username').value = 'bob';
            input('login-password').value = 'plainpw';
            $('form-login').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            await tick(8);

            expect(mock.storage.local.data.get('domains')).toEqual(['a.com', 'b.com']);
        });

        it('shows the in-addon 2FA panel when the account uses 2FA', async () => {
            // OPAQUE-Client ist in der echten Erweiterung immer geladen (opaque-client.js).
            setOpaqueClient({ checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: false, srp_enabled: false }) });
            // Real callAPI REJECTS with a requires_2fa error (see api.js).
            globals.callAPI.mockImplementation(async (data: { cmd: string }) => {
                if (data.cmd === 'login') {
                    const err = new Error('2fa required') as Error & { requires_2fa?: boolean };
                    err.requires_2fa = true;
                    throw err;
                }
                return {};
            });
            await importWelcome();

            input('login-username').value = 'bob';
            input('login-password').value = 'plainpw';
            $('form-login').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            await tick(6);

            expect(document.getElementById('twofa-panel')).not.toBeNull();
            expect(document.getElementById('twofa-panel')!.style.display).toBe('block');
            // Echtes Eingabefeld statt Webseiten-Anleitung
            expect(document.getElementById('twofa-code')).not.toBeNull();
        });
    });

    describe('login – OPAQUE / PAT', () => {
        it('logs a PAT in via loginWithStoredPat (routing lives in api.ts)', async () => {
            // Das Routing OPAQUE-Handshake vs. cmd=login samt Fallback liegt in
            // loginWithStoredPat (api.ts) und wird dort getestet - welcome.ts
            // reicht das Token nur durch.
            globals.loginWithStoredPat.mockResolvedValue({ session_id: 's-pat', domain_name_list: [], real_email_list: {} });
            routeCallApi({});
            await importWelcome();

            input('login-username').value = 'bob';
            input('login-password').value = 'tmpat_secrettoken';
            $('form-login').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            await tick(8);

            expect(globals.loginWithStoredPat).toHaveBeenCalledWith('bob', 'tmpat_secrettoken');
            expect(mock.storage.local.data.get('session_id')).toBe('s-pat');
        });

        it('never stages the OPAQUE password in storage while requesting the token', async () => {
            const set = vi.spyOn(mock.storage.sync, 'set');
            setOpaqueClient({
                checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: true }),
                passwordOpaqueLogin: vi.fn().mockResolvedValue({ success: true, session_id: 's9' }),
                createAccessTokenOpaque: vi.fn().mockRejectedValue(new Error('failed')),
            });
            await importWelcome();
            await submitLogin('bob', 'plainpassword');
            expect($('login-error').style.display).toBe('block');
            expect(set).not.toHaveBeenCalled();
            expect(mock.storage.local.data.has('session_id')).toBe(false);
        });

        it('logs an OPAQUE account in with its password and auto-creates a PAT (no manual dialog)', async () => {
            const passwordOpaqueLogin = vi.fn().mockResolvedValue({ success: true, session_id: 's9', domain_name_list: [], real_email_list: {} });
            const createAccessTokenOpaque = vi.fn().mockResolvedValue('tmpat_auto');
            setOpaqueClient({
                checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: true, srp_enabled: false }),
                passwordOpaqueLogin,
                createAccessTokenOpaque,
            });
            globals.callAPI.mockImplementation(async (data: { cmd: string }) => (data.cmd === 'read_dea' ? [] : { success: true }));
            const windowsRemove = vi.spyOn(mock.windows, 'remove');
            await importWelcome();

            input('login-username').value = 'bob';
            input('login-password').value = 'plainpassword';
            $('form-login').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            await tick(8);

            // Kein manueller PAT-Dialog mehr
            expect(document.getElementById('opaque-pat-required-panel')).toBeNull();
            // Login via OPAQUE-Passwort OHNE Cookie (#48779b5c), dann PAT automatisch
            expect(passwordOpaqueLogin).toHaveBeenCalledWith('bob', 'plainpassword');
            expect(createAccessTokenOpaque).toHaveBeenCalledWith('s9', expect.any(String));
            expect(mock.storage.sync.data.get('password')).toBe('tmpat_auto');
            expect(windowsRemove).toHaveBeenCalled();
        });

        it('#329f963f: bei einer Fehlermeldung erscheint "KI fragen"; die Meldung geht mit, das Passwort nie', async () => {
            const passwordOpaqueLogin = vi.fn().mockRejectedValue(new TypeError('NetworkError when attempting to fetch resource.'));
            setOpaqueClient({
                checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: true, srp_enabled: false }),
                passwordOpaqueLogin,
                createAccessTokenOpaque: vi.fn(),
            });
            mock.i18n.messages.set('kiAnmeldeFehlerFrage', 'Bei der Anmeldung erscheint: "$1". Was kann ich tun?');
            await importWelcome();
            expect($('login-ki-fragen').style.display).toBe('none');

            await submitLogin('bob', 'GeheimesPasswort-7731');
            expect($('login-ki-fragen').style.display).toBe('inline-block');

            $('login-ki-fragen').dispatchEvent(new Event('click', { bubbles: true }));
            await tick(4);
            const gespeichert = JSON.stringify(Object.fromEntries(mock.storage.local.data));
            expect(mock.storage.local.data.get('ki_letzte_meldung')).toBe('NetworkError when attempting to fetch resource.');
            expect(String(mock.storage.local.data.get('ki_vorgabe_frage'))).toContain('NetworkError');
            expect(gespeichert).not.toContain('GeheimesPasswort-7731');
            expect(mock.windows.created.at(-1)?.url).toContain('help/ki-hilfe.html');

            // Neuer Versuch: Der Knopf zur alten Meldung verschwindet, solange der Versuch läuft.
            passwordOpaqueLogin.mockReturnValue(new Promise(() => undefined));
            await submitLogin('bob', 'GeheimesPasswort-7731');
            expect($('login-error').style.display).toBe('none');
            expect($('login-ki-fragen').style.display).toBe('none');
        });

        it('shows the in-addon TOTP input when the OPAQUE login requires 2FA', async () => {
            setOpaqueClient({
                checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: true, srp_enabled: false }),
                passwordOpaqueLogin: vi.fn().mockRejectedValue(Object.assign(new Error('2FA required'), { requires_2fa: true })),
                createAccessTokenOpaque: vi.fn(),
            });
            await importWelcome();

            input('login-username').value = 'bob';
            input('login-password').value = 'plainpassword';
            $('form-login').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            await tick(8);

            expect(document.getElementById('twofa-panel')!.style.display).toBe('block');
            expect(document.getElementById('twofa-code')).not.toBeNull();
        });

        it('completes 2FA in-addon: verifies TOTP, creates the PAT and logs in', async () => {
            const verifyTotpLogin = vi.fn().mockResolvedValue({ success: true });
            const createAccessTokenOpaque = vi.fn().mockResolvedValue('tmpat_after2fa');
            const patOpaqueLogin = vi.fn().mockResolvedValue({ session_id: 's-2fa', domain_name_list: [], real_email_list: {} });
            setOpaqueClient({
                checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: true, srp_enabled: false }),
                passwordOpaqueLogin: vi.fn().mockRejectedValue(Object.assign(new Error('2FA required'), { requires_2fa: true })),
                createAccessTokenOpaque,
                patOpaqueLogin,
                verifyTotpLogin,
                useRecoveryCode: vi.fn(),
            });
            globals.callAPI.mockImplementation(async (d: { cmd: string }) => (d.cmd === 'read_dea' ? [] : { success: true }));
            const windowsRemove = vi.spyOn(mock.windows, 'remove');
            await importWelcome();

            await submitLogin('bob', 'plainpassword');

            // TOTP-Code eingeben und bestaetigen
            input('twofa-code').value = '123456';
            input('twofa-trust').checked = true;
            $('twofa-submit').dispatchEvent(new Event('click', { bubbles: true }));
            await tick(8);

            // Server ohne Sitzungskennung im 2FA-Fall: leer -> alter Cookie-Weg
            expect(verifyTotpLogin).toHaveBeenCalledWith('123456', true, '');
            expect(createAccessTokenOpaque).toHaveBeenCalledWith('', expect.any(String));
            expect(patOpaqueLogin).toHaveBeenCalledWith('bob', 'tmpat_after2fa');
            expect(mock.storage.sync.data.get('password')).toBe('tmpat_after2fa');
            expect(windowsRemove).toHaveBeenCalled();
        });

        it('#48779b5c: 2FA ohne Cookie - schwebende Sitzung an die Pruefung, neue Kennung an die PAT-Anlage', async () => {
            const verifyTotpLogin = vi.fn().mockResolvedValue({ success: true, session_id: 'sitzung-nach-2fa' });
            const createAccessTokenOpaque = vi.fn().mockResolvedValue('tmpat_after2fa');
            const patOpaqueLogin = vi.fn().mockResolvedValue({ session_id: 's-2fa', domain_name_list: [], real_email_list: {} });
            setOpaqueClient({
                checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: true, srp_enabled: false }),
                passwordOpaqueLogin: vi.fn().mockRejectedValue(Object.assign(new Error('2FA required'), { requires_2fa: true, pendingSessionId: 'sitzung-2fa' })),
                createAccessTokenOpaque,
                patOpaqueLogin,
                verifyTotpLogin,
                useRecoveryCode: vi.fn(),
            });
            globals.callAPI.mockImplementation(async (d: { cmd: string }) => (d.cmd === 'read_dea' ? [] : { success: true }));
            await importWelcome();

            await submitLogin('bob', 'plainpassword');
            input('twofa-code').value = '123456';
            $('twofa-submit').dispatchEvent(new Event('click', { bubbles: true }));
            await tick(8);

            expect(verifyTotpLogin).toHaveBeenCalledWith('123456', false, 'sitzung-2fa');
            // Der Server tauscht die Kennung nach bestandener Pruefung (Session::regenerate).
            expect(createAccessTokenOpaque).toHaveBeenCalledWith('sitzung-nach-2fa', expect.any(String));
            expect(mock.storage.sync.data.get('password')).toBe('tmpat_after2fa');
        });

        it('#48779b5c: Wiederherstellungscode ohne Cookie - schwebende Sitzung an useRecoveryCode, neue Kennung an die PAT-Anlage', async () => {
            const useRecoveryCode = vi.fn().mockResolvedValue({ success: true, session_id: 'sitzung-nach-rec' });
            const createAccessTokenOpaque = vi.fn().mockResolvedValue('tmpat_rec2');
            setOpaqueClient({
                checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: true, srp_enabled: false }),
                passwordOpaqueLogin: vi.fn().mockRejectedValue(Object.assign(new Error('2FA required'), { requires_2fa: true, pendingSessionId: 'sitzung-2fa' })),
                createAccessTokenOpaque,
                patOpaqueLogin: vi.fn().mockResolvedValue({ session_id: 's-rec2', domain_name_list: [], real_email_list: {} }),
                verifyTotpLogin: vi.fn(),
                useRecoveryCode,
            });
            globals.callAPI.mockImplementation(async (d: { cmd: string }) => (d.cmd === 'read_dea' ? [] : { success: true }));
            await importWelcome();
            await submitLogin('bob', 'plainpassword');

            // Ohne Cookie kann der Browser das Vertrauens-Cookie nicht speichern: Option ausgeblendet.
            expect($('twofa-trust-row').style.display).toBe('none');

            $('twofa-recovery-toggle').dispatchEvent(new Event('click', { bubbles: true, cancelable: true }));
            input('twofa-code').value = 'ABCD-EFGH-IJKL';
            $('twofa-submit').dispatchEvent(new Event('click', { bubbles: true }));
            await tick(8);

            expect(useRecoveryCode).toHaveBeenCalledWith('ABCD-EFGH-IJKL', 'sitzung-2fa');
            expect(createAccessTokenOpaque).toHaveBeenCalledWith('sitzung-nach-rec', expect.any(String));
        });

        it('#48779b5c: alter Server (keine Sitzung im 2FA-Fall) - meldet sich fuer die 2FA einmal MIT Cookie neu an', async () => {
            const passwordOpaqueLogin = vi.fn().mockRejectedValue(Object.assign(new Error('2FA required'), { requires_2fa: true }));
            setOpaqueClient({
                checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: true, srp_enabled: false }),
                passwordOpaqueLogin,
                createAccessTokenOpaque: vi.fn(),
                verifyTotpLogin: vi.fn(),
                useRecoveryCode: vi.fn(),
            });
            await importWelcome();
            await submitLogin('bob', 'plainpassword');

            expect(passwordOpaqueLogin).toHaveBeenCalledTimes(2);
            expect(passwordOpaqueLogin.mock.calls[0]).toEqual(['bob', 'plainpassword']);
            expect(passwordOpaqueLogin.mock.calls[1]).toEqual(['bob', 'plainpassword', { establishBrowserSession: true }]);
            expect(document.getElementById('twofa-panel')!.style.display).toBe('block');
            // Mit Cookie-Sitzung bleibt "Geraet vertrauen" sichtbar.
            expect($('twofa-trust-row').style.display).toBe('flex');
        });

        it('#48779b5c: alter Server, Cookie-Anmeldung vom Browser gesperrt - zeigt den Fehler statt eines toten 2FA-Felds', async () => {
            const passwordOpaqueLogin = vi.fn()
                .mockRejectedValueOnce(Object.assign(new Error('2FA required'), { requires_2fa: true }))
                .mockRejectedValueOnce(new TypeError('NetworkError when attempting to fetch resource.'));
            setOpaqueClient({
                checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: true, srp_enabled: false }),
                passwordOpaqueLogin,
                createAccessTokenOpaque: vi.fn(),
                verifyTotpLogin: vi.fn(),
                useRecoveryCode: vi.fn(),
            });
            await importWelcome();
            await submitLogin('bob', 'plainpassword');

            expect(document.getElementById('twofa-panel')).toBeNull();
            expect($('login-error').textContent).toContain('NetworkError');
        });

        it('#48779b5c: alter Server, zweite Anmeldung MIT Cookie gelingt voll (Vertrauens-Cookie) - kein totes 2FA-Feld', async () => {
            const createAccessTokenOpaque = vi.fn().mockResolvedValue('tmpat_vertraut');
            const passwordOpaqueLogin = vi.fn()
                .mockRejectedValueOnce(Object.assign(new Error('2FA required'), { requires_2fa: true }))
                .mockResolvedValueOnce({ success: true, session_id: 's-vertraut', domain_name_list: [], real_email_list: {} });
            setOpaqueClient({
                checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: true, srp_enabled: false }),
                passwordOpaqueLogin,
                createAccessTokenOpaque,
                verifyTotpLogin: vi.fn(),
                useRecoveryCode: vi.fn(),
            });
            globals.callAPI.mockImplementation(async (d: { cmd: string }) => (d.cmd === 'read_dea' ? [] : { success: true }));
            await importWelcome();
            await submitLogin('bob', 'plainpassword');

            expect(document.getElementById('twofa-panel')).toBeNull();
            expect(createAccessTokenOpaque).toHaveBeenCalledWith('s-vertraut', expect.any(String));
            expect(mock.storage.sync.data.get('password')).toBe('tmpat_vertraut');
        });

        it('rejects a malformed TOTP code without calling the server', async () => {
            const verifyTotpLogin = vi.fn();
            setOpaqueClient({
                checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: true, srp_enabled: false }),
                passwordOpaqueLogin: vi.fn().mockRejectedValue(Object.assign(new Error('2FA required'), { requires_2fa: true })),
                createAccessTokenOpaque: vi.fn(),
                patOpaqueLogin: vi.fn(),
                verifyTotpLogin,
                useRecoveryCode: vi.fn(),
            });
            await importWelcome();
            await submitLogin('bob', 'plainpassword');

            input('twofa-code').value = '12ab';
            $('twofa-submit').dispatchEvent(new Event('click', { bubbles: true }));
            await tick(2);

            expect(verifyTotpLogin).not.toHaveBeenCalled();
            expect($('twofa-error').style.display).toBe('block');
        });

        it('uses a recovery code after toggling the recovery link', async () => {
            const useRecoveryCode = vi.fn().mockResolvedValue({ success: true });
            const createAccessTokenOpaque = vi.fn().mockResolvedValue('tmpat_rec');
            const patOpaqueLogin = vi.fn().mockResolvedValue({ session_id: 's-rec', domain_name_list: [], real_email_list: {} });
            setOpaqueClient({
                checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: true, srp_enabled: false }),
                passwordOpaqueLogin: vi.fn().mockRejectedValue(Object.assign(new Error('2FA required'), { requires_2fa: true })),
                createAccessTokenOpaque,
                patOpaqueLogin,
                verifyTotpLogin: vi.fn(),
                useRecoveryCode,
            });
            globals.callAPI.mockImplementation(async (d: { cmd: string }) => (d.cmd === 'read_dea' ? [] : { success: true }));
            await importWelcome();
            await submitLogin('bob', 'plainpassword');

            $('twofa-recovery-toggle').dispatchEvent(new Event('click', { bubbles: true, cancelable: true }));
            input('twofa-code').value = 'ABCD-EFGH-IJKL';
            $('twofa-submit').dispatchEvent(new Event('click', { bubbles: true }));
            await tick(8);

            expect(useRecoveryCode).toHaveBeenCalledWith('ABCD-EFGH-IJKL', '');
            expect(patOpaqueLogin).toHaveBeenCalledWith('bob', 'tmpat_rec');
        });
    });

    describe('lost password', () => {
        it('submits a reset request and shows success', async () => {
            mock.i18n.messages.set('lostPasswordSuccess', 'reset sent to $1');
            globals.callAPI.mockResolvedValue({});
            await importWelcome();
            input('lost-username').value = 'bob';
            input('lost-email').value = 'a@b.com';

            $('form-lost').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            await tick();

            expect(globals.callAPI).toHaveBeenCalledWith(expect.objectContaining({ cmd: 'reset_password' }));
            expect($('lost-error').className).toBe('success');
            expect($('lost-error').innerHTML).toBe('reset sent to a@b.com');
        });

        it('shows the error on failure', async () => {
            globals.callAPI.mockRejectedValue(new Error('nope'));
            await importWelcome();
            input('lost-username').value = 'bob';
            input('lost-email').value = 'a@b.com';

            $('form-lost').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            await tick();

            expect($('lost-error').style.display).toBe('block');
            expect(input('btn-reset-password').disabled).toBe(false);
        });
    });

    function setSrpClient(client: unknown): void {
        (globalThis as Record<string, unknown>)['addonSrpClient'] = client;
    }

    async function submitLogin(username: string, password: string, ticks = 8): Promise<void> {
        input('login-username').value = username;
        input('login-password').value = password;
        $('form-login').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
        await tick(ticks);
    }

    describe('login – SRP', () => {
        it('uses SRP zero-knowledge login when the account has SRP enabled', async () => {
            const srpLogin = vi.fn().mockResolvedValue({ session_id: 's-srp', domain_name_list: [], real_email_list: {} });
            setSrpClient({
                checkSrpEnabled: vi.fn().mockResolvedValue({ success: true, srp_enabled: true }),
                login: srpLogin,
                migrateToSrp: vi.fn(),
            });
            globals.callAPI.mockImplementation(async (d: { cmd: string }) => (d.cmd === 'read_dea' ? [] : {}));
            globals.createAccessToken.mockResolvedValue('tmpat_srp');
            await importWelcome();

            await submitLogin('bob', 'plainpw');

            expect(srpLogin).toHaveBeenCalledWith('bob', 'plainpw');
            expect(mock.storage.local.data.get('session_id')).toBe('s-srp');
        });

        it('shows the 2FA panel when SRP reports requires_2fa', async () => {
            setOpaqueClient({ checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: false, srp_enabled: true }) });
            setSrpClient({
                checkSrpEnabled: vi.fn().mockResolvedValue({ success: true, srp_enabled: true }),
                login: vi.fn().mockResolvedValue({ requires_2fa: true }),
                migrateToSrp: vi.fn(),
            });
            await importWelcome();

            await submitLogin('bob', 'plainpw', 6);

            expect(document.getElementById('twofa-panel')).not.toBeNull();
            expect(document.getElementById('twofa-code')).not.toBeNull();
        });

        it('classic login migrates to SRP when the server offers migrate_to_srp', async () => {
            const migrateToSrp = vi.fn().mockResolvedValue({});
            setSrpClient({
                checkSrpEnabled: vi.fn().mockResolvedValue({ success: true, srp_enabled: false }),
                login: vi.fn(),
                migrateToSrp,
            });
            globals.callAPI.mockImplementation(async (d: { cmd: string }) => {
                if (d.cmd === 'login') return { session_id: 's-mig', domain_name_list: [], real_email_list: {}, migrate_to_srp: true };
                if (d.cmd === 'read_dea') return [];
                return {};
            });
            globals.createAccessToken.mockResolvedValue('tmpat_mig');
            await importWelcome();

            await submitLogin('bob', 'plainpw');

            expect(migrateToSrp).toHaveBeenCalledWith('bob', 'plainpw');
            expect(mock.storage.local.data.get('session_id')).toBe('s-mig');
        });

        it('async classic path shows the 2FA panel on requires_2fa', async () => {
            setOpaqueClient({ checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: false, srp_enabled: false }) });
            setSrpClient({
                checkSrpEnabled: vi.fn().mockResolvedValue({ success: true, srp_enabled: false }),
                login: vi.fn(),
                migrateToSrp: vi.fn(),
            });
            globals.callAPI.mockImplementation(async (d: { cmd: string }) => {
                if (d.cmd === 'login') return { requires_2fa: true };
                return {};
            });
            await importWelcome();

            await submitLogin('bob', 'plainpw', 6);

            expect(document.getElementById('twofa-panel')).not.toBeNull();
        });
    });

    describe('login – misc branches', () => {
        it('flow A: a stored PAT never creates a NEW token', async () => {
            globals.loginWithStoredPat.mockResolvedValue({ session_id: 's-pat', domain_name_list: [], real_email_list: {} });
            globals.callAPI.mockImplementation(async (d: { cmd: string }) => (d.cmd === 'read_dea' ? [] : {}));
            await importWelcome();

            await submitLogin('bob', 'tmpat_sometoken');

            expect(globals.loginWithStoredPat).toHaveBeenCalledWith('bob', 'tmpat_sometoken');
            expect(globals.createAccessToken).not.toHaveBeenCalled(); // already a PAT
            expect(mock.storage.local.data.get('session_id')).toBe('s-pat');
        });

        it('names the PAT after the browser (Firefox)', async () => {
            Object.defineProperty(window.navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 Firefox/123' });
            globals.callAPI.mockImplementation(async (d: { cmd: string }) => {
                if (d.cmd === 'login') return { session_id: 's1', domain_name_list: [], real_email_list: {} };
                if (d.cmd === 'read_dea') return [];
                return {};
            });
            globals.createAccessToken.mockResolvedValue('tmpat_x');
            await importWelcome();

            await submitLogin('bob', 'plainpw');

            expect(globals.createAccessToken).toHaveBeenCalledWith('s1', 'Firefox Add-On');
        });

        it('rebuilds the previous-addresses map from DEAs (loadDEAAndClose)', async () => {
            globals.callAPI.mockImplementation(async (d: { cmd: string }) => {
                if (d.cmd === 'login') return { session_id: 's1', domain_name_list: [], real_email_list: {} };
                if (d.cmd === 'read_dea') {
                    return [
                        { website: 'https://shop.example.com/a', disposable_name: 'd1', disposable_domain: 'trash.com' },
                        { website: 'https://shop.example.com/b', disposable_name: 'd2', disposable_domain: 'trash.com' },
                        { website: '', disposable_name: 'd3', disposable_domain: 'trash.com' }, // ohne website -> übersprungen
                        { website: 'not a url', disposable_name: 'd4', disposable_domain: 'trash.com' }, // URL wirft -> continue
                    ];
                }
                return {};
            });
            globals.createAccessToken.mockResolvedValue('tmpat_x');
            await importWelcome();

            await submitLogin('bob', 'plainpw');

            const prev = mock.storage.local.data.get('previous_addresses') as Record<string, unknown[]>;
            // org_domain-Stub -> hostname; beide gültigen Adressen unter demselben Host.
            expect(prev['shop.example.com']).toHaveLength(2);
        });

        it('falls back to classic login when the OPAQUE check itself fails', async () => {
            setOpaqueClient({
                checkOpaqueEnabled: vi.fn().mockRejectedValue(new Error('opaque_check network error')),
                patOpaqueLogin: vi.fn(),
            });
            globals.callAPI.mockImplementation(async (d: { cmd: string }) => {
                if (d.cmd === 'login') return { session_id: 's-fb', domain_name_list: [], real_email_list: {} };
                if (d.cmd === 'read_dea') return [];
                return {};
            });
            globals.createAccessToken.mockResolvedValue('tmpat_x');
            await importWelcome();

            await submitLogin('bob', 'plainpw');

            expect(mock.storage.local.data.get('session_id')).toBe('s-fb');
        });

        it('shows a login error when the PAT login fails', async () => {
            globals.loginWithStoredPat.mockRejectedValue(new Error('network down'));
            await importWelcome();

            await submitLogin('bob', 'tmpat_token', 6);

            expect($('login-error').style.display).toBe('block');
        });

        it('classic login (no auth clients) surfaces API errors', async () => {
            globals.callAPI.mockRejectedValue(new Error('server down'));
            await importWelcome();

            await submitLogin('bob', 'plainpw', 6);

            expect($('login-error').style.display).toBe('block');
            expect(input('btn-login').disabled).toBe(false);
        });

        it('renders the 2FA panel title from the i18n message', async () => {
            mock.i18n.messages.set('title2FA', 'Authentification à deux facteurs');
            setOpaqueClient({ checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: false, srp_enabled: false }) });
            globals.callAPI.mockImplementation(async (d: { cmd: string }) => {
                if (d.cmd === 'login') {
                    const err = new Error('2fa') as Error & { requires_2fa?: boolean };
                    err.requires_2fa = true;
                    throw err;
                }
                return {};
            });
            await importWelcome();

            await submitLogin('bob', 'plainpw', 6);

            expect(document.getElementById('twofa-panel')!.innerHTML).toContain('Authentification à deux facteurs');
        });

        it.each([
            ['Mozilla/5.0 Chrome/120', 'Chrome Add-On'],
            ['Mozilla/5.0 Safari/605', 'Safari Add-On'],
            ['Mozilla/5.0 Edge/120', 'Edge Add-On'],
        ])('names the PAT after the browser for UA %s', async (userAgent, expectedName) => {
            Object.defineProperty(window.navigator, 'userAgent', { configurable: true, value: userAgent });
            globals.callAPI.mockImplementation(async (d: { cmd: string }) => {
                if (d.cmd === 'login') return { session_id: 's1' }; // domain_name_list/real_email_list fehlen -> || []/{}
                if (d.cmd === 'read_dea') return [];
                return {};
            });
            globals.createAccessToken.mockResolvedValue('tmpat_x');
            await importWelcome();

            await submitLogin('bob', 'plainpw');

            expect(globals.createAccessToken).toHaveBeenCalledWith('s1', expectedName);
        });

        it('surfaces a generic auth error via showLoginError', async () => {
            setOpaqueClient({
                checkOpaqueEnabled: vi.fn().mockRejectedValue(new Error('totally unexpected')),
                patOpaqueLogin: vi.fn(),
            });
            await importWelcome();

            await submitLogin('bob', 'plainpw', 6);

            expect($('login-error').style.display).toBe('block');
            expect(input('btn-login').disabled).toBe(false);
        });
    });

    describe('2FA panel – localisation', () => {
        it.each([
            ['Authentification à deux facteurs'],
            ['Zwei-Faktor-Authentifizierung'],
        ])('renders the localised 2FA title "%s"', async (title) => {
            mock.i18n.messages.set('title2FA', title);
            setOpaqueClient({
                checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: true, srp_enabled: false }),
                passwordOpaqueLogin: vi.fn().mockRejectedValue(Object.assign(new Error('2FA required'), { requires_2fa: true })),
                createAccessTokenOpaque: vi.fn(),
            });
            await importWelcome();

            await submitLogin('bob', 'plainpassword', 8);

            expect(document.getElementById('twofa-panel')!.innerHTML).toContain(title);
        });
    });
    /**
     * #26f94a61: Safari auf iOS hat kein `browser.windows`. Beim Anmelden kam
     * „browser.windows.remove is not a function" (31.10.2026): Der Login muss
     * dort `auth_completed` senden und DANACH den eigenen Tab schließen.
     */
    describe('iOS ohne Fenster-API', () => {
        it('WAECHTER: Login meldet auth_completed und schließt danach den eigenen Tab', async () => {
            delete (mock as unknown as Record<string, unknown>)['windows'];
            const reihenfolge: string[] = [];
            vi.spyOn(mock.runtime, 'sendMessage').mockImplementation(async (m: unknown) => {
                reihenfolge.push(`send:${String((m as { action?: string }).action)}`);
                return undefined;
            });
            Object.assign(mock.tabs, {
                getCurrent: vi.fn(async () => ({ id: 31 })),
                remove: vi.fn(async (id: number) => { reihenfolge.push(`tabs.remove:${id}`); }),
            });
            const unhandled = vi.fn();
            process.on('unhandledRejection', unhandled);
            setOpaqueClient({
                checkOpaqueEnabled: vi.fn().mockResolvedValue({ opaque_enabled: true, srp_enabled: false }),
                passwordOpaqueLogin: vi.fn().mockResolvedValue({ success: true, session_id: 's9', domain_name_list: [], real_email_list: {} }),
                createAccessTokenOpaque: vi.fn().mockResolvedValue('tmpat_ios'),
            });
            globals.callAPI.mockImplementation(async (data: { cmd: string }) => (data.cmd === 'read_dea' ? [] : { success: true }));
            await importWelcome();

            input('login-username').value = 'bob';
            input('login-password').value = 'plainpassword';
            $('form-login').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
            await tick(10);
            process.off('unhandledRejection', unhandled);

            expect(mock.storage.sync.data.get('password')).toBe('tmpat_ios');
            expect(reihenfolge.filter((r) => r === 'send:auth_completed' || r.startsWith('tabs.remove')))
                .toEqual(['send:auth_completed', 'tabs.remove:31']);
            expect(unhandled).not.toHaveBeenCalled();
        });
    });
});
