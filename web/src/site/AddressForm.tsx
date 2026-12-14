import { useId, useState, type FormEvent } from "react";
import { Access } from "./Access";
import { hosted, normalizeAddress, type Session } from "./api";
import type { Scope } from "./types";
import { GATE_FAILED, useGate } from "./useGate";

export type Service = { state: "checking" | "ready" | "off"; session: Session | null; message: string };
export type CheckError = { message: string; suggestedUrl: string | null };
export type StartCheck = (url: string, scope: Scope, token: string | null) => void;

type Props = {
  service: Service;
  initial?: string | undefined;
  initialScope?: Scope | undefined;
  /** Arriving from the extension: the address is filled in and one press starts it. */
  ready?: boolean;
  error?: CheckError | null;
  onStart: StartCheck;
};

export function AddressForm({ service, initial = "", initialScope = "site", ready = false, error = null, onStart }: Props) {
  const id = useId();
  const [value, setValue] = useState(initial);
  const [scope, setScope] = useState<Scope>(hosted ? "page" : initialScope);
  const [problem, setProblem] = useState("");
  const gate = useGate(service.session);

  const start = (address: string) => {
    setProblem("");
    gate.request((token) => onStart(address, scope, token));
  };

  function submit(event: FormEvent) {
    event.preventDefault();
    const address = normalizeAddress(value);
    if (!address) setProblem(value.trim() ? "That doesn’t look like a web address. Try something like example.com." : "Enter your website’s address first.");
    else start(address);
  }

  const message = problem || (gate.failed ? GATE_FAILED : "") || error?.message || (service.state === "off" ? service.message : "");
  if (hosted && service.state !== "ready") return <div className="operator-prompt">
    <p role="status">{service.state === "checking" ? "Checking your session…" : service.message.includes("reach") ? service.message : "Live page checks require operator access. Anyone can explore the example."}</p>
    {service.state !== "checking" && <Access primary service={service} />}
  </div>;
  const limit = service.session?.crawl_max_pages ?? 40;
  return (
    <form className="address" onSubmit={submit} noValidate>
      <label htmlFor={`${id}-url`}>Your website’s address</label>
      <div className="address-row">
        <input id={`${id}-url`} name="url" type="text" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false}
          placeholder="example.com" value={value} maxLength={2048} aria-invalid={Boolean(problem)} aria-describedby={`${id}-note`}
          onChange={(event) => { setValue(event.currentTarget.value); setProblem(""); }} />
        <button type="submit" className="button button-solid" autoFocus={ready} disabled={service.state === "off" || gate.waiting}>
          {scope === "site" ? "Check my website" : "Check this page"}
        </button>
      </div>
      {!hosted && <fieldset className="scope-choice">
        <legend className="visually-hidden">What to check</legend>
        <label><input type="radio" name={`${id}-scope`} checked={scope === "site"} onChange={() => setScope("site")} /><span>Whole website <small>up to {limit} pages</small></span></label>
        <label><input type="radio" name={`${id}-scope`} checked={scope === "page"} onChange={() => setScope("page")} /><span>Just one page</span></label>
      </fieldset>}
      <p id={`${id}-note`} className={message ? "address-note is-problem" : "address-note"} role={message ? "alert" : undefined}>
        {message || (ready ? "Filled in by the extension. Press the button to start." : hosted ? "One public page at a time. Reports stay in this browser." : "Free, with no account. Your results stay in this browser.")}
        {!problem && error?.suggestedUrl && (
          <> <button type="button" className="text-button" onClick={() => { setValue(error.suggestedUrl!); start(error.suggestedUrl!); }}>
            Check {new URL(error.suggestedUrl).hostname} instead
          </button></>
        )}
      </p>
      {gate.widget}
    </form>
  );
}
