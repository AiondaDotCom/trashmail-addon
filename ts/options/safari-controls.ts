import { message, safariAction, safariChoice, safariDefaults, safariStatus, type SafariState } from "../safari";

function button(parent: HTMLElement, label: string, run: () => Promise<unknown>) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = message(label);
    b.addEventListener("click", async () => {
        b.disabled = true;
        try { await run(); }
        catch (error) { notice(String(error instanceof Error ? error.message : error)); }
        finally { b.disabled = false; }
    });
    parent.append(b);
    return b;
}
function notice(text: string) {
    const hint = document.getElementById("safari-notice");
    if (hint) { hint.textContent = text; }
}
function line(parent: HTMLElement, text = "") {
    const el = document.createElement("div");
    el.textContent = text;
    parent.append(el);
    return el;
}

function recovery(row: HTMLElement, state: SafariState) {
    const panel = line(row);
    const status = line(panel, message("safariPending"));
    status.setAttribute("role", "status");
    line(panel, message("safariDiscardWarning"));
    const actions = line(panel);
    const discard = async () => {
        if (discardButton.textContent !== message("safariReallyDiscard")) {
            discardButton.textContent = message("safariReallyDiscard");
            return;
        }
        await safariAction(state, "forget");
        window.location.reload();
    };
    button(actions, "safariCheck", async () => {
        const result = await safariAction(state, "lookup");
        if (result.found) {
            delete state.pending;
            panel.textContent = `${message("safariFound")} ${String(result.found)}`;
        } else if (result.missing) {
            status.textContent = `${message("safariMissing")} ${String(result.missing)}`;
            retry.hidden = false;
        }
    });
    const retry = button(actions, "safariRetryAddress", async () => {
        retry.hidden = true;
        const result = await safariAction(state, "retry");
        if (result.created || result.found) {
            delete state.pending;
            panel.textContent = `${message("safariFound")} ${String(result.found ?? result.address)}`;
        }
    });
    retry.hidden = true;
    const discardButton = button(actions, "safariDiscard", discard);
}

export async function safariOptions(row: HTMLElement, welcome: (panel: string) => void,
    populate: (username: string, defaults: {domains: string[]; real_emails: string[]}) => void) {
    row.classList.add("safari-controls");
    const title = line(row, message("safariLoading"));
    title.id = "safari-state";
    title.setAttribute("role", "status");
    const note = line(row);
    note.id = "safari-notice";
    note.setAttribute("role", "alert");
    button(row, "safariRefresh", async () => window.location.reload());
    try {
        const state = await safariChoice();
        const actions = line(row);
        const change = async (action: string, data: object = {}) => {
            await safariAction(state, action, data);
            window.location.reload();
        };
        title.textContent = safariStatus(state);
        if (state.cleanup) { line(row, message("safariCleanup")); }
        if (state.selected || state.rejected) {
            button(actions, "optionsLogoutButton", () => change("disconnect"));
        }
        if (state.mode !== "auto" || !state.selected) {
            button(actions, "safariConnect", async () => {
                if (!state.app) { notice(message("safariWait")); return; }
                await change("connect");
            });
        }
        if (!state.configured) { button(actions, "buttonToRegister", async () => welcome("register")); }
        if (state.confirmation) { button(actions, "confirmTitle", async () => welcome("confirm")); }
        const form = line(row);
        form.hidden = true;
        const field = (label: string, type: string) => {
            const wrapper = document.createElement("label");
            wrapper.textContent = message(label);
            const input = document.createElement("input");
            input.type = type;
            input.autocomplete = "off";
            input.required = true;
            wrapper.append(input);
            form.append(wrapper);
            return input;
        };
        const user = field("username", "text");
        const pat = field("safariToken", "password");
        button(form, "optionsLoginButton", async () => {
            if (!user.reportValidity() || !pat.reportValidity()) { return; }
            if (!pat.value.trim().startsWith("tmpat_")) { notice(message("invalidPersonalAccessToken")); return; }
            await change("manual", { username: user.value.trim(), pat: pat.value.trim(),
                dev: new URL(API_BASE_URL).hostname === "dev.mail.aionda.com" });
        });
        button(form, "safariCancel", async () => { pat.value = ""; form.hidden = true; });
        button(actions, "safariManual", async () => { form.hidden = false; user.focus(); });
        if (state.pending) { recovery(row, state); }
        const identity = (s: SafariState) => [s.revision, s.selected?.id, s.configured, s.pending].join("/");
        const refresh = async () => {
            if (document.hidden) { return; }
            try {
                if (identity(await safariChoice()) !== identity(state)) { window.location.reload(); }
            } catch { notice(message("safariUnavailable")); }
        };
        window.addEventListener("focus", () => void refresh());
        document.addEventListener("visibilitychange", () => void refresh());
        window.setInterval(() => void refresh(), 4000);
        if (state.selected) {
            const defaults = await safariDefaults(state.selected);
            populate(state.selected.name, defaults);
        }
    } catch (error) {
        title.textContent = message("safariUnavailable");
        notice(error instanceof Error ? error.message : String(error));
    }
}
