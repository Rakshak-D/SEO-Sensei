import { useEffect, useMemo, useState } from "react";
import { AddressForm, type Service } from "./AddressForm";
import { compareCrawls } from "./compare";
import { EXAMPLE_ID, loadExampleAi, type ExampleAi, type ExampleRecording } from "./example";
import { ArrowIcon, MarkIcon } from "./icons";
import { LineStrips, NetworkMap } from "./NetworkMap";
import { accessText, clicksText, dateText, EFFORT, IMPACT, markOf, plural } from "./pageFacts";
import type { SiteRoute } from "./route";
import { indexSections, pathOf } from "./sections";
import type { CrawlSummary } from "./types";
import { useNarrow, useReplay } from "./useReplay";

type Props = {
  service: Service;
  example: ExampleRecording | null;
  exampleError: string;
  history: CrawlSummary[];
  error: { message: string; suggestedUrl: string | null } | null;
  lastUrl: string;
  onStart: (url: string, token: string | null) => void;
  onOpen: (route: Partial<SiteRoute> & { crawl: string }) => void;
};

const NO_PAGES: never[] = [];

export function Landing({ service, example, exampleError, history, error, lastUrl, onStart, onOpen }: Props) {
  const narrow = useNarrow();
  const pages = example?.latest.pages ?? NO_PAGES;
  const startUrl = example?.latest.start.start_url ?? "";
  const sections = useMemo(() => indexSections(pages, startUrl), [pages, startUrl]);
  const replay = useReplay(pages);
  const [picked, setPicked] = useState<string | null>(null);
  const pickedPage = pages.find((page) => page.url === picked) ?? null;
  const reading = replay.current;

  return (
    <div className="landing">
      <header className="top">
        <a className="wordmark" href="/">SEO Sensei</a>
        <nav aria-label="Main">
          {history.length > 0 && <a href="#your-crawls">Your crawls</a>}
          <a href={`/?crawl=${EXAMPLE_ID}`} onClick={(event) => { event.preventDefault(); onOpen({ crawl: EXAMPLE_ID }); }}>Open the example</a>
        </nav>
      </header>
      <main id="main">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-words">
            <h1 id="hero-title" tabIndex={-1}>Follow the crawler through your site</h1>
            <div className="hero-ask">
              <p>Enter an address. SEO Sensei walks the links from there, draws what it finds and shows which pages search engines can’t reach, can’t index or can’t tell apart.</p>
              <AddressForm key={lastUrl} service={service} initial={lastUrl} error={error} onStart={onStart} />
            </div>
          </div>
          <div className="hero-map">
            {example ? (
              <>
                {narrow ? (
                  <LineStrips limit={4} pages={pages} sections={sections} startUrl={startUrl} reached={replay.reached} selected={picked} onSelect={setPicked} />
                ) : (
                  <NetworkMap pages={pages} startUrl={startUrl} sections={sections} reached={replay.reached} current={reading?.url ?? null}
                    selected={replay.done ? picked : null} onSelect={(url) => { replay.finish(); setPicked(url); }} wide maxScale={1.3} minScale={0.72}
                    label="Map of Saltmarsh Ferries, a fictional example site" />
                )}
                <div className="hero-strip">
                  <p className="hero-strip-main">
                    {pickedPage ? (
                      <><MarkIcon mark={markOf(pickedPage)} /><b>{pathOf(pickedPage.url)}</b><span>{clicksText(pickedPage.depth)}. {accessText(pickedPage)}.</span></>
                    ) : replay.done ? (
                      <><b>{example.latest.report.verdict}</b><span>Pick a station to see the clicks that lead to it.</span></>
                    ) : (
                      <><b>{plural(replay.count, "page")} read</b><span>{reading ? pathOf(reading.url) : "Opening the start page"}</span></>
                    )}
                  </p>
                  <button type="button" className="button" onClick={() => onOpen({ crawl: EXAMPLE_ID, page: picked })}>
                    {pickedPage ? "Open this page’s report" : "Explore this crawl"}<ArrowIcon />
                  </button>
                </div>
                <p className="hero-notice">Saltmarsh Ferries is a fictional site, crawled by the real engine. Each line is a section, each station a page, each band one more click from the start.</p>
              </>
            ) : (
              <p className="hero-loading" role="status">{exampleError || "Loading the example crawl"}</p>
            )}
          </div>
        </section>

        {history.length > 0 && (
          <section className="block your-crawls" id="your-crawls" aria-labelledby="yours-title">
            <h2 id="yours-title">Your crawls</h2>
            <ul>
              {history.slice(0, 6).map((item) => (
                <li key={item.id}>
                  <a href={`/?crawl=${item.id}`} onClick={(event) => { event.preventDefault(); onOpen({ crawl: item.id }); }}>
                    <b>{item.host}</b><span>{dateText(item.at, true)}</span><span>{item.indexable} of {item.total} pages open</span><ArrowIcon />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        {example && <Jobs example={example} narrow={narrow} onOpen={onOpen} />}
        {example && <Sentences example={example} onOpen={onOpen} />}
        {example && <Assistant onOpen={onOpen} />}
        {example && <Return example={example} onOpen={onOpen} />}

        <section className="limits" aria-labelledby="limits-title">
          <h2 id="limits-title">What it can’t tell you</h2>
          <dl>
            <div><dt>Where you rank</dt><dd>It reads your pages, not search results. Nothing here predicts a position or promises one.</dd></div>
            <div><dt>How much traffic you get</dt><dd>It has no access to your analytics or Search Console. Use those to decide which pages matter most.</dd></div>
            <div><dt>What JavaScript adds later</dt><dd>It reads the HTML your server sends, and flags pages that look empty without scripts.</dd></div>
            <div><dt>Anything behind a login</dt><dd>It only opens public addresses on the site you enter, and it follows that site’s robots.txt.</dd></div>
          </dl>
        </section>

        <section className="closing" aria-labelledby="closing-title">
          <h2 id="closing-title">Where does your site lead?</h2>
          <AddressForm service={service} onStart={onStart} />
        </section>
      </main>
      <footer className="foot">
        <span>Crawls are kept in this browser. The server stores none of them.</span>
        <a href="/?access=operator">Operator sign-in</a>
      </footer>
    </div>
  );
}

const SHOWN_JOBS = ["noindex", "broken_links", "orphans", "duplicate_title", "near_duplicates", "deep_pages"];

function Jobs({ example, narrow, onOpen }: { example: ExampleRecording; narrow: boolean; onOpen: Props["onOpen"] }) {
  const { pages, report, start } = example.latest;
  const jobs = SHOWN_JOBS.flatMap((id) => report.jobs.find((job) => job.id === id) ?? []);
  const [active, setActive] = useState("noindex");
  const job = jobs.find((item) => item.id === active) ?? jobs[0];
  const sections = useMemo(() => indexSections(pages, start.start_url), [pages, start.start_url]);
  const lit = new Set(job?.items.map((item) => item.url));
  if (!job) return null;
  return (
    <section className="block jobs-demo" aria-labelledby="jobs-title">
      <div className="block-head">
        <h2 id="jobs-title">One job for each cause, with the pages it touches</h2>
        <p>Seven pages sharing a title is one template to fix, so it’s listed once. Every job names the pages, shows what the crawler saw and says what to change.</p>
      </div>
      <div className="jobs-demo-body">
        <ol className="job-board">
          {jobs.map((item) => (
            <li key={item.id}>
              <button type="button" aria-pressed={item.id === job.id} onClick={() => setActive(item.id)}>
                <span className={`impact impact-${item.impact}`}>{IMPACT[item.impact]}</span>
                <b>{item.title}</b>
                <span className="job-count">{plural(item.affected, "page")}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="jobs-demo-detail">
          {!narrow && <NetworkMap compact pages={pages} startUrl={start.start_url} sections={sections} lit={lit} minScale={0.3} label={`Pages affected by: ${job.title}`} />}
          <p className="job-reason">{job.reason}</p>
          <ul className="job-seen">
            {job.items.slice(0, 3).map((item) => <li key={item.url}><b>{pathOf(item.url)}</b><span>{item.detail}</span></li>)}
          </ul>
          <p className="job-fix"><b>{EFFORT[job.effort]}.</b> {job.fix}</p>
          <button type="button" className="text-button" onClick={() => onOpen({ crawl: EXAMPLE_ID, tab: "jobs", job: job.id })}>See this job in full</button>
        </div>
      </div>
    </section>
  );
}

const SHOWN_LINKS = ["/islands/vessay/bird-reserve/", "/tickets/bikes/", "/islands/holm/lighthouse/"];

function Sentences({ example, onOpen }: { example: ExampleRecording; onOpen: Props["onOpen"] }) {
  const { pages, report, start } = example.latest;
  const sections = useMemo(() => indexSections(pages, start.start_url), [pages, start.start_url]);
  const links = SHOWN_LINKS.flatMap((path) => report.opportunities.find((item) => item.target.endsWith(path)) ?? []);
  return (
    <section className="block sentences" aria-labelledby="sentences-title">
      <div className="stack-head">
        <h2 id="sentences-title">Links you already wrote and never made</h2>
        <p>It finds sentences that name another of your pages without linking to it, and tells you which words to link.</p>
      </div>
      <ul>
        {links.map((link) => (
          <li key={link.source + link.target} data-line={sections.tone(sections.of(link.target))}>
            <p>{link.before}<mark>{link.phrase}</mark>{link.after}</p>
            <div><span>On <b>{pathOf(link.source)}</b></span><ArrowIcon /><span>link to <b>{pathOf(link.target)}</b></span></div>
          </li>
        ))}
      </ul>
      <button type="button" className="text-button" onClick={() => onOpen({ crawl: EXAMPLE_ID, tab: "links" })}>All {report.opportunities.length} in the example</button>
    </section>
  );
}

function Assistant({ onOpen }: { onOpen: Props["onOpen"] }) {
  const [ai, setAi] = useState<ExampleAi | null>(null);
  useEffect(() => {
    let active = true;
    loadExampleAi().then((value) => { if (active) setAi(value); }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  if (!ai) return null;
  return (
    <section className="assistant" aria-labelledby="ai-title">
      <div className="block-head">
        <h2 id="ai-title">AI that has to quote the page</h2>
        <p>It drafts titles and descriptions and answers questions about the crawl. The server looks up every quote in the page text and throws away any claim whose quote isn’t there.</p>
      </div>
      <div className="assistant-body">
        <table>
          <caption>Seven timetable pages, one title. Drafted from what each page says:</caption>
          <thead><tr><th scope="col">Page</th><th scope="col">Draft title</th></tr></thead>
          <tbody>
            {ai.titles.map((draft) => <tr key={draft.url}><th scope="row">{pathOf(draft.url).replace("/timetables", "")}</th><td>{draft.text}</td></tr>)}
          </tbody>
        </table>
        <div className="asked">
          <h3>{ai.ask.question}</h3>
          <ol>
            {ai.ask.claims.map((claim) => (
              <li key={claim.statement}>
                <p>{claim.statement}</p>
                <blockquote>“{claim.quote}” <cite>{pathOf(claim.url)}</cite></blockquote>
              </li>
            ))}
          </ol>
          <button type="button" className="text-button" onClick={() => onOpen({ crawl: EXAMPLE_ID, tab: "ask" })}>Ask the example something</button>
        </div>
      </div>
      <p className="assistant-note">Recorded from {ai.model} on the example site. Edit every draft before you publish it.</p>
    </section>
  );
}

function Return({ example, onOpen }: { example: ExampleRecording; onOpen: Props["onOpen"] }) {
  const change = useMemo(() => compareCrawls(example.earlier, example.latest), [example]);
  const better = change.jobs.filter((job) => job.after < job.before).slice(0, 4);
  const worse = change.jobs.filter((job) => job.after > job.before && job.impact !== "low").slice(0, 3);
  return (
    <section className="block return" aria-labelledby="return-title">
      <div className="return-head">
        <h2 id="return-title">Come back after the fix and check it worked</h2>
        <p>Mark a job done, crawl again, and the two crawls are compared page by page. If the problem is still there, it says so.</p>
        <button type="button" className="text-button" onClick={() => onOpen({ crawl: EXAMPLE_ID, tab: "changes" })}>Compare the two example crawls</button>
      </div>
      <table className="ledger">
        <thead><tr><th scope="col">Job</th><th scope="col">{dateText(example.earlier.at)}</th><th scope="col">{dateText(example.latest.at)}</th></tr></thead>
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
