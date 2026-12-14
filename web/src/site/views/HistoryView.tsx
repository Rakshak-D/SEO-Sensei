import { useEffect, useState, type ReactNode } from "react";
import { compareCrawls } from "../compare";
import { ArrowIcon } from "../icons";
import { dateText, plural } from "../pageFacts";
import { HOME, writeRoute, type SiteRoute } from "../route";
import { pathOf } from "../sections";
import { loadCrawl } from "../store";
import type { Crawl, CrawlSummary, SitePage } from "../types";
import { CheckWholeSite, PageLink, type Desk } from "./desk";

type Props = { desk: Desk; history: CrawlSummary[]; earlierExample: Crawl | null; onRoute: (route: SiteRoute) => void };

/** What improved since an earlier check, then every check kept in this browser. */
export function HistoryView({ desk, history, earlierExample, onRoute }: Props) {
  const { crawl } = desk;
  const page = crawl.start.scope === "page" ? crawl.start.start_url : undefined;
  const mine = crawl.example ? [] : history.filter((item) => item.host === crawl.start.host && item.page === page);
  const others = history.filter((item) => !mine.includes(item));
  const earlier = mine.filter((item) => item.at < crawl.at);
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
  const open = (id: string) => onRoute({ ...HOME, crawl: id });
  return (
    <div className="history-desk">
      {base ? (
        <Improvements desk={desk} base={base} picker={earlier.length > 1 && (
          <label className="picker">Compare with <select value={baseId ?? ""} onChange={(event) => setPicked(event.currentTarget.value)}>{earlier.map((item) => <option key={item.id} value={item.id}>{dateText(item.at, true)}</option>)}</select></label>
        )} />
      ) : baseId ? <p role="status">Opening the earlier check</p> : (
        <section className="reading">
          <h2>Nothing to compare yet</h2>
          <p>This is the first time {page ? "this page" : crawl.start.host} has been checked in this browser. After you’ve made some changes, check again and you’ll see what improved here.</p>
          {!page && <div className="row"><CheckWholeSite desk={desk}>Check the whole website again</CheckWholeSite></div>}
        </section>
      )}
      <Checks title={`Checks of ${page ? "this page" : crawl.start.host}`} items={mine} current={crawl.id} onOpen={open} />
      <Checks title={mine.length ? "Other checks in this browser" : "Checks in this browser"} items={others} current={crawl.id} onOpen={open} />
    </div>
  );
}

export function Checks({ title, items, current, onOpen }: { title: string; items: CrawlSummary[]; current?: string; onOpen: (id: string) => void }) {
  if (!items.length) return null;
  return (
    <section className="checks">
      <h2>{title}</h2>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <a href={writeRoute({ ...HOME, crawl: item.id })} aria-current={item.id === current ? "true" : undefined}
              onClick={(event) => { if (event.metaKey || event.ctrlKey) return; event.preventDefault(); onOpen(item.id); }}>
              <b>{item.page ? `${item.host}${pathOf(item.page)}` : item.host}</b>
              <span>{dateText(item.at, true)}</span>
              <span>{item.page ? "One page" : plural(item.total, "page")}{item.issues !== undefined && `, ${plural(item.issues, "issue")}`}</span>
              {item.id === current ? <small>Open now</small> : <ArrowIcon />}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Improvements({ desk, base, picker }: { desk: Desk; base: Crawl; picker: ReactNode }) {
  const { crawl } = desk;
  const change = compareCrawls(base, crawl, desk.work.statuses);
  const better = change.jobs.filter((job) => job.after < job.before);
  const worse = change.jobs.filter((job) => job.after > job.before);
  const solved = better.filter((job) => !job.after).length;
  const same = !change.jobs.length && !change.added.length && !change.removed.length && !change.retitled.length && !change.opened.length && !change.closed.length;
  const sameDay = dateText(base.at) === dateText(crawl.at);
  const openIssue = (id: string) => desk.go({ tab: "issues", issue: id, page: null });
  const title = same ? "Nothing has changed since the last check"
    : solved ? `${plural(solved, "issue")} fixed${better.length > solved ? ` and ${better.length - solved} improved` : ""} since the last check`
      : better.length ? `${plural(better.length, "issue")} improved since the last check`
        : worse.length ? "No improvements yet, and some new problems" : "Your pages changed, and the issues are the same";
  return (
    <section className="improvements">
      <div className="view-head">
        <h2>{title}</h2>
        <div>
          {picker || <p>{dateText(base.at, sameDay)} compared with {dateText(crawl.at, sameDay)}.</p>}
          {change.partial && <p>One of these checks stopped early, so a page listed as gone may just not have been read.</p>}
        </div>
      </div>
      {change.stillPresent.length > 0 && (
        <div className="still">
          <h3>You marked these as fixed, but they’re still there</h3>
          <ul className="plain-list">{change.stillPresent.map((job) => <li key={job.id}><button type="button" className="text-button" onClick={() => openIssue(job.id)}>{job.title}</button><small>{plural(job.affected, "page")}</small></li>)}</ul>
        </div>
      )}
      {change.jobs.length > 0 && (
        <table className="ledger">
          <thead><tr><th scope="col">Issue</th><th scope="col">Pages before</th><th scope="col">Pages now</th></tr></thead>
          <tbody>{[...better, ...worse, ...change.jobs.filter((job) => job.after === job.before)].map((job) => (
            <tr key={job.id} className={job.after < job.before ? "is-better" : job.after > job.before ? "is-worse" : ""}>
              <th scope="row">{job.after ? <button type="button" className="text-button" onClick={() => openIssue(job.id)}>{job.title}</button> : job.title}
                {job.after > 0 && job.added.length > 0 && job.before > 0 && <small>Newly affected: {job.added.slice(0, 3).map(pathOf).join(", ")}{job.added.length > 3 ? ` and ${job.added.length - 3} more` : ""}</small>}</th>
              <td>{job.before || "None"}</td><td>{job.after || "Fixed"}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <div className="change-columns">
        <PageSet desk={desk} title="Can now appear in search" pages={change.opened} />
        <PageSet desk={desk} title="Can no longer appear in search" pages={change.closed} />
        <PageSet desk={desk} title="New pages" pages={change.added} />
        <PageSet desk={desk} title="No longer found" pages={change.removed} />
      </div>
      {change.retitled.length > 0 && (
        <div>
          <h3>New titles</h3>
          <ul className="rows">{change.retitled.map((item) => <li key={item.url}><PageLink desk={desk} url={item.url} /><span><del>{item.before || "No title"}</del><b>{item.after || "No title"}</b></span></li>)}</ul>
        </div>
      )}
    </section>
  );
}

function PageSet({ desk, title, pages }: { desk: Desk; title: string; pages: SitePage[] }) {
  if (!pages.length) return null;
  return <div><h3>{title}</h3><ul className="plain-list">{pages.slice(0, 30).map((page) => <li key={page.url}><PageLink desk={desk} url={page.url} /></li>)}</ul></div>;
}
