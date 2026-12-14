import { MarkIcon } from "./icons";
import { Wordmark } from "./Logo";
import { accessText, markOf, plural } from "./pageFacts";
import { pathOf } from "./sections";
import type { LiveCrawl } from "./useCrawl";

/** What's happening right now, page by page, with a way out. */
export function LiveView({ live, onStop }: { live: LiveCrawl; onStop: () => void }) {
  const host = live.start?.host ?? new URL(live.url).hostname;
  const read = live.pages.length;
  // The total isn't known until the links run out, so progress is measured against what has been found so far.
  const expected = Math.max(read, Math.min(live.start?.max_pages ?? Infinity, read + live.queued));
  const single = live.scope === "page";
  return (
    <div className="live">
      <header className="top">
        <a className="wordmark" href="/" onClick={(event) => { event.preventDefault(); onStop(); }}><Wordmark /></a>
        <button type="button" className="button" onClick={onStop}>Cancel</button>
      </header>
      <main id="main">
        <h1 tabIndex={-1}>Checking {host}</h1>
        <p role="status">
          {read === 0 ? "Opening the first page" : single ? "Reading the page" : `${plural(read, "page")} read${live.queued ? `, ${live.queued} more found so far` : ". Almost done."}`}
        </p>
        <progress value={read || undefined} max={read ? expected : undefined} aria-label="Progress" />
        <ol className="live-list" aria-label="Pages read">
          {live.pages.slice(-10).reverse().map((page) => (
            <li key={page.url}><MarkIcon mark={markOf(page)} /><b>{page.state === "ok" && page.title ? page.title : pathOf(page.url)}</b><span>{page.state === "ok" && !page.barrier ? pathOf(page.url) : accessText(page)}</span></li>
          ))}
        </ol>
      </main>
    </div>
  );
}
