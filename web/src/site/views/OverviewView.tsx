import { useState } from "react";
import { planIssues, type PlanStep } from "../api";
import { ArrowIcon } from "../icons";
import { EFFORT, headline, markOf, plural } from "../pageFacts";
import { pathOf } from "../sections";
import { AskBox } from "./AskBox";
import type { Desk, PageFilter } from "./desk";
import { Severity } from "./IssueParts";

const PLAN_SIZE = 3;

export function OverviewView({ desk }: { desk: Desk }) {
  const { crawl } = desk;
  const [plan, setPlan] = useState<PlanStep[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const open = crawl.report.jobs.filter((job) => desk.statusOf(job.id) === "open");
  const settled = crawl.report.jobs.length - open.length;
  const urgent = open.filter((job) => job.impact === "blocking" || job.impact === "high").length;
  const planned = plan?.flatMap((step) => { const job = open.find((item) => item.id === step.id); return job ? [{ job, why: step.reason }] : []; });
  const first = planned?.length ? planned : open.slice(0, PLAN_SIZE).map((job) => ({ job, why: job.reason }));

  async function prioritize() {
    setBusy(true);
    setProblem("");
    try { setPlan(await planIssues(open, pathOf)); }
    catch (error) { setProblem(error instanceof Error ? error.message : "The plan didn’t arrive. Try again."); }
    finally { setBusy(false); }
  }

  return (
    <div className="overview">
      <section className="overview-head">
        <h2>{headline(crawl)}</h2>
        <p>
          {open.length === 0
            ? "There’s nothing left on your list. Check the website again after your next change."
            : `${plural(open.length, "issue")} to look at${urgent ? `, ${urgent} of them ${urgent === 1 ? "is" : "are"} important` : ", none of them urgent"}. ${settled ? `You’ve dealt with ${settled}.` : "Start at the top and work down."}`}
        </p>
      </section>

      <div className="overview-body">
        <section className="first" aria-labelledby="first-title">
          <div className="section-head">
            <h3 id="first-title">{planned ? "Suggested order" : "Fix these first"}</h3>
            {desk.aiReady && open.length > PLAN_SIZE && !planned && (
              <button type="button" className="text-button" disabled={busy} onClick={() => void prioritize()}>{busy ? "Reading your issues" : "Suggest an order for me"}</button>
            )}
          </div>
          {problem && <p className="problem" role="alert">{problem}</p>}
          <ol className="first-list">
            {first.map(({ job, why }) => (
              <li key={job.id}>
                <a href={`/?crawl=${crawl.id}&tab=issues&issue=${encodeURIComponent(job.id)}`} onClick={(event) => { if (event.metaKey || event.ctrlKey) return; event.preventDefault(); desk.go({ tab: "issues", issue: job.id }); }}>
                  <Severity impact={job.impact} />
                  <span><b>{job.title}</b><span>{why}</span><small>{plural(job.affected, "page")}. {EFFORT[job.effort]}.</small></span>
                  <ArrowIcon />
                </a>
              </li>
            ))}
          </ol>
          {planned && <p className="small">Order and reasons written by AI from your open issues. <button type="button" className="text-button" onClick={() => setPlan(null)}>Use the standard order</button></p>}
          {open.length > first.length && <button type="button" className="button" onClick={() => desk.go({ tab: "issues", issue: null })}>See all {open.length} issues</button>}
        </section>

        <aside className="overview-side">
          <PageStates desk={desk} />
          <section>
            <h3>What to do next</h3>
            <ol className="steps">
              <li><b>Open an issue</b> to see why it matters and how to fix it.</li>
              <li><b>Make the change</b> on your website and publish it.</li>
              <li><b>Press “Check again”</b> on the issue. We reopen the pages and tell you if it worked.</li>
            </ol>
          </section>
        </aside>
      </div>
      <AskBox desk={desk} />
    </div>
  );
}

/** Where every page stands, as one bar that doubles as a filter. */
function PageStates({ desk }: { desk: Desk }) {
  const { pages, report } = desk.crawl;
  const count = (id: PageFilter) => pages.filter((page) => page.state !== "redirect" && markOf(page) === id).length;
  const states: [PageFilter, string, string][] = [
    ["open", "can appear in search", "can appear in search"],
    ["unlinked", "can appear, but no page links to it", "can appear, but no page links to them"],
    ["barred", "is kept out of search", "are kept out of search"],
  ];
  const rows = states.map(([id, one, many]) => ({ id, count: count(id), label: count(id) === 1 ? one : many })).filter((row) => row.count);
  const broken = count("broken");
  return (
    <section>
      <h3>{plural(report.total, "page")} checked</h3>
      <svg className="state-bar" viewBox={`0 0 ${Math.max(1, report.total)} 1`} preserveAspectRatio="none" aria-hidden="true">
        {rows.map((row, index) => <rect key={row.id} className={`state-${row.id}`} x={rows.slice(0, index).reduce((sum, item) => sum + item.count, 0)} width={row.count} height="1" />)}
      </svg>
      <ul className="state-list">
        {rows.map((row) => (
          <li key={row.id}><button type="button" onClick={() => desk.showPages(row.id)}><i className={`state-${row.id}`} aria-hidden="true" /><span><b>{row.count}</b> {row.label}</span></button></li>
        ))}
      </ul>
      {broken > 0 && <p><button type="button" className="text-button" onClick={() => desk.showPages("broken")}>{plural(broken, "address", "addresses")}</button> your pages link to {broken === 1 ? "doesn’t" : "don’t"} work.</p>}
    </section>
  );
}
