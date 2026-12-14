import { useState } from "react";
import { jobMarkdown } from "../exporters";
import { NetworkMap } from "../NetworkMap";
import { EFFORT, IMPACT, plural } from "../pageFacts";
import { pathOf } from "../sections";
import type { Job, WorkStatus } from "../types";
import { useNarrow } from "../useReplay";
import { CopyButton, DraftBox, draftKey, PageLink, useDrafting, type Desk } from "./desk";

const STATUS: [WorkStatus, string][] = [["open", "Open"], ["done", "Done"], ["wont_do", "Won’t do"]];

export function JobsView({ desk }: { desk: Desk }) {
  const [shown, setShown] = useState<WorkStatus>("open");
  const { jobs } = desk.crawl.report;
  const asked = jobs.find((job) => job.id === desk.route.job);
  const listed = jobs.filter((job) => desk.statusOf(job.id) === shown);
  const active = asked ?? listed[0] ?? null;

  return (
    <div className="jobs-desk">
      <section className="jobs-list" aria-label="Jobs">
        <fieldset className="segments">
          <legend className="visually-hidden">Show jobs that are</legend>
          {STATUS.map(([id, label]) => (
            <label key={id}><input type="radio" name="job-status" checked={shown === id} onChange={() => { setShown(id); desk.go({ job: null }, true); }} />
              <span>{label} {jobs.filter((job) => desk.statusOf(job.id) === id).length}</span></label>
          ))}
        </fieldset>
        {listed.length ? (
          <ol className="job-board">
            {listed.map((job) => (
              <li key={job.id}>
                <button type="button" aria-pressed={job.id === active?.id} onClick={() => desk.go({ job: job.id })}>
                  <span className={`impact impact-${job.impact}`}>{IMPACT[job.impact]}</span>
                  <b>{job.title}</b>
                  <span className="job-count">{plural(job.affected, "page")}</span>
                </button>
              </li>
            ))}
          </ol>
        ) : <p className="none">{shown === "open" ? "Nothing open. Crawl again after your next change to check." : "No jobs marked this way yet."}</p>}
      </section>
      {active && <JobDetail key={active.id} desk={desk} job={active} />}
    </div>
  );
}

function scopeText(job: Job): string | null {
  if (!job.template) return null;
  const { section, affected, total } = job.template;
  if (section === "*") return `It’s on ${affected} of ${total} pages, so the cause is probably the site template. Fix it once there.`;
  return `${affected} of ${total} pages under ${section} share this, so the cause is probably that section’s template. Fix it once there.`;
}

function JobDetail({ desk, job }: { desk: Desk; job: Job }) {
  const { crawl, sections, index } = desk;
  const narrow = useNarrow();
  const lit = new Set(job.items.map((item) => item.url));
  const status = desk.statusOf(job.id);
  const drafting = useDrafting(desk);
  const field = job.draft;
  const draftable = field ? job.items.flatMap((item) => index.pages.get(item.url) ?? []).filter((page) => page.state === "ok") : [];
  const undrafted = field ? draftable.filter((page) => !desk.work.drafts[draftKey(field, page.url)]) : [];
  const scope = scopeText(job);

  return (
    <article className="job-detail">
      <header>
        <h2>{job.title}</h2>
        <p>{IMPACT[job.impact]}{job.impact === "blocking" ? "" : " impact"}. {EFFORT[job.effort]}. {plural(job.affected, "page")}.</p>
      </header>
      <fieldset className="segments">
        <legend className="visually-hidden">Status of this job</legend>
        {STATUS.map(([id, label]) => (
          <label key={id}><input type="radio" name={`status-${job.id}`} checked={status === id} onChange={() => { desk.setStatus(job.id, id); desk.go({ job: job.id }, true); }} /><span>{label}</span></label>
        ))}
      </fieldset>
      {status === "done" && <p className="small" role="status">Crawl again to confirm it. If it’s still there, Changes will say so.</p>}
      <p className="job-reason">{job.reason}</p>
      {!narrow && <div className="mini-map"><NetworkMap compact pages={crawl.pages} startUrl={crawl.start.start_url} sections={sections} lit={lit} minScale={0.3} label={`Pages affected by: ${job.title}`} /></div>}
      <h3>What to change</h3>
      <p>{job.fix}</p>
      {scope && <p className="scope">{scope}</p>}
      {job.snippet && <div className="snippet"><pre>{job.snippet}</pre><CopyButton text={job.snippet}>Copy HTML</CopyButton></div>}

      <div className="pages-head">
        <h3>Where it is</h3>
        <div className="row">
          {field && desk.aiReady && undrafted.length > 0 && (
            <button type="button" className="button button-small" disabled={drafting.busy} onClick={() => void drafting.draft(field, undrafted.slice(0, 24))}>
              {drafting.busy ? "Reading the pages" : `Draft ${plural(Math.min(24, undrafted.length), field)}`}
            </button>
          )}
          <CopyButton text={jobMarkdown(job, desk.work.drafts)}>Copy as a ticket</CopyButton>
        </div>
      </div>
      {drafting.problem && <p className="problem" role="alert">{drafting.problem}</p>}
      <ul className="job-items">
        {job.items.map((item) => {
          const page = index.pages.get(item.url);
          return (
            <li key={item.url}>
              <PageLink desk={desk} url={item.url} />
              <p>{item.detail}</p>
              {item.target && <p className="small">Use {pathOf(item.target)}</p>}
              {item.sources.length > 0 && (
                <div className="sources">
                  <span>Linked from</span>
                  {item.sources.slice(0, 5).map((source) => <span key={source.url}><PageLink desk={desk} url={source.url} />{source.anchor && <> as “{source.anchor}”</>}</span>)}
                  {item.source_total > 5 && <span>and {item.source_total - 5} more</span>}
                </div>
              )}
              {field && page?.state === "ok" && <DraftBox desk={desk} field={field} page={page} evidence={drafting.evidence[draftKey(field, page.url)]} />}
            </li>
          );
        })}
      </ul>
      {job.affected > job.items.length && <p>and {job.affected - job.items.length} more</p>}
    </article>
  );
}
