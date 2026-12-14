import { linkKey } from "../exporters";
import { plural } from "../pageFacts";
import { pageName, pathOf } from "../sections";
import type { Opportunity } from "../types";
import { CopyButton, PageLink, type Desk } from "./desk";

const escapeHtml = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** Sentences that already name another page, grouped by the page they could point to. */
export function LinksView({ desk }: { desk: Desk }) {
  const { opportunities } = desk.crawl.report;
  const groups = new Map<string, Opportunity[]>();
  for (const item of opportunities) groups.set(item.target, [...(groups.get(item.target) ?? []), item]);

  if (!opportunities.length) {
    return (
      <div className="reading">
        <h2>No missed links found</h2>
        <p>No sentence in the pages read names another page without linking to it. Pages with one-word or very common names are skipped, because most of those matches would be noise.</p>
      </div>
    );
  }
  const done = opportunities.filter((item) => desk.statusOf(linkKey(item)) !== "open").length;
  return (
    <div className="links-desk">
      <div className="view-head">
        <h2>{plural(opportunities.length, "sentence")} could link to another of your pages</h2>
        <p>Each one already names the page. Link the underlined words, and skip any where a link wouldn’t help the reader.{done > 0 && ` ${done} dealt with.`}</p>
      </div>
      {[...groups].map(([target, items]) => {
        const page = desk.index.pages.get(target);
        return (
          <section key={target} className="link-group" data-line={desk.sections.tone(desk.sections.of(target))}>
            <header>
              <h3>{pageName(target, `${page?.title ?? ""} ${page?.h1[0] ?? ""}`)}</h3>
              <PageLink desk={desk} url={target} />
              <p className="small">{plural(items[0]!.target_inlinks, "page")} {items[0]!.target_inlinks === 1 ? "links" : "link"} here now</p>
            </header>
            <ul>
              {items.map((item) => {
                const key = linkKey(item);
                const status = desk.statusOf(key);
                return (
                  <li key={key} className={status === "open" ? "" : "is-settled"}>
                    <p>{item.before}<mark>{item.phrase}</mark>{item.after}</p>
                    <div className="row">
                      <span className="small">On</span><PageLink desk={desk} url={item.source} />
                      <CopyButton text={`<a href="${escapeHtml(pathOf(item.target))}">${escapeHtml(item.phrase)}</a>`}>Copy link HTML</CopyButton>
                      {status === "open" ? (
                        <>
                          <button type="button" className="text-button" onClick={() => desk.setStatus(key, "done")}>Added</button>
                          <button type="button" className="text-button" onClick={() => desk.setStatus(key, "wont_do")}>Skip</button>
                        </>
                      ) : <button type="button" className="text-button" onClick={() => desk.setStatus(key, "open")}>{status === "done" ? "Added. Undo" : "Skipped. Undo"}</button>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
