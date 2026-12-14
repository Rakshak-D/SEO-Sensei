import { useMemo, useState } from "react";
import { SortIcon, MarkIcon, type Mark } from "../icons";
import { accessText, clicksText, markOf, plural } from "../pageFacts";
import { pathOf } from "../sections";
import type { SitePage } from "../types";
import type { Desk } from "./desk";
import { Dossier } from "./Dossier";

type Column = "path" | "depth" | "inlinks" | "weight" | "words" | "findings";
const COLUMNS: [Column, string][] = [["path", "Page"], ["depth", "From start"], ["inlinks", "Linked from"], ["weight", "Link weight"], ["words", "Words"], ["findings", "Findings"]];
const MARKS: [Mark | "redirect" | "all", string][] = [["all", "Any access"], ["open", "Open"], ["barred", "Kept out of search"], ["broken", "Broken"], ["unlinked", "Not linked"], ["redirect", "Redirects"]];

export function PagesView({ desk }: { desk: Desk }) {
  const { crawl, index, sections } = desk;
  const [query, setQuery] = useState("");
  const [section, setSection] = useState("all");
  const [access, setAccess] = useState<(typeof MARKS)[number][0]>("all");
  const [sort, setSort] = useState<{ by: Column; down: boolean }>({ by: "depth", down: false });
  const selected = desk.route.page ? index.pages.get(desk.route.page) : undefined;

  const rows = useMemo(() => {
    const value = (page: SitePage): string | number => {
      const position = index.positions.get(page.url);
      switch (sort.by) {
        case "path": return pathOf(page.url);
        case "depth": return page.depth ?? 99;
        case "inlinks": return position?.inlinks ?? 0;
        case "weight": return position?.link_share ?? 0;
        case "words": return page.word_count;
        case "findings": return page.checks.length;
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
  }, [crawl, index, sections, query, section, access, sort]);

  return (
    <div className={selected ? "split" : "split is-single"}>
      <section aria-label="Pages">
        <div className="filters">
          <label>Find a page<input type="search" value={query} placeholder="Path, title or heading" onChange={(event) => setQuery(event.currentTarget.value)} /></label>
          <label>Section<select value={section} onChange={(event) => setSection(event.currentTarget.value)}>
            <option value="all">All sections</option>{sections.order.map((id) => <option key={id} value={id}>{sections.label(id)}</option>)}
          </select></label>
          <label>Search access<select value={access} onChange={(event) => setAccess(event.currentTarget.value as typeof access)}>
            {MARKS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select></label>
          <p role="status">{plural(rows.length, "page")}</p>
        </div>
        <div className="table-scroll">
          <table className="timetable">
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
                const position = index.positions.get(page.url);
                const isPage = page.state === "ok";
                return (
                  <tr key={page.url} className={page.url === selected?.url ? "is-selected" : undefined}>
                    <th scope="row">
                      <button type="button" onClick={() => desk.go({ page: page.url === selected?.url ? null : page.url }, Boolean(selected))}>
                        {page.state === "redirect" ? <span className="mark-icon" /> : <MarkIcon mark={markOf(page)} />}
                        <span><b>{pathOf(page.url)}</b><small>{isPage && !page.barrier ? page.title || "No title" : page.state === "redirect" ? `Redirects to ${pathOf(page.redirect_to ?? "")}` : accessText(page)}</small></span>
                      </button>
                    </th>
                    <td>{clicksText(page.depth)}</td>
                    <td>{position?.inlinks ?? 0}</td>
                    <td>{isPage && position ? `${position.link_share.toFixed(1)}%` : ""}</td>
                    <td>{isPage ? page.word_count.toLocaleString("en") : ""}</td>
                    <td>{isPage ? page.checks.length : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!rows.length && <p className="none">No page matches. <button type="button" className="text-button" onClick={() => { setQuery(""); setSection("all"); setAccess("all"); }}>Clear the filters</button></p>}
      </section>
      {selected && <Dossier key={selected.url} desk={desk} page={selected} onClose={() => desk.go({ page: null })} />}
    </div>
  );
}
