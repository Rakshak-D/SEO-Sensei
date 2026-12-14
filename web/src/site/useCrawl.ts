import { useCallback, useRef, useState } from "react";
import { ApiError, getSession, streamCrawl, type Session } from "./api";
import { crawlFromEvents } from "./example";
import type { Crawl, CrawlEvent, SitePage, StartEvent } from "./types";

export type LiveCrawl = {
  status: "idle" | "starting" | "running" | "failed";
  url: string;
  start: StartEvent | null;
  pages: SitePage[];
  queued: number;
  error: { message: string; suggestedUrl: string | null } | null;
};

const IDLE: LiveCrawl = { status: "idle", url: "", start: null, pages: [], queued: 0, error: null };

export function useCrawl(onFinished: (crawl: Crawl) => void) {
  const [live, setLive] = useState<LiveCrawl>(IDLE);
  const controller = useRef<AbortController | null>(null);

  const begin = useCallback(async (url: string, known: Session | null, token: string | null) => {
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    setLive({ ...IDLE, status: "starting", url });
    const events: CrawlEvent[] = [];
    try {
      const session = known ?? (await getSession(mine.signal));
      for await (const event of streamCrawl(url, session, token, mine.signal)) {
        if (mine.signal.aborted) return;
        if (event.type === "failure") throw new ApiError(event.code, event.message, event.suggested_url);
        events.push(event);
        if (event.type === "start") setLive((old) => ({ ...old, status: "running", start: event }));
        if (event.type === "page") setLive((old) => ({ ...old, pages: [...old.pages, event.page], queued: event.queued }));
      }
      const crawl = crawlFromEvents(crypto.randomUUID(), new Date().toISOString(), events, false);
      if (!crawl) throw new ApiError("interrupted", "The connection dropped before the crawl finished.");
      setLive(IDLE);
      onFinished(crawl);
    } catch (error) {
      if (mine.signal.aborted) return;
      const known = error instanceof ApiError ? error : new ApiError("unexpected", "The crawl stopped unexpectedly. Try again.");
      setLive((old) => ({ ...old, status: "failed", error: { message: known.message, suggestedUrl: known.suggestedUrl } }));
    }
  }, [onFinished]);

  const stop = useCallback(() => {
    controller.current?.abort();
    setLive(IDLE);
  }, []);

  return { live, begin, stop };
}
