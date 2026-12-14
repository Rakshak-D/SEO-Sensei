# AI Integration Boundary

Gemini is an optional recommendation and content-generation layer implemented
with Google's current `google-genai` Python SDK. It does not fetch URLs, parse
HTML, calculate the deterministic score, alter checks, or decide whether a
page was retrieved successfully. The deterministic analyzer remains available
when Gemini is not configured or fails.

## Supported operations

- Grounded SEO recommendations generated from compact deterministic findings.
- Plain-text article generation from a bounded topic, keyword list, and approved tone.
- Replacement titles or descriptions for up to 8 crawled pages at a time, each with a supporting quote.
- An answer about a crawled site, made of claims that each carry a page and a quote.
- A meta-description boost generated from a server-fetched, deterministic analysis.

All calls flow through `backend.app.ai.gemini.GeminiService`, which owns one
`google.genai.Client` per application process and uses its asynchronous
`client.aio.models.generate_content` interface. No other module may call the
Gemini SDK directly.

## Validation and limits

The service requests JSON mode with a sanitized Gemini-compatible projection
of the Pydantic response schema through
`GenerateContentConfig(response_mime_type="application/json", response_schema=...)`.
The projection removes provider-incompatible Pydantic keywords such as
`additionalProperties`, string length constraints, defaults, and unnecessary
references while preserving object structure, required fields, arrays, and
enums. The application models remain authoritative for final validation.
The service validates the complete response text as JSON with Pydantic. When text is absent, it accepts a parsed value only if it is already an instance of the expected application model, then validates it again. No substring, regular-expression, or Markdown
fence extraction is used. It rejects malformed JSON, extra or missing fields,
invalid priorities, invalid types, and oversized provider output.
Recommendation lists are capped by `MAX_AI_RECOMMENDATION_COUNT`; each
recommendation explanation and action is capped by
`MAX_AI_RECOMMENDATION_LENGTH`.

Prompts are limited by `MAX_AI_INPUT_SIZE`; provider output is limited by `MAX_AI_OUTPUT_SIZE`. Article responses are additionally capped at 50,000 characters by the public response contract. The service does not send raw HTML, cookies, authorization data, request headers, server configuration, stack traces, or full crawler results.

Each provider recommendation must cite a warning or failed check ID from the supplied context. The API fills the issue label and evidence from that deterministic check. The explanation and proposed action remain generated suggestions.

Recommendation requests send a compact JSON summary containing score and category points, failed and warning checks, bounded evidence, metadata, structural counts, and lexical summaries. The SDK sends task instructions in Gemini's system field and the labeled input data in the user message. All three operations use this separation. The application still validates the returned structure and matches recommendations against the measured checks. [Google Gen AI SDK](https://googleapis.github.io/python-genai/#google.genai.types.GenerateContentConfig.system_instruction)

## Timeouts and failures

`AI_REQUEST_TIMEOUT_SECONDS` bounds each request. `AI_RETRY_COUNT` and `AI_RETRY_BACKOFF_SECONDS` control conservative retry of timeouts, transport failures, HTTP 503/temporary server errors, `UNAVAILABLE`, and appropriate resource-exhaustion responses. Authentication, configuration, malformed output, and invalid requests are not retried. After bounded retries are exhausted, provider outages degrade to the safe `unavailable` state. `AI_MAX_CONCURRENCY` caps in-process concurrent Gemini calls. Automatic function calling is explicitly disabled because SEO-Sensei does not use Gemini tools or remote actions.

URL analysis can request optional recommendations. A failure returns a typed state (`unavailable`, `timed_out`, `invalid_response`, or `configuration_error`) and retains the full deterministic result. Article and boost endpoints are AI-only operations, so they return the existing safe `upstream_ai_unavailable` error contract when Gemini cannot serve them. Raw provider error text, prompts, and secrets are never returned to clients.

Authenticated `POST /analyse-url` accepts the optional integer
`X-SEO-Analysis-Budget-Ms` header (1–120,000 ms). From handler entry, fetching
and scoring consume part of that budget. Gemini may use only the remaining
time, including queueing and retries. An exhausted budget skips or cancels
Gemini and returns the completed checks with a `timed_out` recommendation
state. The header leaves the fetcher's own timeout in control of
deterministic analysis. Clients that omit the header use the configured
provider timeouts. The Chrome extension requests 9 seconds within its
10-second transport deadline. Streamlit requests 90% of its read timeout.
This API capability requires an updated server. [Python task timeouts](https://docs.python.org/3.11/library/asyncio-task.html#asyncio.timeout_at)

## Configuration

`GEMINI_API_KEY` is optional for deterministic analysis. `GEMINI_MODEL` is
server-side configuration and defaults to `gemini-3.8-flash`; clients cannot
select a model. Google lists this model as stable and supports structured
output. [Gemini 3.8 Flash](https://aistudio.google.com/docs/models/gemini-3.8-flash)

AI features additionally use
`AI_REQUEST_TIMEOUT_SECONDS`, `AI_RETRY_COUNT`, `AI_RETRY_BACKOFF_SECONDS`,
`AI_MAX_CONCURRENCY`, `MAX_AI_INPUT_SIZE`, `MAX_AI_OUTPUT_SIZE`,
`MAX_AI_RECOMMENDATION_COUNT`, and `MAX_AI_RECOMMENDATION_LENGTH`. Values and
placeholders are listed in `.env.example`; secrets are deployment-side only.

AI endpoints are also protected by the API bearer token and separate in-process rate limits. The optional AI recommendation flag on URL analysis is rate-limited before fetching begins.
