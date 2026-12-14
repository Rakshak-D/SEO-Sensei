import { useState, type FormEvent } from "react";
import { askSite } from "../api";
import { dateText } from "../pageFacts";
import { pageName } from "../sections";
import { PageLink, type Desk } from "./desk";

function suggestions(desk: Desk): string[] {
  const { report } = desk.crawl;
  const questions = ["What would a first-time visitor still need to know after reading these pages?"];
  const twins = report.jobs.find((job) => job.id === "near_duplicates")?.items[0];
  if (twins?.target) questions.unshift(`What’s the difference between ${pageName(twins.url)} and ${pageName(twins.target)}?`);
  if (report.jobs.some((job) => job.draft === "title")) questions.unshift("Which pages have a title that doesn’t match what the page says?");
  return questions;
}

/** One question about the site, answered only with points that quote a page. Closed until wanted. */
export function AskBox({ desk }: { desk: Desk }) {
  const { crawl, work } = desk;
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  if (!desk.aiReady) return null;

  async function ask(text: string) {
    const trimmed = text.trim();
    if (trimmed.length < 4 || busy) return;
    setBusy(true);
    setProblem("");
    try {
      desk.addAnswer({ ...(await askSite(trimmed, crawl.pages, crawl.report.jobs)), question: trimmed, at: new Date().toISOString() });
      setQuestion("");
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "The answer didn’t arrive. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="ask" open={work.answers.length > 0 || undefined}>
      <summary>Ask a question about what your pages say</summary>
      <div className="ask-body">
        <form onSubmit={(event: FormEvent) => { event.preventDefault(); void ask(question); }}>
          <label htmlFor="question">Question</label>
          <div className="row ask-row">
            <input id="question" type="text" maxLength={300} value={question} onChange={(event) => setQuestion(event.currentTarget.value)} />
            <button type="submit" className="button button-solid" disabled={busy || question.trim().length < 4}>{busy ? "Reading the pages" : "Ask"}</button>
          </div>
          {problem && <p className="problem" role="alert">{problem}</p>}
          {!work.answers.length && <ul className="prompts">{suggestions(desk).map((text) => <li key={text}><button type="button" className="text-button" disabled={busy} onClick={() => void ask(text)}>{text}</button></li>)}</ul>}
          <p className="small">AI answers from the text we read. Every point has to quote a page, and points with a quote we can’t find are removed.</p>
        </form>
        {work.answers.map((answer) => (
          <article key={answer.at} className="answer">
            <h3>{answer.question}</h3>
            {answer.claims.length ? (
              <>
                <p>{answer.answer}</p>
                <ul>{answer.claims.map((claim, index) => <li key={index}><p>{claim.statement}</p><blockquote>“{claim.quote}”</blockquote><PageLink desk={desk} url={claim.url} /></li>)}</ul>
              </>
            ) : <p>{answer.discarded ? "We couldn’t back an answer with a quote from your pages, so it isn’t shown." : "The pages we read don’t say."} Try asking about something they mention.</p>}
            <p className="small">{dateText(answer.at, true)}.{answer.discarded > 0 && ` ${answer.discarded} unsupported ${answer.discarded === 1 ? "point was" : "points were"} removed.`} <button type="button" className="text-button" onClick={() => desk.removeAnswer(answer.at)}>Delete</button></p>
          </article>
        ))}
      </div>
    </details>
  );
}
