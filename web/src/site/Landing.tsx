import { hosted } from "./api";
import { Access } from "./Access";
import { useMemo } from "react";
import { AddressForm, type CheckError, type Service, type StartCheck } from "./AddressForm";
import { compareCrawls } from "./compare";
import { EXAMPLE_ID, type ExampleRecording } from "./example";
import { ArrowIcon } from "./icons";
import { Knot, Wordmark } from "./Logo";
import { dateText, EFFORT, headline, plural } from "./pageFacts";
import { HOME, writeRoute, type SiteRoute } from "./route";
import { pathOf } from "./sections";
import type { CrawlSummary, Scope } from "./types";
import { Checks } from "./views/HistoryView";
import { Severity } from "./views/IssueParts";

type Props = {
  service: Service;
  example: ExampleRecording | null;
  exampleError: string;
  history: CrawlSummary[];
  error: CheckError | null;
  /** An address to start from: a check that failed, or one sent by the extension. */
  asked: { url: string; scope: Scope; ready: boolean } | null;
  onStart: StartCheck;
  onOpen: (route: Partial<SiteRoute> & { crawl: string }) => void;
};

export function Landing({ service, example, exampleError, history, error, asked, onStart, onOpen }: Props) {
  const openExample = (route: Omit<Partial<SiteRoute>, "crawl"> = {}) => onOpen({ crawl: EXAMPLE_ID, ...route });
  return (
    <div className="landing">
      <div className="hero">
        <header className="top">
          <a className="wordmark" href="/"><Wordmark /></a>
          <nav aria-label="Main">
            {history.length > 0 && <a href="#your-checks">Your reports</a>}
            <a href={writeRoute({ ...HOME, crawl: EXAMPLE_ID })} onClick={(event) => { event.preventDefault(); openExample(); }}>See an example</a>
            {hosted && <Access service={service} />}
          </nav>
        </header>
        <section className="hero-body" aria-labelledby="hero-title">
          <div className="hero-ask">
            <h1 id="hero-title" tabIndex={-1}>Find what’s wrong with your website, and how to fix it</h1>
            <p>{hosted ? "Check the HTML of one public page. See what needs fixing, why it matters and how to fix it." : "SEO Sensei reads your pages the way a search engine does, then gives you a short list of fixes in plain language."}</p>
            <AddressForm key={asked?.url ?? ""} service={service} initial={asked?.url} initialScope={asked?.scope} ready={asked?.ready ?? false} error={error} onStart={onStart} />
          </div>
          {example ? <Sheet example={example} onOpen={openExample} /> : <p className="sheet sheet-empty" role="status">{exampleError || "Loading the example"}</p>}
        </section>
      </div>

      <main id="main">
        <section className="belt" aria-label="How it works">
          <ol>
            <li><b>Check</b><span>{hosted ? "Sign in and enter a public page address." : "Enter your address. A typical website takes under a minute."}</span></li>
            <li><b>Fix</b><span>Open the top issue. It says what to change, where, and why it matters.</span></li>
            <li><b>Check again</b><span>Check the page again to see whether the fix worked.</span></li>
          </ol>
          <Knot />
        </section>

        {history.length > 0 && <div className="block" id="your-checks"><Checks title="Your reports" items={history.slice(0, 6)} onOpen={(id) => onOpen({ crawl: id })} /></div>}

        {example && <Anatomy example={example} onOpen={openExample} />}

        <section className="block looks-for" aria-labelledby="looks-title">
          <h2 id="looks-title">{hosted ? "What the example covers" : "What it looks for"}</h2>
          <ul>
            <li><b>Pages hidden from search</b><span>Pages that tell Google to stay away, often left over from building the site.</span></li>
            <li><b>Broken links</b><span>Each one with the page it’s on and the words to look for.</span></li>
            <li><b>Titles and descriptions</b><span>Missing, repeated, cut off, with a preview of how each page looks in results.</span></li>
            <li><b>Pages nobody can reach</b><span>In your sitemap, but no link leads there.</span></li>
            <li><b>Near-identical pages</b><span>Pages that compete with each other for the same search.</span></li>
            <li><b>Links worth adding</b><span>Sentences that already mention another page of yours and could link to it.</span></li>
            <li><b>Headings, images and language</b><span>What screen readers and search engines rely on to understand a page.</span></li>
            <li><b>Who may read your site</b><span>Which search engines and AI tools your robots.txt lets in.</span></li>
          </ul>
        </section>

        {example && <Proof example={example} onOpen={openExample} />}

        <section className="block limits" aria-labelledby="limits-title">
          <h2 id="limits-title">What it can’t tell you</h2>
          <p>It doesn’t know where you rank, how much traffic you get or who links to you, and it won’t guess. Google Search Console shows those for free. It only opens public pages, obeys your robots.txt, and reads what your server sends, so text added later by scripts is flagged and not read.</p>
        </section>
      </main>
      <footer className="foot">
        <span>{hosted ? "Reports stay in this browser. Temporary evidence is used for optional AI assistance." : "Your reports are kept in this browser. The server doesn’t store them."}</span>
        {!hosted && <a href="/?access=operator">Operator sign-in</a>}
      </footer>
    </div>
  );
}

/** The top of a real report, as the visitor will see it. */
function Sheet({ example, onOpen }: { example: ExampleRecording; onOpen: (route?: Partial<SiteRoute>) => void }) {
  const { latest } = example;
  return (
    <div className="sheet">
      <p className="sheet-host">Example: {latest.start.host}</p>
      <h2>{headline(latest)}</h2>
      <p>{plural(latest.report.jobs.length, "issue")} found. Start with these:</p>
      <ol>
        {latest.report.jobs.slice(0, 3).map((job) => (
          <li key={job.id}><button type="button" onClick={() => onOpen({ tab: "issues", issue: job.id })}><Severity impact={job.impact} /><span><b>{job.title}</b><small>{plural(job.affected, "page")}. {EFFORT[job.effort]}.</small></span><ArrowIcon /></button></li>
        ))}
      </ol>
      <button type="button" className="button" onClick={() => onOpen()}>Open the full example</button>
    </div>
  );
}

function Anatomy({ example, onOpen }: { example: ExampleRecording; onOpen: (route: Partial<SiteRoute>) => void }) {
  const job = example.latest.report.jobs.find((item) => item.id === "broken_links");
  if (!job) return null;
  const item = job.items[0]!;
  const source = item.sources[0];
  return (
    <section className="block anatomy" aria-labelledby="anatomy-title">
      <div className="anatomy-head">
        <h2 id="anatomy-title">Every issue tells you what to do</h2>
        <p>No scores to decode. This one is from the example report.</p>
        <button type="button" className="text-button" onClick={() => onOpen({ tab: "issues", issue: job.id })}>Open this issue</button>
      </div>
      <dl>
        <div><dt>What’s wrong</dt><dd><b>{job.title}</b>{source && <span>The page {pathOf(source.url)} links to {pathOf(item.url)}, which doesn’t exist.</span>}</dd></div>
        <div><dt>Why it matters</dt><dd>{job.reason}</dd></div>
        <div><dt>How to fix it</dt><dd>{job.fix}</dd></div>
        <div><dt>Did it work?</dt><dd>Publish the change and press “Check again”. We reopen the pages and tell you whether the broken link is gone.</dd></div>
      </dl>
    </section>
  );
}

function Proof({ example, onOpen }: { example: ExampleRecording; onOpen: (route: Partial<SiteRoute>) => void }) {
  const change = useMemo(() => compareCrawls(example.earlier, example.latest), [example]);
  const better = change.jobs.filter((job) => job.after < job.before).slice(0, 3);
  const worse = change.jobs.filter((job) => job.after > job.before && job.impact !== "low").slice(0, 2);
  return (
    <section className="block proof" aria-labelledby="proof-title">
      <div>
        <h2 id="proof-title">See what improved, and what slipped</h2>
        <p>{hosted ? "The example compares two recorded checks." : "Check the whole website again whenever you like."} Each report is compared with the last one, so a fix that didn’t take, or a new problem, can’t hide.</p>
        <button type="button" className="text-button" onClick={() => onOpen({ tab: "history" })}>See the example history</button>
      </div>
      <table className="ledger">
        <thead><tr><th scope="col">Pages affected</th><th scope="col">{dateText(example.earlier.at)}</th><th scope="col">{dateText(example.latest.at)}</th></tr></thead>
        <tbody>
          {[...better, ...worse].map((job) => (
            <tr key={job.id} className={job.after < job.before ? "is-better" : "is-worse"}>
              <th scope="row">{job.title}</th><td>{job.before || "None"}</td><td>{job.after || "Fixed"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
