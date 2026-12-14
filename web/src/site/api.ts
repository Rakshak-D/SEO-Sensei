import { z } from "zod";
import { answerSchema, draftSchema, eventSchema, type Answer, type CrawlEvent, type Draft, type Job, type SitePage } from "./types";

const API = "/api/guest/v1";

const sessionSchema = z.object({
  csrf_token: z.string().min(32).max(128),
  expires_in: z.number(),
  bot_check_required: z.boolean(),
  turnstile_sitekey: z.string().nullable(),
  turnstile_action: z.string().nullable(),
  crawl_max_pages: z.number().int().nullish(),
  ai_available: z.boolean().nullish(),
});

export type Session = z.infer<typeof sessionSchema>;

const envelope = z.object({ error: z.object({ code: z.string().max(64), message: z.string().max(500) }) });

const MESSAGES: Record<string, string> = {
  invalid_url: "That doesn't look like a web address. Try something like example.com.",
  unsupported_url: "Use an address that starts with http or https.",
  destination_blocked: "That address isn't on the public internet, so the crawler won't open it.",
  guest_session_required: "Your session expired. Press the button again to start a fresh one.",
  csrf_rejected: "Your session expired. Press the button again to start a fresh one.",
  bot_verification_failed: "The security check didn't go through. Complete it again, then retry.",
  bot_verification_unavailable: "The security check is unavailable right now. Try again in a few minutes.",
  origin_rejected: "This page's address isn't the one the server expects. Reload and try again.",
  guest_capacity_unavailable: "The crawler is busy with other sites. Try again in a minute.",
  crawl_required: "Crawl a site in this session first. That unlocks the AI features.",
  upstream_ai_unavailable: "The AI service didn't return a usable answer. Try again.",
  request_too_large: "That's more text than one request can carry.",
};

export class ApiError extends Error {
  readonly code: string;
  readonly suggestedUrl: string | null;

  constructor(code: string, message: string, suggestedUrl: string | null = null) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.suggestedUrl = suggestedUrl;
  }
}

function waitText(response: Response): string {
  const seconds = Number(response.headers.get("Retry-After"));
  if (!Number.isFinite(seconds) || seconds <= 0) return "Try again later.";
  if (seconds < 90) return `Try again in ${Math.ceil(seconds)} seconds.`;
  return `Try again in about ${Math.ceil(seconds / 60)} minutes.`;
}

async function toError(response: Response): Promise<ApiError> {
  let code = response.status === 404 ? "crawl_unavailable" : "service_unavailable";
  let message = "";
  try {
    const parsed = envelope.safeParse(await response.json());
    if (parsed.success) ({ code, message } = parsed.data.error);
  } catch {
    // A proxy error page is not JSON.
  }
  if (response.status === 429) return new ApiError("rate_limited", `You've reached the limit for now. ${waitText(response)}`);
  if (code === "crawl_unavailable") return new ApiError(code, "This server has live crawling switched off. The example still works.");
  return new ApiError(code, MESSAGES[code] ?? (message || "The server couldn't complete that. Try again."));
}

async function request(path: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, { ...init, credentials: "same-origin", cache: "no-store", redirect: "error" });
  } catch {
    if (init.signal?.aborted) throw new ApiError("cancelled", "Stopped.");
    throw new ApiError("offline", "Couldn't reach the server. Check your connection and try again.", null);
  }
  if (!response.ok) throw await toError(response);
  return response;
}

export async function getSession(signal?: AbortSignal): Promise<Session> {
  const response = await request("/session", { headers: { Accept: "application/json" }, signal });
  const parsed = sessionSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new ApiError("contract_error", "The server sent a session this page can't read.");
  return parsed.data;
}

function post(path: string, session: Session, body: unknown, signal?: AbortSignal) {
  return request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRF-Token": session.csrf_token },
    body: JSON.stringify(body),
    signal,
  });
}

/** Accept what people type: "example.com" is an address. */
export function normalizeAddress(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".")) return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

export async function* parseLines(body: ReadableStream<Uint8Array>): AsyncGenerator<CrawlEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split("\n");
      pending = done ? "" : (lines.pop() ?? "");
      for (const line of lines) {
        if (!line.trim()) continue;
        let json: unknown;
        try {
          json = JSON.parse(line);
        } catch {
          throw new ApiError("interrupted", "The connection dropped before the crawl finished.");
        }
        const parsed = eventSchema.safeParse(json);
        if (!parsed.success) throw new ApiError("contract_error", "The server sent a result this page can't read.");
        yield parsed.data;
      }
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function* streamCrawl(
  url: string,
  session: Session,
  challengeToken: string | null,
  signal: AbortSignal,
): AsyncGenerator<CrawlEvent> {
  const response = await post("/crawl", session, challengeToken ? { url, challenge_token: challengeToken } : { url }, signal);
  if (!response.body) throw new ApiError("interrupted", "The connection dropped before the crawl started.");
  try {
    yield* parseLines(response.body);
  } catch (error) {
    if (signal.aborted) throw new ApiError("cancelled", "Stopped.");
    if (error instanceof ApiError) throw error;
    throw new ApiError("interrupted", "The connection dropped before the crawl finished.");
  }
}

const cut = (value: string | null | undefined, length: number) => Array.from(value ?? "").slice(0, length).join("");

function evidence(page: SitePage, copyLength: number) {
  return {
    url: page.url,
    title: cut(page.title, 600),
    description: cut(page.description, 600),
    h1: cut(page.h1[0], 600),
    h2: page.h2.slice(0, 8).map((heading) => cut(heading, 200)),
    copy_text: cut(page.excerpt, copyLength),
  };
}

export const DRAFT_BATCH = 8;

export async function draftCopy(field: "title" | "description", pages: SitePage[], signal?: AbortSignal): Promise<Draft[]> {
  const session = await getSession(signal);
  const drafts: Draft[] = [];
  for (let index = 0; index < pages.length; index += DRAFT_BATCH) {
    const batch = pages.slice(index, index + DRAFT_BATCH).map((page) => evidence(page, 1_600));
    const response = await post("/drafts", session, { field, pages: batch }, signal);
    drafts.push(...z.object({ drafts: z.array(draftSchema) }).parse(await response.json()).drafts);
  }
  return drafts;
}

export async function askSite(question: string, pages: SitePage[], jobs: Job[], signal?: AbortSignal): Promise<Answer> {
  const session = await getSession(signal);
  const readable = pages.filter((page) => page.state === "ok").slice(0, 60);
  const response = await post(
    "/ask",
    session,
    {
      question,
      pages: readable.map((page) => evidence(page, 900)),
      findings: jobs.slice(0, 30).map((job) => ({ title: cut(job.title, 600), affected: job.affected })),
    },
    signal,
  );
  return answerSchema.parse(await response.json());
}
