import { CloseIcon, ExternalIcon, MarkIcon } from "../icons";
import { clickRoute } from "../mapLayout";
import { accessText, clicksText, EFFORT, IMPACT, markOf, plural } from "../pageFacts";
import { pageName, pathOf } from "../sections";
import type { SitePage } from "../types";
import { CopyButton, DraftBox, draftKey, PageLink, useDrafting, type Desk, type DraftField } from "./desk";

const preview = (value: string | null | undefined, limit: number) => {
  const text = (value ?? "").trim();
  return Array.from(text).length > limit ? `${Array.from(text).slice(0, limit).join("").replace(/\s+\S*$/, "")} …` : text;
};

/** Everything the crawler learned about one page. */
export function Dossier({ desk, page, onClose }: { desk: Desk; page: SitePage; onClose: () => void }) {
  const { index, crawl } = desk;
  const position = index.positions.get(page.url);
  const incoming = index.incoming.get(page.url) ?? [];
  const copyLinks = incoming.filter((link) => !link.navigation);
  const outgoing = [...new Map(page.links.filter((link) => link.url !== page.url).map((link) => [link.url, link])).values()];
  const route = page.depth === null ? [] : clickRoute(index.pages, page.url);
  const jobs = crawl.report.jobs.filter((job) => job.items.some((item) => item.url === page.url) && !job.id.includes(":"));
  const drafting = useDrafting(desk);
  const drafts = desk.work.drafts;
  const title = drafts[draftKey("title", page.url)] || page.title;
  const description = drafts[draftKey("description", page.url)] || page.description;
  const isPage = page.state === "ok";

  return (
    <aside className="side dossier" aria-label={`Report for ${pathOf(page.url)}`}>
      <div className="dossier-head">
        <div>
          <h2>{page.url === crawl.start.start_url ? "Start page" : pageName(page.url, `${page.title ?? ""} ${page.h1[0] ?? ""}`)}</h2>
          <a href={page.url} target="_blank" rel="noreferrer">{pathOf(page.url)} <ExternalIcon /><span className="visually-hidden">(opens the live page)</span></a>
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close page report"><CloseIcon /></button>
      </div>
      <p className={`access access-${markOf(page)}`}><MarkIcon mark={markOf(page)} /><b>{accessText(page)}</b></p>
      {page.barrier_detail && <p className="small">{page.barrier_detail}</p>}
      {page.needs_javascript && <p className="small">The HTML looks empty without scripts, so some findings here may be wrong.</p>}

      <dl className="facts">
        <div><dt>From start</dt><dd>{clicksText(page.depth)}</dd></div>
        <div><dt>Linked from</dt><dd>{plural(incoming.length, "page")}</dd></div>
        {isPage && <div><dt>Words</dt><dd>{page.word_count.toLocaleString("en")}</dd></div>}
        {isPage && position && <div><dt>Link weight</dt><dd>{position.link_share.toFixed(1)}%</dd></div>}
      </dl>

      {route.length > 1 && (
        <section>
          <h3>Clicks that lead here</h3>
          <ol className="stops">{route.map((url) => <li key={url}><PageLink desk={desk} url={url} /></li>)}</ol>
        </section>
      )}

      {jobs.length > 0 && (
        <section>
          <h3>Part of these jobs</h3>
          <ul className="plain-list">
            {jobs.map((job) => (
              <li key={job.id}><button type="button" className="text-button" onClick={() => desk.go({ tab: "jobs", job: job.id, page: null })}>{job.title}</button>
                <small>{job.items.find((item) => item.url === page.url)?.detail}</small></li>
            ))}
          </ul>
        </section>
      )}

      {isPage && (
        <section>
          <h3>In search results</h3>
          <div className="result">
            <span>{page.url.replace(/^https?:\/\//, "").replace(/\/$/, "").replaceAll("/", " › ")}</span>
            <b>{preview(title, 62) || "No title"}</b>
            <p>{preview(description, 158) || "No description. Search engines will pick a passage from the page."}</p>
          </div>
          <p className="small">An approximation. Search engines often rewrite both lines.</p>
          {(["title", "description"] as DraftField[]).map((field) => (
            <DraftBox key={field} desk={desk} field={field} page={page} evidence={drafting.evidence[draftKey(field, page.url)]} />
          ))}
          {desk.aiReady && (
            <div className="row">
              <button type="button" className="button button-small" disabled={drafting.busy} onClick={() => void drafting.draft("title", [page])}>Draft title</button>
              <button type="button" className="button button-small" disabled={drafting.busy} onClick={() => void drafting.draft("description", [page])}>Draft description</button>
              {drafting.busy && <span role="status">Reading the page</span>}
            </div>
          )}
          {drafting.problem && <p className="problem" role="alert">{drafting.problem}</p>}
        </section>
      )}

      {page.checks.length > 0 && (
        <section>
          <h3>{plural(page.checks.length, "finding")} on this page</h3>
          {page.checks.map((check) => (
            <details key={check.id} className="check">
              <summary><b>{check.title}</b><small>{IMPACT[check.impact]}. {EFFORT[check.effort]}.</small></summary>
              <p>{check.evidence}</p>
              <p>{check.recommendation}</p>
              {check.snippet && <><pre>{check.snippet}</pre><CopyButton text={check.snippet}>Copy HTML</CopyButton></>}
            </details>
          ))}
        </section>
      )}
      {isPage && page.checks.length === 0 && <p>Nothing to fix on the page itself. It passed {plural(page.checks_passed, "check")}.</p>}

      {(page.h1.length > 0 || page.h2.length > 0) && (
        <section>
          <h3>Headings</h3>
          <ol className="outline">{page.h1.map((text, i) => <li key={`1${i}`} className="is-h1">{text || "Empty H1"}</li>)}{page.h2.slice(0, 14).map((text, i) => <li key={`2${i}`}>{text}</li>)}</ol>
        </section>
      )}

      {isPage && (
        <section>
          <h3>When shared</h3>
          {page.social.title || page.social.description ? (
            <div className="result"><b>{page.social.title}</b><p>{page.social.description}</p>{page.social.image && <span>{page.social.image}</span>}</div>
          ) : <p>No sharing details. Links to this page will show whatever the app guesses.</p>}
        </section>
      )}

      <LinkList desk={desk} title={`${plural(copyLinks.length, "page")} link here from their copy`} links={copyLinks} />
      <LinkList desk={desk} title={`${plural(outgoing.length, "page")} linked from here`} links={outgoing} />
    </aside>
  );
}

function LinkList({ desk, title, links }: { desk: Desk; title: string; links: { url: string; anchor: string }[] }) {
  if (!links.length) return null;
  return (
    <details className="check">
      <summary><b>{title}</b></summary>
      <ul className="plain-list">{links.slice(0, 60).map((link) => <li key={link.url}><PageLink desk={desk} url={link.url} /><small>{link.anchor ? `“${link.anchor}”` : "No link text"}</small></li>)}</ul>
    </details>
  );
}
