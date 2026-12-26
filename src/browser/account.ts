// Logging in to a server, and looking after the account.
const byId = <Type extends HTMLElement>(id: string): Type => document.getElementById(id) as Type;

interface Session {
  name: string;
  isAdmin: boolean;
}

/** Waits until somebody has logged in. */
export async function logIn(): Promise<Session> {
  const session = await readSession();
  return session ?? askToLogIn();
}

async function readSession(): Promise<Session | null> {
  const response = await fetch("/api/session").catch(() => undefined);
  return response?.ok ? (response.json() as Promise<Session | null>) : null;
}

function askToLogIn(): Promise<Session> {
  const dialog = byId<HTMLDialogElement>("login");
  const form = byId<HTMLFormElement>("login-form");
  const password = byId<HTMLInputElement>("login-password");
  let isNew = false;

  const show = (): void => {
    byId("login-title").textContent = isNew ? "Create an account" : "Log in";
    byId("login-submit").textContent = isNew ? "Create the account" : "Log in";
    byId("login-switch").textContent = isNew ? "I have an account" : "Create an account";
    byId("login-new").hidden = !isNew;
    byId<HTMLInputElement>("login-code").required = isNew;
    password.autocomplete = isNew ? "new-password" : "current-password";
    byId("login-error").textContent = "";
  };
  byId("login-switch").onclick = () => {
    isNew = !isNew;
    show();
    byId("login-name").focus();
  };
  // There is nothing behind it to go back to.
  dialog.oncancel = (event) => event.preventDefault();
  show();
  dialog.showModal();

  return new Promise((resolve) => {
    form.onsubmit = (event) => {
      event.preventDefault();
      const values = { name: byId<HTMLInputElement>("login-name").value, password: password.value, code: byId<HTMLInputElement>("login-code").value };
      void send<Session>(isNew ? "register" : "login", values, "login-error").then((session) => {
        if (!session) return;
        form.reset();
        dialog.close();
        resolve(session);
      });
    };
  });
}

/** Sets up the account panel for whoever has logged in. */
export function setUpAccount({ name, isAdmin }: Session): void {
  const dialog = byId<HTMLDialogElement>("account");
  const form = byId<HTMLFormElement>("password-form");
  byId("account-name").textContent = `You are logged in as ${name}. Other players see only your character.`;
  byId("open-account").hidden = false;
  byId("invite").hidden = !isAdmin;
  byId<HTMLInputElement>("password-name").value = name;
  byId("open-account").onclick = () => dialog.showModal();
  byId("account-close").onclick = () => dialog.close();
  byId("log-out").onclick = async () => {
    if (await send("logout", {}, "account-status") !== undefined) location.reload();
  };
  byId("make-invitation").onclick = async () => {
    const invitation = await send<{ code: string }>("invite", {}, "account-status");
    if (invitation) byId("account-status").textContent = `Send this code to one person. It works once, for seven days: ${invitation.code}`;
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    const values = { password: byId<HTMLInputElement>("password-current").value, next: byId<HTMLInputElement>("password-next").value };
    // The new password starts a new session, so the page starts again with it.
    if (await send("password", values, "account-status")) location.reload();
  };
}

/** Returns undefined after showing what went wrong. */
async function send<Answer>(action: string, values: Record<string, string>, problemId: string): Promise<Answer | undefined> {
  const problem = byId(problemId);
  problem.textContent = "";
  try {
    const response = await fetch(`/api/${action}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values) });
    const answer = (await response.json()) as Answer & { error?: string };
    if (response.ok) return answer;
    problem.textContent = answer.error ?? "That did not work. Try again.";
  } catch {
    problem.textContent = "The server did not answer. Check your connection, then try again.";
  }
  return undefined;
}
