import { useState, type FormEvent } from "react";
import type { GuestFlowState } from "./useGuestFlow";
import { InspectionLayers } from "./InspectionLayers";
import { TurnstileWidget } from "./TurnstileWidget";

type Props = {
  flow: GuestFlowState;
  initialUrl: string;
  onReturnToReport?: () => void;
  onAnalyze: (url: string) => void;
  onCancel: () => void;
  onRetry: () => void;
  onChallengeReady: () => void;
  onChallenge: (token: string) => void;
  onChallengeExpired: () => void;
  onChallengeFailed: () => void;
  onOpenExample: () => void;
};

export function GuestHome({
  flow,
  initialUrl,
  onReturnToReport,
  onAnalyze,
  onCancel,
  onRetry,
  onChallengeReady,
  onChallenge,
  onChallengeExpired,
  onChallengeFailed,
  onOpenExample,
}: Props) {
  const [url, setUrl] = useState(initialUrl);
  const [urlError, setUrlError] = useState("");
  const sessionReady = flow.session !== null;
  const challengeConfig = flow.session?.bot_check_required
    && flow.session.turnstile_sitekey
    && flow.session.turnstile_action
    ? { sitekey: flow.session.turnstile_sitekey, action: flow.session.turnstile_action }
    : null;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setUrlError("");
    const value = url.trim();
    try {
      const parsed = new URL(value);
      if (!(parsed.protocol === "https:" || parsed.protocol === "http:") || !parsed.hostname || parsed.username || parsed.password) {
        setUrlError("Enter an HTTP or HTTPS address without a username or password.");
        return;
      }
    } catch {
      setUrlError("Enter a complete web address, such as https://site.example/page/.");
      return;
    }
    onAnalyze(value);
  };

  const challengeVisible = challengeConfig !== null;

  return (
    <section className="guest-home" aria-labelledby="guest-home-title">
      <div className="entry-desk">
        <div className="entry-intake">
          <h1 id="guest-home-title" tabIndex={-1}>Check a web page for SEO problems.</h1>
          <p className="guest-home-support">Inspect the HTML search engines can receive. See the evidence and which fixes to make first.</p>

          <form className="guest-entry-form" onSubmit={submit} noValidate>
            <label htmlFor="guest-page-url">Page address</label>
            <input
              className="guest-url-input"
              id="guest-page-url"
              name="url"
              data-role="code"
              type="url"
              inputMode="url"
              autoComplete="url"
              placeholder="https://site.example/page/"
              value={url}
              onChange={(event) => { setUrl(event.currentTarget.value); setUrlError(""); }}
              aria-invalid={Boolean(urlError)}
              aria-describedby="guest-url-help guest-url-error"
              disabled={flow.phase === "submitting"}
            />
            <button className="guest-primary-button" type="submit" disabled={!sessionReady || flow.phase === "bootstrapping" || flow.phase === "submitting"}>
              {flow.phase === "submitting" ? "Checking page…" : "Check page"}
            </button>
            <p className="guest-field-help" id="guest-url-help">One public HTTP or HTTPS page.</p>
            <p className={urlError ? "guest-message guest-error" : "guest-message"} id="guest-url-error" role={urlError ? "alert" : "status"} aria-live={urlError ? "assertive" : "polite"}>
              {urlError || (flow.phase === "bootstrapping" ? "Preparing a secure guest session…" : "")}
            </p>

            {challengeVisible && challengeConfig && (flow.phase === "verifying" || flow.phase === "ready" || flow.phase === "error" || flow.phase === "submitting") && (
              <TurnstileWidget
                key={flow.widgetEpoch}
                sitekey={challengeConfig.sitekey}
                action={challengeConfig.action}
                epoch={flow.widgetEpoch}
                onReady={onChallengeReady}
                onSuccess={onChallenge}
                onExpired={onChallengeExpired}
                onFailure={onChallengeFailed}
              />
            )}
          </form>

          {flow.message && flow.phase !== "bootstrapping" && (
            <p className={flow.phase === "error" ? "guest-service-message guest-error" : "guest-service-message"} role={flow.phase === "error" ? "alert" : "status"} aria-live={flow.phase === "error" ? "assertive" : "polite"}>
              {flow.message}
            </p>
          )}

          {flow.phase === "submitting" ? (
            <div className="guest-request-actions"><p role="status" aria-live="polite">Waiting for the audit service to return a report.</p><button type="button" className="guest-text-button" onClick={onCancel}>Cancel</button></div>
          ) : flow.phase === "error" ? (
            <div className="guest-request-actions">
              {!flow.session || flow.errorCode === "guest_session_required" || flow.errorCode === "csrf_rejected"
                ? <button className="guest-secondary-button" type="button" onClick={onRetry}>Refresh guest session</button>
                : <button className="guest-secondary-button" type="button" onClick={onRetry}>{flow.errorCode?.startsWith("bot_") ? "Retry security check" : "Try again"}</button>}
            </div>
          ) : null}

          <div className="guest-examples" aria-label="Local examples">
            {onReturnToReport
              ? <button className="guest-example-chip" type="button" onClick={onReturnToReport}>Return to report</button>
              : <>
                <button className="guest-example-chip" type="button" onClick={onOpenExample}>Example: Northstar Solar</button>
                <span>Fictional report with inspectable evidence.</span>
              </>}
          </div>
        </div>
        <InspectionLayers />
      </div>
    </section>
  );
}
