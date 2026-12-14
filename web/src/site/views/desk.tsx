import { useState } from "react";
import type { Service, StartCheck } from "../AddressForm";
import { ApiError, draftCopy } from "../api";
import { MarkIcon, type Mark } from "../icons";
import { markOf, type CrawlIndex } from "../pageFacts";
import type { SiteRoute } from "../route";
import { pathOf, type SectionIndex } from "../sections";
import { readAgain } from "../recheck";
import type { Crawl, Draft, SavedAnswer, SitePage, SiteWork, WorkStatus } from "../types";
import { GATE_FAILED, useGate } from "../useGate";

export type PageFilter = Mark | "redirect" | "all";

/** What every workspace view is given. */
export type Desk = {
  crawl: Crawl;
  sections: SectionIndex;
  index: CrawlIndex;
  work: SiteWork;
  route: SiteRoute;
  service: Service;
  aiReady: boolean;
  /** Pages read again since this check, newest reading first choice everywhere. */
  fresh: Map<string, SitePage>;
  startCheck: StartCheck;
  statusOf: (id: string) => WorkStatus;
  setStatus: (id: string, status: WorkStatus) => void;
  setDrafts: (drafts: Record<string, string>) => void;
  addAnswer: (answer: SavedAnswer) => void;
  removeAnswer: (at: string) => void;
  saveRechecks: (pages: Map<string, SitePage>) => void;
  setPlatform: (platform: SiteWork["platform"]) => void;
  /** Open the page list showing one kind of page. */
  pageFilter: PageFilter;
  showPages: (filter: PageFilter) => void;
  go: (next: Partial<SiteRoute>, replace?: boolean) => void;
  openPage: (url: string) => void;
};

export function PageLink({ desk, url }: { desk: Desk; url: string }) {
  const page = desk.index.pages.get(url);
  if (!page) return <span className="page-link is-outside">{pathOf(url)}</span>;
  return (
    <button type="button" className="page-link" onClick={() => desk.openPage(url)} title={page.title ?? undefined}>
      {/* No tick for a page in good standing: beside a fault it would read as "nothing wrong here". */}
      {markOf(page) !== "open" && <MarkIcon mark={markOf(page)} />}<span>{url === desk.crawl.start.start_url ? "Home page" : pathOf(url)}</span>
    </button>
  );
}

export function CopyButton({ text, children }: { text: string; children: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <button type="button" className="text-button" onClick={() => {
      const write = navigator.clipboard?.writeText(text) ?? Promise.reject(new Error("No clipboard"));
      write.then(() => setState("copied"), () => setState("failed"));
      window.setTimeout(() => setState("idle"), 2_000);
    }}>
      <span aria-live="polite">{state === "copied" ? "Copied" : state === "failed" ? "Couldn’t copy" : children}</span>
    </button>
  );
}

export type DraftField = "title" | "description";
export const draftKey = (field: DraftField, url: string) => `${field}:${url}`;

/** Ask for drafts, keep the text as editable work and the evidence beside it. */
export function useDrafting(desk: Desk) {
  const [evidence, setEvidence] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function draft(field: DraftField, pages: SitePage[]) {
    setBusy(true);
    setProblem("");
    try {
      const drafts = await draftCopy(field, pages);
      desk.setDrafts(Object.fromEntries(drafts.map((item) => [draftKey(field, item.url), item.text])));
      setEvidence((old) => ({ ...old, ...Object.fromEntries(drafts.map((item) => [draftKey(field, item.url), item])) }));
      const missed = pages.length - drafts.length;
      if (missed > 0) setProblem(`No usable draft for ${missed} of ${pages.length} pages. Try those again or write them yourself.`);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "The drafts didn’t arrive. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return { draft, evidence, busy, problem };
}

const LIMITS: Record<DraftField, number> = { title: 60, description: 155 };

export function DraftBox({ desk, field, page, evidence }: { desk: Desk; field: DraftField; page: SitePage; evidence?: Draft }) {
  const key = draftKey(field, page.url);
  const value = desk.work.drafts[key] ?? "";
  const length = Array.from(value).length;
  const untouched = evidence?.text === value;
  return (
    <div className="draft-box">
      <label htmlFor={key}>New {field}</label>
      <textarea id={key} rows={field === "title" ? 2 : 3} value={value} maxLength={600} placeholder={`Write a ${field} for this page`}
        onChange={(event) => desk.setDrafts({ [key]: event.currentTarget.value.replace(/\n/g, " ") })} />
      <p>
        <span className={length > LIMITS[field] ? "is-long" : ""}>{length} of about {LIMITS[field]} characters</span>
        {evidence && untouched && (evidence.concern
          ? <b className="is-long">{evidence.concern}</b>
          : <span>From the page: “{evidence.quote}”</span>)}
      </p>
    </div>
  );
}

/** Open some pages again and keep what they say now. */
export function useRecheck(desk: Desk) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const gate = useGate(desk.service.session);

  async function read(urls: string[], token: string | null, done: (pages: Map<string, SitePage>) => void) {
    setBusy(true);
    setProblem("");
    try {
      const pages = await readAgain(urls, token);
      desk.saveRechecks(pages);
      done(pages);
    } catch (error) {
      // The server asks for a security check only when this visit hasn't passed one.
      if (error instanceof ApiError && error.code === "bot_verification_failed" && token === null) {
        gate.request((fresh) => { if (fresh) void read(urls, fresh, done); else setProblem(error.message); });
      } else setProblem(error instanceof Error ? error.message : "The pages couldn’t be checked. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return {
    busy: busy || gate.waiting,
    problem: problem || (gate.failed ? GATE_FAILED : ""),
    widget: gate.widget,
    recheck: (urls: string[], done: (pages: Map<string, SitePage>) => void = () => undefined) => void read(urls, null, done),
    off: desk.crawl.example ? "This is an example, so there’s nothing live to check." : desk.service.state === "off" ? desk.service.message : "",
  };
}

/** Run the same check from the top. */
export function CheckWholeSite({ desk, solid = false, children }: { desk: Desk; solid?: boolean; children: string }) {
  const gate = useGate(desk.service.session);
  const { start_url: url } = desk.crawl.start;
  if (import.meta.env.VITE_OPERATOR_ONLY === "true") return null;
  return (
    <>
      <button type="button" className={solid ? "button button-solid" : "button"} disabled={gate.waiting || desk.service.state === "off" || desk.crawl.example}
        onClick={() => gate.request((token) => desk.startCheck(desk.crawl.start.scope === "page" ? new URL("/", url).toString() : url, "site", token))}>{children}</button>
      {gate.widget}
      {gate.failed && <p className="problem" role="alert">{GATE_FAILED}</p>}
    </>
  );
}
