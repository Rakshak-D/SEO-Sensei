import { z } from "zod";
import { pageSchema, reportSchema, startSchema, type Crawl, type CrawlSummary, type SiteWork } from "./types";

/** Crawls live in this browser only. The server keeps nothing to fetch back. */
const NAME = "seo-sensei";
const VERSION = 1;
const KEEP = 30;

const crawlSchema = z.object({
  id: z.string(),
  at: z.string(),
  example: z.boolean(),
  start: startSchema,
  pages: z.array(pageSchema),
  report: reportSchema,
});

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      database.createObjectStore("crawls", { keyPath: "id" });
      database.createObjectStore("summaries", { keyPath: "id" });
      database.createObjectStore("work", { keyPath: "host" });
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close();
        opening = null;
      };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error ?? new Error("Storage is unavailable."));
    request.onblocked = () => reject(new Error("Storage is in use by an older tab."));
  }).catch((error: unknown) => {
    opening = null;
    throw error;
  });
  return opening;
}

async function run<T>(
  stores: string[],
  mode: IDBTransactionMode,
  work: (transaction: IDBTransaction) => IDBRequest<T> | null,
): Promise<T | undefined> {
  const database = await open();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(stores, mode);
    const request = work(transaction);
    transaction.oncomplete = () => resolve(request?.result);
    transaction.onerror = () => reject(transaction.error ?? new Error("Storage failed."));
    transaction.onabort = () => reject(transaction.error ?? new Error("Storage is full."));
  });
}

export async function listCrawls(): Promise<CrawlSummary[]> {
  const rows = (await run<CrawlSummary[]>(["summaries"], "readonly", (tx) => tx.objectStore("summaries").getAll())) ?? [];
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}

export async function loadCrawl(id: string): Promise<Crawl | null> {
  const row = await run<unknown>(["crawls"], "readonly", (tx) => tx.objectStore("crawls").get(id));
  const parsed = crawlSchema.safeParse(row);
  return parsed.success ? parsed.data : null;
}

export async function saveCrawl(crawl: Crawl): Promise<void> {
  const summary: CrawlSummary = {
    id: crawl.id,
    at: crawl.at,
    host: crawl.start.host,
    indexable: crawl.report.indexable,
    total: crawl.report.total,
    issues: crawl.report.jobs.length,
    ...(crawl.start.scope === "page" ? { page: crawl.start.start_url } : {}),
  };
  const old = (await listCrawls()).slice(KEEP - 1);
  await run(["crawls", "summaries"], "readwrite", (tx) => {
    for (const { id } of old) {
      tx.objectStore("crawls").delete(id);
      tx.objectStore("summaries").delete(id);
    }
    tx.objectStore("crawls").put(crawl);
    tx.objectStore("summaries").put(summary);
    return null;
  });
}

export async function deleteCrawl(id: string): Promise<void> {
  await run(["crawls", "summaries"], "readwrite", (tx) => {
    tx.objectStore("crawls").delete(id);
    tx.objectStore("summaries").delete(id);
    return null;
  });
}

export const emptyWork = (host: string): SiteWork => ({ host, statuses: {}, drafts: {}, answers: [], rechecks: {}, platform: null });

export async function loadWork(host: string): Promise<SiteWork> {
  const row = await run<SiteWork>(["work"], "readonly", (tx) => tx.objectStore("work").get(host));
  return { ...emptyWork(host), ...row };
}

export async function saveWork(work: SiteWork): Promise<void> {
  await run(["work"], "readwrite", (tx) => {
    tx.objectStore("work").put(work);
    return null;
  });
}

/** The newest saved check that read this page, so a visitor can go straight to its report. */
export async function findPageReport(url: string): Promise<string | null> {
  const { host } = new URL(url);
  for (const summary of (await listCrawls()).filter((item) => item.host === host && !item.page)) {
    const crawl = await loadCrawl(summary.id);
    if (crawl?.pages.some((page) => page.url === url)) return crawl.id;
  }
  return null;
}
