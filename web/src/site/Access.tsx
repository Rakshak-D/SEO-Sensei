import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { login, logout } from "../features/auth/api";
import { forgetSession, getSession } from "./api";
import type { Service } from "./AddressForm";

export function Access({ service, primary = false }: { service: Service; primary?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (primary || service.state !== "off") return;
    const open = () => dialog.current?.showModal();
    if (new URLSearchParams(location.search).get("access") === "operator") open();
    window.addEventListener("operator-login", open);
    return () => window.removeEventListener("operator-login", open);
  }, [primary, service.state]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await login(String(fields.get("username")), String(fields.get("password")));
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed. Try again.");
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    try {
      forgetSession();
      await logout((await getSession()).csrf_token);
      window.location.replace("/");
    } catch {
      setError("Couldn’t confirm sign-out. Reload and try again.");
      setBusy(false);
    }
  }

  if (service.state === "ready") return <>
    <button type="button" className="text-button" disabled={busy} onClick={() => void signOut()}>Sign out</button>
    {error && <span role="alert">{error}</span>}
  </>;
  if (primary) return <button type="button" className="button button-solid" onClick={() => window.dispatchEvent(new Event("operator-login"))}>Sign in to check a page</button>;
  return <>
    <button type="button" className="text-button" disabled={service.state === "checking"}
      onClick={() => dialog.current?.showModal()}>Sign in</button>
    <dialog className="operator-dialog" aria-labelledby={id} ref={dialog} onClose={() => { dialog.current?.querySelector("form")?.reset(); setError(""); }}>
      <form onSubmit={signIn}>
        <h2 id={id}>Operator sign-in</h2>
        <label>Username<input required name="username" autoComplete="username" maxLength={64} /></label>
        <label>Password<input required type="password" name="password" autoComplete="current-password" maxLength={256} /></label>
        {error && <p role="alert">{error}</p>}
        <div className="row">
          <button className="button button-solid" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
          <button className="text-button" type="button" onClick={() => dialog.current?.close()}>Cancel</button>
        </div>
      </form>
    </dialog>
  </>;
}
