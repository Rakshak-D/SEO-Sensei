import { useCallback, useId, useState, type FormEvent } from "react";
import { TurnstileWidget } from "../components/TurnstileWidget";
import { normalizeAddress, type Session } from "./api";
import { ArrowIcon } from "./icons";

export type Service = { state: "checking" | "ready" | "off"; session: Session | null; message: string };

type Props = {
  service: Service;
  initial?: string;
  compact?: boolean;
  action?: string;
  error?: { message: string; suggestedUrl: string | null } | null;
  onStart: (url: string, token: string | null) => void;
};

export function AddressForm({ service, initial = "", compact = false, action = "Crawl site", error = null, onStart }: Props) {
  const id = useId();
  const [value, setValue] = useState(initial);
  const [problem, setProblem] = useState("");
  const [waitingFor, setWaitingFor] = useState<string | null>(null);
  const session = service.session;
  const needsCheck = Boolean(session?.bot_check_required && session.turnstile_sitekey && session.turnstile_action);

  function start(address: string) {
    setProblem("");
    if (needsCheck) setWaitingFor(address);
    else onStart(address, null);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const address = normalizeAddress(value);
    if (!address) {
      setProblem("That doesn't look like a web address. Try something like example.com.");
      return;
    }
    start(address);
  }

  const passed = useCallback((token: string) => {
    if (waitingFor) onStart(waitingFor, token);
    setWaitingFor(null);
  }, [onStart, waitingFor]);
  const failed = useCallback(() => {
    setWaitingFor(null);
    setProblem("The security check didn't load. Check your connection, then try again.");
  }, []);
  const ready = useCallback(() => undefined, []);

  const message = problem || error?.message || (service.state === "off" ? service.message : "");
  return (
    <form className={compact ? "address address-compact" : "address"} onSubmit={submit} noValidate>
      <label htmlFor={`${id}-url`} className={compact ? "visually-hidden" : undefined}>Website address</label>
      <div className="address-row">
        <input id={`${id}-url`} name="url" type="text" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false}
          placeholder="example.com" value={value} maxLength={2048} aria-invalid={Boolean(problem)} aria-describedby={`${id}-note`}
          onChange={(event) => { setValue(event.currentTarget.value); setProblem(""); }} />
        <button type="submit" className="button button-solid" disabled={service.state === "off" || Boolean(waitingFor)}>
          {action}<ArrowIcon />
        </button>
      </div>
      <p id={`${id}-note`} className={message ? "address-note is-problem" : "address-note"} role={message ? "alert" : undefined}>
        {message || (compact ? "" : `Reads up to ${session?.crawl_max_pages ?? 40} pages. No account. Results stay in this browser.`)}
        {!problem && error?.suggestedUrl && (
          <> <button type="button" className="text-button" onClick={() => { setValue(error.suggestedUrl!); start(error.suggestedUrl!); }}>
            Crawl {new URL(error.suggestedUrl).hostname} instead
          </button></>
        )}
      </p>
      {waitingFor && session?.turnstile_sitekey && session.turnstile_action && (
        <TurnstileWidget sitekey={session.turnstile_sitekey} action={session.turnstile_action} epoch={0}
          onReady={ready} onSuccess={passed} onExpired={failed} onFailure={failed} />
      )}
    </form>
  );
}
