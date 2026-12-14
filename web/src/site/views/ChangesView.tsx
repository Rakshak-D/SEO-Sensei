import { useEffect, useState } from "react";
import { compareCrawls } from "../compare";
import { dateText, plural } from "../pageFacts";
import { pathOf } from "../sections";
import { loadCrawl } from "../store";
import type { Crawl, CrawlSummary, SitePage } from "../types";
import { PageLink, type Desk } from "./desk";

/** This crawl against an earlier one of the same site. */
export function ChangesView({ desk, history, earlierExample }: { desk: Desk; history: CrawlSummary[]; earlierExample: Crawl | null }) {
  const { crawl } = desk;
  const earlier = crawl.example ? [] : history.filter((item) => item.host === crawl.start.host && item.at < crawl.at);
  const [picked, setPicked] = useState<string | null>(null);
  const baseId = picked ?? earlier[0]?.id ?? null;
  const [loaded, setLoaded] = useState<Crawl | null>(null);

  useEffect(() => {
    if (crawl.example || !baseId) return;
    let active = true;
    loadCrawl(baseId).then((value) => { if (active) setLoaded(value); }, () => undefined);
    return () => { active = false; };
  }, [baseId, crawl.example]);

  const base = crawl.example ? earlierExample : loaded?.id === baseId ? loaded : null;
  if (!base) {
    return (
      <div className="reading">
        {baseId ? <p role="status">Opening the earlier crawl</p> : (
          <>
            <h2>Nothing to compare yet</h2>
            <p>This is the first crawl of {crawl.start.host} in this browser. Fix something, mark the job done, then use “Crawl again” at the top. What changed will be listed here.</p>
          </>
        )}
      </div>
    );
  }

  const change = compareCrawls(base, crawl, desk.work.statuses);
  const same = !change.jobs.length && !change.added.length && !change.removed.length && !change.retitled.length && !change.opened.length && !change.closed.length;
  const before = base.report;
  const after = crawl.report;
  const sameDay = dateText(base.at) === dateText(crawl.at);
  return (
    <div className="changes-desk">
      <div className="view-head">
        <h2>{after.indexable - before.indexable === 0
          ? `${after.indexable} pages open to search, the same as before`
          : `${Math.abs(after.indexable - before.indexable)} ${after.indexable > before.indexable ? "more" : "fewer"} ${Math.abs(after.indexable - before.indexable) === 1 ? "page" : "pages"} open to search`}</h2>
        <div>
          {earlier.length > 1 ? (
            <label className="picker">Compare with <select value={baseId ?? ""} onChange={(event) => setPicked(event.currentTarget.value)}>{earlier.map((item) => <option key={item.id} value={item.id}>{dateText(item.at, true)}</option>)}</select></label>
          ) : <p>{dateText(base.at, sameDay)} compared with {dateText(crawl.at, sameDay)}.</p>}
          {change.partial && <p>One of these crawls stopped early, so a page listed as gone may just not have been read.</p>}
        </div>
      </div>
      {change.stillPresent.length > 0 && (
        <section className="still">
          <h3>Marked done, but still there</h3>
          <ul className="plain-list">{change.stillPresent.map((job) => (
            <li key={job.id}><button type="button" className="text-button" onClick={() => desk.go({ tab: "jobs", job: job.id })}>{job.title}</button><small>{plural(job.affected, "page")} in this crawl</small></li>
          ))}</ul>
        </section>
      )}
      {same && <p>Nothing the crawler checks has changed between these two crawls.</p>}
      {change.jobs.length > 0 && (
        <table className="ledger">
          <thead><tr><th scope="col">Job</th><th scope="col">Before</th><th scope="col">Now</th></tr></thead>
          <tbody>{change.jobs.map((job) => (
            <tr key={job.id} className={job.after < job.before ? "is-better" : job.after > job.before ? "is-worse" : ""}>
              <th scope="row">{job.after ? <button type="button" className="text-button" onClick={() => desk.go({ tab: "jobs", job: job.id })}>{job.title}</button> : job.title}
                {job.after > 0 && job.added.length > 0 && job.before > 0 && <small>Newly affected: {job.added.slice(0, 3).map(pathOf).join(", ")}{job.added.length > 3 ? ` and ${job.added.length - 3} more` : ""}</small>}</th>
              <td>{job.before || "None"}</td><td>{job.after || "Fixed"}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <div className="change-columns">
        <PageSet desk={desk} title="Opened to search" pages={change.opened} />
        <PageSet desk={desk} title="Closed to search" pages={change.closed} />
        <PageSet desk={desk} title="New pages" pages={change.added} />
        <PageSet desk={desk} title="No longer found" pages={change.removed} />
      </div>
      {change.retitled.length > 0 && (
        <section>
          <h3>New titles</h3>
          <ul className="rows">{change.retitled.map((item) => <li key={item.url}><PageLink desk={desk} url={item.url} /><span><del>{item.before || "No title"}</del><b>{item.after || "No title"}</b></span></li>)}</ul>
        </section>
      )}
    </div>
  );
}

function PageSet({ desk, title, pages }: { desk: Desk; title: string; pages: SitePage[] }) {
  if (!pages.length) return null;
  return <section><h3>{title}</h3><ul className="plain-list">{pages.slice(0, 30).map((page) => <li key={page.url}><PageLink desk={desk} url={page.url} /></li>)}</ul></section>;
}
