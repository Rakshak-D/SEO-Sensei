import { useState, type ReactNode } from "react";
import { BackIcon, ExternalIcon, MarkIcon } from "../icons";
import { clickRoute } from "../mapLayout";
import { accessText, dateText, EFFORT, markOf, plural, titleOnPage } from "../pageFacts";
import { judge, OUTCOME_LABEL } from "../recheck";
import { pageName, pathOf } from "../sections";
import type { Job, PageCheck, SitePage } from "../types";
import { CheckWholeSite, DraftBox, draftKey, PageLink, useDrafting, useRecheck, type Desk, type DraftField } from "./desk";
import { FixHelp, ItemFacts, Severity, Snippet } from "./IssueParts";

import { adviseOnIssue, hosted, planIssues, type PlanStep } from "../api";
import { AskBox } from "./AskBox";

function PageAssistance({ desk, jobs }: { desk: Desk; jobs: Job[] }) {
  const [instructions, setInstructions] = useState<string[]>([]);
  const [steps, setSteps] = useState<PlanStep[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  async function prioritize() {
    setBusy(true);
    setProblem("");
    try {
      if (jobs.length === 1) {
        const job = jobs[0]!;
        const advice = await adviseOnIssue(job, desk.work.platform ?? desk.crawl.report.platform ?? "unknown");
        setInstructions(advice.steps);
        setSteps([{ id: job.id, reason: job.reason }]);
      } else setSteps(await planIssues(jobs, pathOf));
    }
    catch (error) { setProblem(error instanceof Error ? error.message : "Gemini is unavailable."); }
    finally { setBusy(false); }
  }
  if (!desk.aiReady) return <p className="small">Gemini is unavailable. The measured checks and fixes below still work.</p>;
  return <section className="page-assistance">
    <h3>Optional Gemini help</h3>
    <p className="small">Only when you ask, we send limited page text, findings or your question to Google Gemini. Avoid private data. Review suggestions before publishing.</p>
    {jobs.length > 0 && !steps.length && <button type="button" className="button" disabled={busy} onClick={() => void prioritize()}>
      {busy ? "Prioritizing fixes…" : "Generate AI recommendations"}
    </button>}
    {problem && <p role="alert">{problem}</p>}
    {steps.length > 0 && <div aria-live="polite">
      <h4>{instructions.length ? "Gemini’s suggested steps" : "Gemini’s suggested order"}</h4>
      <ol>{steps.map(step => <li key={step.id}>
        <a href={`#finding-${step.id}`} onClick={() => { document.getElementById("finding-" + step.id)?.setAttribute("open", ""); }}>
          {jobs.find(job => job.id === step.id)?.title}
        </a> — {step.reason}
      </li>)}</ol>
      {instructions.length > 0 && <ol>{instructions.map(step => <li key={step}>{step}</li>)}</ol>}
    </div>}
    <AskBox desk={desk} />
  </section>;
}

const cutAt = (value: string | null | undefined, limit: number) => {
  const text = (value ?? "").trim();
  return Array.from(text).length > limit ? `${Array.from(text).slice(0, limit).join("").replace(/\s+\S*$/, "")} …` : text;
};

const BARRIER_HELP: Record<NonNullable<SitePage["barrier"]>, string> = {
  noindex: "A “noindex” instruction on the page keeps it out of results. That’s right for private pages and wrong for anything people should find.",
  canonical_elsewhere: "The page says another address is the real version, so search engines show that one instead.",
  robots_txt: "Your robots.txt file tells search engines not to open this page.",
  http_error: "Visitors and search engines get an error here instead of a page.",
  unreachable: "The server didn’t answer when we tried.",
  redirect: "This address forwards visitors to another one.",
};

/** Everything known about one page, in the order someone fixing it needs. */
export function PageReport({ desk, page: recorded }: { desk: Desk; page: SitePage }) {
  const { crawl } = desk;
  const single = crawl.start.scope === "page";
  const again = desk.fresh.get(recorded.url);
  const page = again ? { ...again, depth: recorded.depth, parent: recorded.parent } : recorded;
  const { busy, problem, widget, recheck, off } = useRecheck(desk);
  const jobs = crawl.report.jobs.filter((job) => job.items.some((item) => item.url === page.url));
  const states = new Map(jobs.map((job) => [job.id, again ? (judge(job, crawl, desk.fresh).outcomes.get(page.url) ?? "unknown") : "unknown"]));
  const known = new Set(jobs.map((job) => job.id));
  const added = again ? page.checks.filter((check) => check.issue && !known.has(check.issue)) : [];
  const left = jobs.filter((job) => states.get(job.id) !== "fixed").length + added.length;
  const isPage = page.state === "ok";

  return (
    <article className="page-report" aria-label={`Report for ${pathOf(page.url)}`}>
      {!single && <button type="button" className="text-button page-back" onClick={() => desk.go({ page: null })}><BackIcon />{desk.route.view === "map" ? "Back to the map" : "All pages"}</button>}
      <header className="page-head">
        <div>
          <h2>{isPage && page.title ? page.title : pageName(page.url)}</h2>
          <a href={page.url} target="_blank" rel="noreferrer">{single ? page.url : pathOf(page.url)} <ExternalIcon /><span className="visually-hidden">(opens the live page)</span></a>
        </div>
        <div className="page-actions">
          <button type="button" className="button button-solid" disabled={busy || Boolean(off)} onClick={() => recheck([page.url])}>{busy ? "Checking" : "Check this page again"}</button>
          {widget}
          {problem && <p className="problem" role="alert">{problem}</p>}
          {off ? <p className="small">{off}</p> : again && <p className="small" role="status">Checked again {dateText(desk.work.rechecks[page.url]!.at, true)}.</p>}
        </div>
      </header>

      <div className={`page-status status-${markOf(page)}`}>
        <MarkIcon mark={markOf(page)} />
        <p><b>{page.state === "redirect" && page.redirect_to ? `Forwards to ${pathOf(page.redirect_to)}` : accessText(page)}.</b> {page.barrier ? BARRIER_HELP[page.barrier] : ""}{page.barrier_detail && !["redirect", "http_error"].includes(page.barrier ?? "") && <code>{page.barrier_detail}</code>}</p>
      </div>
      {page.needs_javascript && <p className="tip">This page is nearly empty until scripts run, so some findings below may be wrong.</p>}

      {hosted && single && isPage && <PageAssistance desk={desk} jobs={jobs} />}
      <section>
        <h3>{left ? `${plural(left, "thing")} to fix on this page` : isPage ? "Nothing to fix on this page" : "No other issues listed"}</h3>
        {isPage && page.checks_passed > 0 && <p className="small">{plural(page.checks_passed, "check")} passed.</p>}
        <div className="problems">
          {jobs.map((job) => <Problem key={job.id} desk={desk} job={job} url={page.url} state={states.get(job.id)!} single={single} />)}
          {added.map((check) => <NewProblem key={check.issue} check={check} />)}
        </div>
      </section>

      {isPage && <Previews desk={desk} page={page} />}
      {isPage && <WhatItSays page={page} />}
      {!single && <HowPeopleArrive desk={desk} page={page} />}
      {single && !hosted && (
        <section className="next-step">
          <h3>Check the rest of the website</h3>
          <p>One page can’t show broken links, repeated titles or pages nothing links to. A whole-website check can.</p>
          <div className="row"><CheckWholeSite desk={desk} solid>Check the whole website</CheckWholeSite></div>
        </section>
      )}
    </article>
  );
}

function Problem({ desk, job, url, state, single }: { desk: Desk; job: Job; url: string; state: "fixed" | "still" | "unknown"; single: boolean }) {
  const item = job.items.find((entry) => entry.url === url)!;
  const others = job.affected - 1;
  return (
    <details id={`finding-${job.id}`} className={`problem-row is-${state}`}>
      <summary><Severity impact={job.impact} /><b>{titleOnPage(job)}</b>{state !== "unknown" ? <span className={`outcome is-${state}`}>{OUTCOME_LABEL[state]}</span> : <small>{EFFORT[job.effort]}</small>}</summary>
      <div>
        <ItemFacts desk={desk} job={job} item={item} />
        <h4>Why it matters</h4><p>{job.reason}</p>
        <h4>How to fix it</h4><p>{job.fix}</p>
        {job.snippet && (single || others === 0 || !job.snippet.includes("\n")) && <Snippet code={job.snippet} />}
        {single ? <FixHelp desk={desk} job={job} /> : (
          <button type="button" className="text-button" onClick={() => desk.go({ tab: "issues", issue: job.id, page: null })}>{others ? `See this issue on ${plural(others, "other page")} too` : "Open this issue"}</button>
        )}
      </div>
    </details>
  );
}

function NewProblem({ check }: { check: PageCheck }) {
  return (
    <details className="problem-row is-still">
      <summary><Severity impact={check.impact} /><b>{check.title}</b><span className="outcome is-still">New</span></summary>
      <div><p>{check.evidence}</p><h4>Why it matters</h4><p>{check.reason}</p><h4>How to fix it</h4><p>{check.recommendation}</p>{check.snippet && <Snippet code={check.snippet} />}</div>
    </details>
  );
}

const FIELDS: DraftField[] = ["title", "description"];

function Previews({ desk, page }: { desk: Desk; page: SitePage }) {
  const drafting = useDrafting(desk);
  const [editing, setEditing] = useState(false);
  const { drafts } = desk.work;
  const title = drafts[draftKey("title", page.url)] || page.title;
  const description = drafts[draftKey("description", page.url)] || page.description;
  const changed = FIELDS.some((field) => drafts[draftKey(field, page.url)]);
  const host = new URL(page.url).hostname.replace(/^www\./, "");
  return (
    <section className="previews">
      <div>
        <h3>In search results</h3>
        <div className="result">
          <span>{page.url.replace(/^https?:\/\//, "").replace(/\/$/, "").replaceAll("/", " › ")}</span>
          <b>{cutAt(title, 62) || "No title"}</b>
          <p>{cutAt(description, 158) || "No description. The search engine will pick a passage from the page."}</p>
        </div>
        <p className="small">{changed ? "Showing your draft. It isn’t on the page until you publish it. " : ""}An approximation: search engines often rewrite both lines.</p>
        {editing || changed ? FIELDS.map((field) => (
          <div key={field} className="draft-field">
            <DraftBox desk={desk} field={field} page={page} evidence={drafting.evidence[draftKey(field, page.url)]} />
            {desk.aiReady && <button type="button" className="text-button" disabled={drafting.busy} onClick={() => void drafting.draft(field, [page])}>{drafting.busy ? "Reading the page" : `Write a ${field} for me`}</button>}
          </div>
        )) : <button type="button" className="button button-small" onClick={() => setEditing(true)}>Improve the title and description</button>}
        {drafting.problem && <p className="problem" role="alert">{drafting.problem}</p>}
      </div>
      <div>
        <h3>When someone shares it</h3>
        <div className="share-card">
          <div className={page.social.image ? "share-image" : "share-image is-missing"}>{page.social.image ? <a href={page.social.image} target="_blank" rel="noreferrer">Open the image<ExternalIcon /></a> : "No image set"}</div>
          <div><span>{host}</span><b>{cutAt(page.social.title || page.title, 80) || "No title"}</b><p>{cutAt(page.social.description || page.description, 140)}</p></div>
        </div>
        <p className="small">{page.social.title && page.social.description && page.social.image ? "Uses the sharing details on your page." : `Missing: ${[!page.social.title && "title", !page.social.description && "description", !page.social.image && "image"].filter(Boolean).join(", ")}. Apps fill the gaps with a guess.`}</p>
      </div>
    </section>
  );
}

/** The page as a search engine receives it, with each gap marked where it is. */
function WhatItSays({ page }: { page: SitePage }) {
  const wrong = new Set(page.checks.map((check) => check.id));
  const rows: [string, string[], ReactNode][] = [
    ["Title", ["title"], page.title ? <>{page.title} <small>{Array.from(page.title).length} characters</small></> : "None"],
    ["Description", ["meta_description"], page.description ? <>{page.description} <small>{Array.from(page.description).length} characters</small></> : "None"],
    ["Main heading", ["h1_structure"], page.h1.length ? page.h1.map((text) => text || "(empty)").join(" / ") : "None"],
    ["Section headings", ["heading_hierarchy"], page.h2.length ? <ul>{page.h2.map((text, i) => <li key={i}>{text || "(empty)"}</li>)}</ul> : "None"],
    ["Text", ["visible_text"], <>{plural(page.word_count, "word")}{page.excerpt && <blockquote>{cutAt(page.excerpt, 260)}</blockquote>}</>],
    ["Images", ["image_alt"], page.images ? <>{plural(page.images, "image")}, {page.images_missing_alt ? `${page.images_missing_alt} without alt text` : "all with alt text set"}{page.missing_alt_sources.length > 0 && <ul>{page.missing_alt_sources.map((source, i) => <li key={i}><code>{source}</code></li>)}</ul>}</> : "None"],
    ["Links", ["internal_links", "anchor_text"], `${page.links.length} to your own pages, ${page.external_links} to other websites`],
    ["Structured data", ["json_ld"], page.structured_types.length ? page.structured_types.join(", ") : "None found. It’s optional."],
    ["Language", ["html_lang"], page.language || "Not stated"],
    ["Preferred address", ["canonical"], page.canonical ? pathOf(page.canonical) : "Not stated"],
    ["In your sitemap", [], page.in_sitemap ? "Yes" : "No"],
    ["Response", [], `${page.elapsed_ms < 100 ? "Under 0.1" : (page.elapsed_ms / 1_000).toFixed(1)} seconds for ${Math.max(1, Math.round(page.bytes_read / 1_024))} KB of HTML, measured once from our server`],
  ];
  return (
    <section>
      <h3>What search engines read</h3>
      <dl className="reads">
        {rows.map(([label, ids, value]) => {
          const bad = ids.some((id) => wrong.has(id));
          return <div key={label} className={bad ? "is-wrong" : undefined}><dt>{label}{bad && <span className="visually-hidden"> (has an issue)</span>}</dt><dd>{value}</dd></div>;
        })}
      </dl>
    </section>
  );
}

function HowPeopleArrive({ desk, page }: { desk: Desk; page: SitePage }) {
  const { index } = desk;
  const incoming = index.incoming.get(page.url) ?? [];
  const outgoing = [...new Map(page.links.filter((link) => link.url !== page.url).map((link) => [link.url, link])).values()];
  const route = page.depth === null ? [] : clickRoute(index.pages, page.url);
  return (
    <section>
      <div className="section-head"><h3>How people get here</h3><button type="button" className="text-button" onClick={() => desk.go({ tab: "pages", view: "map", page: null, issue: null })}>See the site map</button></div>
      {route.length > 1 ? <ol className="route-steps">{route.map((url) => <li key={url}><PageLink desk={desk} url={url} /></li>)}</ol>
        : <p>{page.depth === 0 ? "This is the start page." : "Nobody can click their way here. None of the pages we read links to it."}</p>}
      <LinkList desk={desk} title={`${plural(incoming.length, "page")} ${incoming.length === 1 ? "links" : "link"} here`} links={incoming} />
      <LinkList desk={desk} title={`Links to ${plural(outgoing.length, "page")}`} links={outgoing} />
    </section>
  );
}

function LinkList({ desk, title, links }: { desk: Desk; title: string; links: { url: string; anchor: string }[] }) {
  if (!links.length) return null;
  return (
    <details className="problem-row">
      <summary><b>{title}</b></summary>
      <ul className="plain-list">{links.slice(0, 60).map((link) => <li key={link.url}><PageLink desk={desk} url={link.url} /><small>{link.anchor ? `“${link.anchor}”` : "No link text"}</small></li>)}</ul>
    </details>
  );
}
