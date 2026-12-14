import { useState } from "react";
import { adviseOnIssue } from "../api";
import { IMPACT, plural } from "../pageFacts";
import { canRecheck, judge, pagesToOpen } from "../recheck";
import { pathOf } from "../sections";
import type { Advice, Impact, Job, SiteWork } from "../types";
import { CheckWholeSite, CopyButton, PageLink, useRecheck, type Desk } from "./desk";

export function Severity({ impact }: { impact: Impact }) {
  return <span className={`impact impact-${impact}`}>{IMPACT[impact]}</span>;
}

const PLATFORMS: [NonNullable<SiteWork["platform"]>, string][] = [
  ["wordpress", "WordPress"], ["shopify", "Shopify"], ["wix", "Wix"], ["squarespace", "Squarespace"], ["webflow", "Webflow"],
  ["ghost", "Ghost"], ["drupal", "Drupal"], ["nextjs", "Next.js"], ["html", "My own code"],
];
const advised = new Map<string, Advice>();

/** Steps for the system the site was built with. Written by AI from the observed issue, and labelled that way. */
export function FixHelp({ desk, job }: { desk: Desk; job: Job }) {
  const found = desk.crawl.report.platform;
  const platform = desk.work.platform ?? found ?? "";
  const key = `${desk.crawl.id}|${job.id}|${platform}`;
  const [advice, setAdvice] = useState<Record<string, Advice>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const shown = advice[key] ?? advised.get(key);
  if (!desk.aiReady) return null;

  async function ask() {
    setBusy(true);
    setProblem("");
    try {
      const answer = await adviseOnIssue(job, platform || "unknown");
      advised.set(key, answer);
      setAdvice((old) => ({ ...old, [key]: answer }));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "The steps didn’t arrive. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fix-help">
      <div className="row">
        <label htmlFor={`platform-${job.id}`}>Your site is built with</label>
        <select id={`platform-${job.id}`} value={platform} onChange={(event) => desk.setPlatform((event.currentTarget.value || null) as SiteWork["platform"])}>
          <option value="">I’m not sure</option>
          {PLATFORMS.map(([id, label]) => <option key={id} value={id}>{label}{id === found ? " (detected)" : ""}</option>)}
        </select>
        {!shown && <button type="button" className="button button-small" disabled={busy} onClick={() => void ask()}>{busy ? "Writing the steps" : import.meta.env.VITE_OPERATOR_ONLY === "true" ? "Ask Gemini for steps" : "Show me the steps"}</button>}
      </div>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {shown && (
        <div className="advice" aria-live="polite">
          <p>{shown.meaning}</p>
          <ol>{shown.steps.map((step) => <li key={step}>{step}</li>)}</ol>
          <p className="small">Written by AI from this finding. Menu names may differ in your version.</p>
        </div>
      )}
    </div>
  );
}

export function Snippet({ code, label = "Copy code" }: { code: string; label?: string }) {
  return <div className="snippet"><pre tabIndex={0}>{code}</pre><CopyButton text={code}>{label}</CopyButton></div>;
}


/** Read the affected pages again and say plainly whether the problem is gone. */
export function VerifyFix({ desk, job }: { desk: Desk; job: Job }) {
  const { busy, problem, widget, recheck, off } = useRecheck(desk);
  const check = judge(job, desk.crawl, desk.fresh);
  const seen = check.fixed + check.still > 0;
  const allFixed = seen && check.still === 0 && check.unknown === 0;

  if (!canRecheck(job)) return <div className="row"><CheckWholeSite desk={desk}>Check the whole website again</CheckWholeSite></div>;
  return (
    <>
      {seen && (
        <p className={allFixed ? "verdict is-good" : "verdict is-bad"} role="status">
          {allFixed ? `Fixed. ${check.fixed === 1 ? "The page no longer has" : `None of the ${check.fixed} pages has`} this problem.`
            : check.still ? `Still there on ${plural(check.still, "page")}.${check.fixed ? ` Fixed on ${check.fixed}.` : ""} If you’ve just published, your site’s cache may need a few minutes.`
              : `Fixed on ${plural(check.fixed, "page")}. ${check.unknown} more couldn’t be confirmed.`}
        </p>
      )}
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="row">
        <button type="button" className="button button-solid" disabled={busy || Boolean(off)} onClick={() => recheck(pagesToOpen(job), (pages) => {
          const result = judge(job, desk.crawl, new Map([...desk.fresh, ...pages]));
          if (result.still) desk.setStatus(job.id, "open");
          else if (result.fixed && !result.unknown) desk.setStatus(job.id, "done");
        })}>{busy ? "Checking" : "Check again"}</button>
        {off && <span className="small">{off}</span>}
      </div>
      {widget}
    </>
  );
}

const BY_SOURCE = new Set(["broken_links", "redirect_links", "robots_txt"]);

export function ItemFacts({ desk, job, item }: { desk: Desk; job: Job; item: Job["items"][number] }) {
  const bySource = BY_SOURCE.has(job.id);
  return (
    <>
      {item.detail && <p>{item.detail}</p>}
      {item.target && <p className="small">Suggested address: <b>{pathOf(item.target)}</b></p>}
      {bySource && item.sources.length > 0 && (
        <div className="sources">
          <span>{job.id === "robots_txt" ? "Linked from" : "The link is on"}</span>
          {item.sources.slice(0, 5).map((source) => <span key={source.url}><PageLink desk={desk} url={source.url} />{source.anchor && <>, where it says “{source.anchor}”</>}</span>)}
          {item.source_total > 5 && <span>and {item.source_total - 5} more</span>}
        </div>
      )}
    </>
  );
}
