import { useState, type FormEvent } from "react";
import { askSite } from "../api";
import { NetworkMap } from "../NetworkMap";
import { dateText } from "../pageFacts";
import { pageName } from "../sections";
import { useNarrow } from "../useReplay";
import { PageLink, type Desk } from "./desk";

function suggestions(desk: Desk): string[] {
  const { pages, report } = desk.crawl;
  const questions = ["What is this site for, and which page says so most clearly?"];
  const twins = report.jobs.find((job) => job.id === "near_duplicates")?.items[0];
  if (twins?.target) questions.push(`What differs between ${pageName(twins.url)} and ${pageName(twins.target)}?`);
  if (report.jobs.some((job) => job.draft === "title")) questions.push("Which pages have a title that doesn’t match what the page says?");
  if (pages.length > 5) questions.push("What would a first-time visitor still need to know after reading these pages?");
  return questions;
}

/** One question, answered only with claims that quote a crawled page. */
export function AskView({ desk }: { desk: Desk }) {
  const { crawl, sections, work } = desk;
  const narrow = useNarrow();
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const answer = work.answers.find((item) => item.at === open) ?? work.answers[0] ?? null;
  const cited = new Set(answer?.claims.map((claim) => claim.url));

  async function ask(text: string) {
    const trimmed = text.trim();
    if (trimmed.length < 4 || busy) return;
    setBusy(true);
    setProblem("");
    try {
      const at = new Date().toISOString();
      desk.addAnswer({ ...(await askSite(trimmed, crawl.pages, crawl.report.jobs)), question: trimmed, at });
      setOpen(at);
      setQuestion("");
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "The answer didn’t arrive. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ask-desk">
      <section className="ask-form">
        <h2>Ask about these pages</h2>
        <p>The answer comes from the titles, headings and opening copy the crawler read. Each point quotes a page, and points whose quote isn’t on the page are thrown away.</p>
        {desk.aiReady ? (
          <form onSubmit={(event: FormEvent) => { event.preventDefault(); void ask(question); }}>
            <label htmlFor="question">Question</label>
            <textarea id="question" rows={3} maxLength={300} value={question} onChange={(event) => setQuestion(event.currentTarget.value)}
              onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void ask(question); } }} />
            <div className="row"><button type="submit" className="button button-solid" disabled={busy || question.trim().length < 4}>{busy ? "Reading the pages" : "Ask"}</button></div>
            {problem && <p className="problem" role="alert">{problem}</p>}
            <ul className="prompts">{suggestions(desk).map((text) => <li key={text}><button type="button" className="text-button" disabled={busy} onClick={() => void ask(text)}>{text}</button></li>)}</ul>
            {desk.needsCrawlFirst && <p className="small">Questions unlock after you run a crawl in this session.</p>}
          </form>
        ) : <p className="problem">AI isn’t set up on this server. Everything else in the crawl works without it.</p>}
        {work.answers.length > 1 && (
          <div className="asked-before">
            <h3>Asked before</h3>
            <ul>{work.answers.filter((item) => item.at !== answer?.at).map((item) => <li key={item.at}><button type="button" className="text-button" onClick={() => setOpen(item.at)}>{item.question}</button></li>)}</ul>
          </div>
        )}
      </section>
      <section className="answer" aria-live="polite" aria-busy={busy}>
        {!narrow && <div className="mini-map"><NetworkMap compact pages={crawl.pages} startUrl={crawl.start.start_url} sections={sections} lit={answer ? cited : null} minScale={0.3} label={answer ? "Pages quoted in this answer" : "Pages that can be quoted"} /></div>}
        {answer ? (
          <>
            <h2>{answer.question}</h2>
            {answer.claims.length ? (
              <>
                <ol className="claims">
                  {answer.claims.map((claim, index) => (
                    <li key={index}><p>{claim.statement}</p><blockquote>“{claim.quote}”</blockquote><PageLink desk={desk} url={claim.url} /></li>
                  ))}
                </ol>
                <h3>In short</h3>
                <p>{answer.answer}</p>
              </>
            ) : <p>It couldn’t back an answer with a quote from these pages, so there’s nothing here you should rely on. Try asking about something the pages mention.</p>}
            <p className="small">
              Written by AI on {dateText(answer.at, true)}. The quotes were checked against the pages; the wording around them wasn’t.
              {answer.discarded > 0 && ` ${answer.discarded} unsupported ${answer.discarded === 1 ? "point was" : "points were"} removed.`}
              {" "}<button type="button" className="text-button" onClick={() => desk.removeAnswer(answer.at)}>Delete answer</button>
            </p>
          </>
        ) : <p className="none">Answers appear here, with the quoted pages marked on the map.</p>}
      </section>
    </div>
  );
}
