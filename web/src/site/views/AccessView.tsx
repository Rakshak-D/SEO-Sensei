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
          <h2>Which search engines and AI tools can read your site</h2>
          <p>{start.robots_found
            ? "Worked out from your robots.txt file for every page checked. Blocking an AI training crawler doesn’t affect search. Blocking a search crawler does."
            : "You don’t have a robots.txt file, so all of them may read every page. That’s fine unless there’s something you want to keep out."}</p>
        </div>
        <table className="timetable agents">
          <thead><tr><th scope="col">Visitor</th><th scope="col">Used for</th><th scope="col">Pages it may read</th><th scope="col">Rule that stops it</th></tr></thead>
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
          <p>{barred.length ? "Some of these may be deliberate, like an account page. Check each one is." : "None of the pages checked is blocked, broken or told to stay out."}</p>
        </div>
        <ul className="rows">{barred.map((page) => <li key={page.url}><PageLink desk={desk} url={page.url} /><span><b>{accessText(page)}</b>{page.barrier_detail && <small>{page.barrier_detail}</small>}</span></li>)}</ul>
      </section>

      <section>
        <div className="view-head">
          <h2>{start.sitemap.found ? "Is your sitemap up to date?" : "No sitemap found"}</h2>
          <p>{start.sitemap.found
            ? `${plural(start.sitemap.listed, "address", "addresses")} listed in ${start.sitemap.locations.map(pathOf).join(", ") || "the sitemap"}.`
            : "We looked in robots.txt and at /sitemap.xml. A sitemap helps search engines find pages your links miss."}</p>
        </div>
        {start.sitemap.found && (
          <div className="disagree">
            <PageColumn desk={desk} title="Listed, but nothing links to it" pages={unlinked} none="Every listed page that was read can also be reached by clicking." />
            <PageColumn desk={desk} title="Linked, but not listed" pages={unlisted} none="Every linked page that can appear in search is listed." />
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
