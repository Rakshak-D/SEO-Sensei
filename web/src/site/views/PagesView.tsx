import { useMemo, useState } from "react";
import { SortIcon, MarkIcon } from "../icons";
import { accessText, clicksText, markOf, plural } from "../pageFacts";
import type { PageView } from "../route";
import { pathOf } from "../sections";
import type { SitePage } from "../types";
import { AccessView } from "./AccessView";
import type { Desk, PageFilter } from "./desk";
import { MapView } from "./MapView";
import { PageReport } from "./PageReport";

type Column = "path" | "issues" | "depth" | "inlinks" | "words";
const COLUMNS: [Column, string][] = [["path", "Page"], ["issues", "Issues"], ["depth", "Clicks from home"], ["inlinks", "Pages linking here"], ["words", "Words"]];
const MARKS: [PageFilter, string][] = [["all", "All pages"], ["open", "Can appear in search"], ["barred", "Kept out of search"], ["broken", "Broken"], ["unlinked", "No links to them"], ["redirect", "Forward elsewhere"]];
const VIEWS: [PageView, string][] = [["list", "List"], ["map", "Site map"], ["access", "Search engine access"]];

export function PagesView({ desk }: { desk: Desk }) {
  const { route } = desk;
  const selected = route.page ? desk.index.pages.get(route.page) : undefined;
  if (selected) return <PageReport key={selected.url} desk={desk} page={selected} />;
  return (
    <>
      <fieldset className="segments page-views">
        <legend className="visually-hidden">How to show the pages</legend>
        {VIEWS.map(([id, label]) => (
          <label key={id}><input type="radio" name="page-view" checked={route.view === id} onChange={() => desk.go({ view: id }, true)} /><span>{label}</span></label>
        ))}
      </fieldset>
      {route.view === "list" && <PageList desk={desk} />}
      {route.view === "map" && <MapView desk={desk} />}
      {route.view === "access" && <AccessView desk={desk} />}
    </>
  );
}

/** Broken and forwarding addresses are listed too, but they aren’t pages. */
function countText(rows: SitePage[]): string {
  const pages = rows.filter((page) => page.state === "ok" || page.state === "blocked").length;
  const other = rows.length - pages;
  return [pages || !other ? plural(pages, "page") : "", other ? `${plural(other, "address", "addresses")} with no page` : ""].filter(Boolean).join(" and ");
}

function PageList({ desk }: { desk: Desk }) {
  const { crawl, index, sections } = desk;
  const [query, setQuery] = useState("");
  const [section, setSection] = useState("all");
  const access = desk.pageFilter;
  const [sort, setSort] = useState<{ by: Column; down: boolean }>({ by: "issues", down: true });
  const issues = useMemo(() => {
    const counts = new Map<string, number>();
    for (const job of crawl.report.jobs) for (const item of job.items) counts.set(item.url, (counts.get(item.url) ?? 0) + 1);
    return counts;
  }, [crawl]);

  const rows = useMemo(() => {
    const value = (page: SitePage): string | number => {
      switch (sort.by) {
        case "path": return pathOf(page.url);
        case "issues": return issues.get(page.url) ?? 0;
        case "depth": return page.depth ?? 99;
        case "inlinks": return index.positions.get(page.url)?.inlinks ?? 0;
        case "words": return page.word_count;
      }
    };
    const needle = query.trim().toLowerCase();
    return crawl.pages
      .filter((page) => !needle || `${pathOf(page.url)} ${page.title ?? ""} ${page.h1.join(" ")}`.toLowerCase().includes(needle))
      .filter((page) => section === "all" || sections.of(page.url) === section)
      .filter((page) => access === "all" || (page.state === "redirect" ? "redirect" : markOf(page)) === access)
      .sort((a, b) => {
        const left = value(a);
        const right = value(b);
        const order = typeof left === "string" ? left.localeCompare(String(right)) : left - Number(right);
        return (sort.down ? -order : order) || pathOf(a.url).localeCompare(pathOf(b.url));
      });
  }, [crawl, index, sections, issues, query, section, access, sort]);

  return (
    <section aria-label="Pages">
      <div className="filters">
        <label>Find a page<input type="search" value={query} placeholder="Address, title or heading" onChange={(event) => setQuery(event.currentTarget.value)} /></label>
        <label>Show<select value={access} onChange={(event) => desk.showPages(event.currentTarget.value as PageFilter)}>
          {MARKS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select></label>
        {sections.order.length > 1 && (
          <label>Website section<select value={section} onChange={(event) => setSection(event.currentTarget.value)}>
            <option value="all">All sections</option>{sections.order.map((id) => <option key={id} value={id}>{sections.label(id)}</option>)}
          </select></label>
        )}
        <p role="status">{countText(rows)}</p>
      </div>
      <table className="page-table">
        <thead><tr>
          {COLUMNS.map(([id, label]) => (
            <th key={id} scope="col" aria-sort={sort.by === id ? (sort.down ? "descending" : "ascending") : "none"}>
              <button type="button" onClick={() => setSort((old) => ({ by: id, down: old.by === id ? !old.down : !["path", "depth"].includes(id) }))}>
                {label}{sort.by === id && <SortIcon down={sort.down} />}
              </button>
            </th>
          ))}
        </tr></thead>
        <tbody>
          {rows.map((page) => {
            const isPage = page.state === "ok";
            const count = issues.get(page.url) ?? 0;
            return (
              <tr key={page.url}>
                <th scope="row">
                  <button type="button" onClick={() => desk.go({ page: page.url })}>
                    {page.state === "redirect" ? <span className="mark-icon" /> : <MarkIcon mark={markOf(page)} />}
                    <span>
                      <b>{isPage && page.title ? page.title : pathOf(page.url)}</b>
                      <small>{page.state === "redirect" ? `Forwards to ${pathOf(page.redirect_to ?? "")}` : markOf(page) === "open" ? pathOf(page.url) : `${pathOf(page.url)}. ${accessText(page)}`}</small>
                    </span>
                  </button>
                </th>
                <td className={count ? "has-issues" : undefined}>{count || "None"}</td>
                <td>{clicksText(page.depth)}</td>
                <td>{index.positions.get(page.url)?.inlinks ?? 0}</td>
                <td>{isPage ? page.word_count.toLocaleString("en") : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!rows.length && <p className="none">No page matches. <button type="button" className="text-button" onClick={() => { setQuery(""); setSection("all"); desk.showPages("all"); }}>Clear the filters</button></p>}
    </section>
  );
}
