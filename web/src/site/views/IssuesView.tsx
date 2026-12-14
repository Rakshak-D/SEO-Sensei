import { useState } from "react";
import { jobMarkdown } from "../exporters";
import { BackIcon } from "../icons";
import { EFFORT, IMPACT_MEANS, plural, scopeText } from "../pageFacts";
import { judge, OUTCOME_LABEL } from "../recheck";
import type { Impact, Job, WorkStatus } from "../types";
import { CopyButton, DraftBox, draftKey, PageLink, useDrafting, type Desk } from "./desk";
import { FixHelp, ItemFacts, Severity, Snippet, VerifyFix } from "./IssueParts";

const STATUS: [WorkStatus, string][] = [["open", "To fix"], ["done", "Fixed"], ["wont_do", "Ignored"]];
const GROUPS: [string, Impact[]][] = [["Fix these first", ["blocking", "high"]], ["Worth fixing", ["medium"]], ["Minor", ["low"]]];
const FIRST = 6;

export function IssuesView({ desk }: { desk: Desk }) {
  const { jobs } = desk.crawl.report;
  const asked = jobs.find((job) => job.id === desk.route.issue);
  const [shown, setShown] = useState<WorkStatus>(asked ? desk.statusOf(asked.id) : "open");
  const listed = jobs.filter((job) => desk.statusOf(job.id) === shown);
  const active = asked ?? listed[0] ?? null;
  const count = (status: WorkStatus) => jobs.filter((job) => desk.statusOf(job.id) === status).length;

  return (
    <div className={asked ? "issues-desk has-choice" : "issues-desk"}>
      <section className="issues-list" aria-label="Issues">
        <fieldset className="segments">
          <legend className="visually-hidden">Show issues that are</legend>
          {STATUS.map(([id, label]) => (
            <label key={id}><input type="radio" name="issue-status" checked={shown === id} onChange={() => { setShown(id); desk.go({ issue: null }, true); }} />
              <span>{label} {count(id)}</span></label>
          ))}
        </fieldset>
        {GROUPS.map(([title, impacts]) => {
          const group = listed.filter((job) => impacts.includes(job.impact));
          if (!group.length) return null;
          return (
            <div key={title} className="issue-group">
              <h2>{title}</h2>
              <ol>
                {group.map((job) => (
                  <li key={job.id}>
                    <button type="button" aria-current={job.id === active?.id ? "true" : undefined} onClick={() => desk.go({ issue: job.id })}>
                      <b>{job.title}</b>
                      <span>{plural(job.affected, "page")}. {EFFORT[job.effort]}.</span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          );
        })}
        {!listed.length && <p className="none">{shown === "open" ? "Nothing left to fix. Check the website again after your next change." : shown === "done" ? "Nothing marked as fixed yet." : "You haven’t ignored anything."}</p>}
      </section>
      {active && <IssueDetail key={active.id} desk={desk} job={active} />}
    </div>
  );
}

function IssueDetail({ desk, job }: { desk: Desk; job: Job }) {
  const [all, setAll] = useState(false);
  const status = desk.statusOf(job.id);
  const drafting = useDrafting(desk);
  const { outcomes } = judge(job, desk.crawl, desk.fresh);
  const field = job.draft;
  const writable = field ? job.items.flatMap((item) => desk.index.pages.get(item.url) ?? []).filter((page) => page.state === "ok") : [];
  const unwritten = field ? writable.filter((page) => !desk.work.drafts[draftKey(field, page.url)]) : [];
  const scope = scopeText(job);
  const items = all ? job.items : job.items.slice(0, FIRST);
  const keep = (next: WorkStatus) => { desk.setStatus(job.id, next); desk.go({ issue: job.id }, true); };

  return (
    <article className="issue">
      <button type="button" className="text-button issue-back" onClick={() => desk.go({ issue: null })}><BackIcon />All issues</button>
      <header>
        <h2>{job.title}</h2>
        <p className="issue-meta"><Severity impact={job.impact} /><span>{IMPACT_MEANS[job.impact]}</span><span>{EFFORT[job.effort]}.</span></p>
        {status !== "open" && <p className="issue-state" role="status">{status === "done" ? "You marked this as fixed." : "You’re ignoring this."} <button type="button" className="text-button" onClick={() => keep("open")}>Put it back</button></p>}
      </header>

      <section>
        <h3>Why it matters</h3>
        <p>{job.reason}</p>
      </section>

      <section>
        <h3>How to fix it</h3>
        <p>{job.fix}</p>
        {scope && <p className="tip">{scope}</p>}
        {job.snippet && <Snippet code={job.snippet} />}
        <FixHelp desk={desk} job={job} />
      </section>

      <section>
        <div className="section-head">
          <h3>{plural(job.affected, "page")} affected</h3>
          <div className="row">
            {field && desk.aiReady && unwritten.length > 0 && (
              <button type="button" className="button button-small" disabled={drafting.busy} onClick={() => void drafting.draft(field, unwritten.slice(0, 24))}>
                {drafting.busy ? "Reading the pages" : `Write ${unwritten.length === 1 ? `a ${field}` : `${Math.min(24, unwritten.length)} ${field}s`} for me`}
              </button>
            )}
            <CopyButton text={jobMarkdown(job, desk.work.drafts)}>Copy for a developer</CopyButton>
          </div>
        </div>
        {drafting.problem && <p className="problem" role="alert">{drafting.problem}</p>}
        <ul className="issue-items">
          {items.map((item) => {
            const page = desk.index.pages.get(item.url);
            const outcome = outcomes.get(item.url) ?? "unknown";
            return (
              <li key={item.url}>
                <div className="item-head"><PageLink desk={desk} url={item.url} />{outcome !== "unknown" && <span className={`outcome is-${outcome}`}>{OUTCOME_LABEL[outcome]}</span>}</div>
                <ItemFacts desk={desk} job={job} item={item} />
                {field && page?.state === "ok" && <DraftBox desk={desk} field={field} page={page} evidence={drafting.evidence[draftKey(field, page.url)]} />}
              </li>
            );
          })}
        </ul>
        {!all && job.items.length > FIRST && <button type="button" className="text-button" onClick={() => setAll(true)}>Show all {job.items.length}</button>}
        {(all || job.items.length <= FIRST) && job.affected > job.items.length && <p className="small">and {job.affected - job.items.length} more</p>}
      </section>

      <section className="issue-verify">
        <h3>Check that it worked</h3>
        {job.verify && <p>{job.verify}</p>}
        <VerifyFix desk={desk} job={job} />
        {status === "open" && (
          <div className="row">
            <button type="button" className="text-button" onClick={() => keep("done")}>Mark as fixed</button>
            <button type="button" className="text-button" onClick={() => keep("wont_do")}>Ignore this issue</button>
          </div>
        )}
      </section>
    </article>
  );
}
