import { useCallback, useState, type ReactNode } from "react";
import { TurnstileWidget } from "../components/TurnstileWidget";
import type { Session } from "./api";

type Pending = { run: (token: string | null) => void };
const nothing = () => undefined;

/** Runs an action, asking for the security check first when this server requires one. */
export function useGate(session: Session | null): {
  request: (run: Pending["run"], needed?: boolean) => void;
  waiting: boolean;
  failed: boolean;
  widget: ReactNode;
} {
  const [pending, setPending] = useState<Pending | null>(null);
  const [failed, setFailed] = useState(false);
  const { turnstile_sitekey: sitekey, turnstile_action: action } = session ?? {};
  const required = Boolean(session?.bot_check_required && sitekey && action);

  const passed = useCallback((token: string) => { pending?.run(token); setPending(null); }, [pending]);
  const lost = useCallback(() => { setPending(null); setFailed(true); }, []);

  return {
    request: (run, needed = true) => {
      setFailed(false);
      if (required && needed) setPending({ run });
      else run(null);
    },
    waiting: Boolean(pending),
    failed,
    widget: pending && sitekey && action ? (
      <TurnstileWidget sitekey={sitekey} action={action} epoch={0} onReady={nothing} onSuccess={passed} onExpired={lost} onFailure={lost} />
    ) : null,
  };
}

export const GATE_FAILED = "The security check didn’t load. Check your connection, then try again.";
