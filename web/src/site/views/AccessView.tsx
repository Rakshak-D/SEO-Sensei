import { accessText, markOf, plural } from "../pageFacts";
import { pathOf } from "../sections";
import type { SitePage } from "../types";
import { PageLink, type Desk } from "./desk";

/** Who may read the site, and where the sitemap and the links disagree. */
export function AccessView({ desk }: { desk: Desk }) {
  const { crawl } = desk;
  const { start, report, pages } = crawl;
  const barred = pages.filter((page) => page.state !== "redirect" && ["barred", "broken"].includes(markOf(page)));
  const open = pages.filter((page) => page.state === "ok" && page.barrier === null);
  const unlinked = open.filter((page) => page.depth === null);
  const unlisted = start.sitemap.found ? open.filter((page) => !page.in_sitemap) : [];

  return (
    <div className="access-desk">
      <section>
        <div className="view-head">
          <h2>Who can read the site</h2>
          <p>{start.robots_found
            ? "Worked out from robots.txt for every address in this crawl. Blocking a training crawler doesn’t affect search, but blocking a search crawler does."
            : "There’s no robots.txt, so every crawler may read every page. That’s fine unless there’s something you want to keep out."}</p>
        </div>
        <table className="timetable agents">
          <thead><tr><th scope="col">Crawler</th><th scope="col">Used for</th><th scope="col">Pages allowed</th><th scope="col">Rule that blocks it</th></tr></thead>
          <tbody>
            {report.agents.map((agent) => (
              <tr key={agent.agent}>
                <th scope="row">{agent.agent}</th>
                <td>{agent.purpose}</td>
                <td className={agent.allowed === 0 ? "is-none" : ""}>{agent.allowed === agent.total ? "All" : agent.allowed === 0 ? "None" : `${agent.allowed} of ${agent.total}`}</td>
                <td>{agent.allowed < agent.total && agent.rule ? <code>{agent.rule}</code> : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <div className="view-head">
          <h2>{barred.length ? `${plural(barred.length, "page")} search engines can’t show` : "Every page can be shown in search"}</h2>
          <p>{barred.length ? "Some of these may be deliberate, like an account page. Check each one is." : "No page in this crawl is blocked, broken or told to stay out."}</p>
        </div>
        <ul className="rows">{barred.map((page) => <li key={page.url}><PageLink desk={desk} url={page.url} /><span><b>{accessText(page)}</b>{page.barrier_detail && <small>{page.barrier_detail}</small>}</span></li>)}</ul>
      </section>

      <section>
        <div className="view-head">
          <h2>{start.sitemap.found ? "Where the sitemap and the links disagree" : "No sitemap found"}</h2>
          <p>{start.sitemap.found
            ? `${plural(start.sitemap.listed, "address", "addresses")} listed in ${start.sitemap.locations.map(pathOf).join(", ") || "the sitemap"}.`
            : "Looked in robots.txt and at /sitemap.xml. A sitemap helps search engines find pages your links miss."}</p>
        </div>
        {start.sitemap.found && (
          <div className="disagree">
            <PageColumn desk={desk} title="Listed, but nothing links to it" pages={unlinked} none="Every listed page that was read can also be reached by clicking." />
            <PageColumn desk={desk} title="Linked, but not listed" pages={unlisted} none="Every linked page that’s open to search is listed." />
          </div>
        )}
      </section>
    </div>
  );
}

function PageColumn({ desk, title, pages, none }: { desk: Desk; title: string; pages: SitePage[]; none: string }) {
  return (
    <div>
      <h3>{title}</h3>
      {pages.length ? <ul className="plain-list">{pages.map((page) => <li key={page.url}><PageLink desk={desk} url={page.url} /></li>)}</ul> : <p>{none}</p>}
    </div>
  );
}
