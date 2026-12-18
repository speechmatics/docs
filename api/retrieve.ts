// GET /retrieve and GET /.well-known/search (both rewritten here in
// vercel.json): documentation search for AI agents. Logs who is calling and
// where the link came from, then proxies the question to the Kapa retrieval
// worker, which holds the Kapa API key and sends only `query` +
// `integration_id` to Kapa.
//
// Query params:
//   q       (required) the question; forwarded to the worker unchanged
//   src     (optional) where the link was published (only the Markdown 404
//           page sets it; see src/agent-instructions.ts); logged only
//   format  (optional) json or md; overrides the Accept header
//   agent   (optional) the calling agent's name, e.g. claude-code; logged only
//   jtb     (optional) one sentence on the user's job-to-be-done; logged only
//   via     set to well-known by the /.well-known/search rewrite
//
// Response format: JSON (the worker's {content, source_url}[] unchanged) by
// default on /retrieve; Markdown when format=md, when the Accept header asks
// for text/markdown, or on /.well-known/search unless JSON is asked for.
// Markdown is sent as text/markdown only when the Accept header names it, and
// as text/plain otherwise: Codex fails on text/markdown responses.
//
// Known web crawlers get a 403 without a Kapa query (see isCrawler). The log
// also records agent_from_ua, the tool guessed from the User-Agent header.
//
// One JSON log line per request (see LogEntry). No IP addresses or keys.

import { acceptQuality, namesMarkdown } from "../src/accept";

export const UPSTREAM_URL = "https://speechmatics.kapa-retrieval.workers.dev/";
export const SITE_ORIGIN = "https://docs.speechmatics.com";

export const MAX_AGENT_LENGTH = 64;
export const MAX_JTB_LENGTH = 300;
export const MAX_SRC_LENGTH = 32;
export const MAX_MARKDOWN_LENGTH = 20_000;
const MAX_LOGGED_Q_LENGTH = 1000;
const MAX_USER_AGENT_LENGTH = 256;

const CORS_HEADERS = {
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  Vary: "Accept",
};

// Same headers the worker sets, so JSON callers see no difference.
const JSON_HEADERS = { "Content-Type": "application/json", ...CORS_HEADERS };

const MISSING_Q_ERROR = "Pass the question as the q query parameter.";
const UNAVAILABLE_ERROR =
  "The retrieval service is unavailable. Try again later.";
const CRAWLER_ERROR =
  "Search results are not for crawling. Use https://docs.speechmatics.com/llms.txt to index these docs.";

// Crawlers that index the web. Each search costs a Kapa query, and search URLs
// found in the docs would otherwise be crawled. User-driven fetchers
// (ChatGPT-User, Claude-User, Perplexity-User) act for a person and are not
// listed, and neither are agent-readiness scanners (OraBot, isitagentready).
// static/robots.txt also asks the main crawlers not to request it.
const CRAWLER_UA =
  /\b(GPTBot|OAI-SearchBot|ClaudeBot|Claude-SearchBot|CCBot|Googlebot|GoogleOther|bingbot|PerplexityBot|Amazonbot|Applebot|Bytespider|meta-externalagent|DuckDuckBot|YandexBot|Baiduspider|AhrefsBot|SemrushBot|MJ12bot|ShapBot|SpiceHarvester|zedsearch-bot|Algolia Crawler)\b|\bPGB\/\d/i;

// Baiduspider retries a 403 at once with this exact user agent, Chrome 48 on
// Windows 10 (WOW64): a 2016 browser version that real visitors no longer use.
const DISGUISED_CRAWLER_UA =
  "Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/48.0.2564.116 Safari/537.36";

export function isCrawler(userAgent: string | null): boolean {
  if (userAgent == null) return false;
  return (
    CRAWLER_UA.test(userAgent) || userAgent.trim() === DISGUISED_CRAWLER_UA
  );
}

// Best guess at the calling tool from the User-Agent header, logged as
// agent_from_ua so calls can be counted by tool even when they don't send
// agent. First match wins, so specific patterns come before general ones.
const AGENT_UA_PATTERNS: [RegExp, string][] = [
  [/\bclaude-code\b/i, "claude-code"],
  [/\bClaude-User\b/i, "claude"],
  [/\bClaude\/[\d.]+.*\bElectron\//, "claude-desktop"],
  [/\bChatGPT-User\b/i, "chatgpt"],
  [/\bOpenCode-User\b|\bopencode\//i, "opencode"],
  [/\bPerplexity-User\b/i, "perplexity"],
  [/\bMistralAI-User\b/i, "mistral"],
  [/\bCursor\//, "cursor"],
  [/\bcopilot\b/i, "copilot"],
  [/^curl\//i, "curl"],
  [/\bpython-requests\b|\bpython-httpx\b|\baiohttp\b/i, "python"],
  [/\bundici\b|\baxios\b|^node\b/i, "node"],
];

export function agentFromUserAgent(userAgent: string | null): string | null {
  if (!userAgent) return null;
  for (const [pattern, name] of AGENT_UA_PATTERNS) {
    if (pattern.test(userAgent)) return name;
  }
  return null;
}

export type Endpoint = "retrieve" | "well-known";
export type Format = "json" | "markdown";

export interface LogEntry {
  event: "retrieve";
  timestamp: string;
  endpoint: Endpoint;
  format: Format;
  q: string | null;
  src: string | null;
  agent: string | null;
  jtb: string | null;
  agent_from_ua: string | null;
  user_agent: string | null;
  status: number;
  result_count: number | null;
  duration_ms: number;
}

export interface Deps {
  fetch: typeof fetch;
  log: (line: string) => void;
  now: () => number;
}

const defaultDeps: Deps = {
  fetch: (input, init) => fetch(input, init),
  log: (line) => console.log(line),
  now: () => Date.now(),
};

// Control chars (incl. newlines and tabs), Unicode line/paragraph separators,
// and invisible format chars (zero-width, bidi overrides) become spaces.
const UNSAFE_CHARS = /[\p{Cc}\p{Cf}\u2028\u2029]/gu;

// Trims, collapses whitespace, strips unsafe characters and caps the length
// (in code points, so emoji aren't split). Returns null when nothing is left.
export function sanitize(
  value: string | null | undefined,
  maxLength: number,
): string | null {
  if (value == null) return null;
  const cleaned = value.replace(UNSAFE_CHARS, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  const chars = Array.from(cleaned);
  return chars.length > maxLength
    ? chars.slice(0, maxLength).join("").trimEnd()
    : cleaned;
}

interface Result {
  content: string;
  source_url: string;
}

function parseResults(body: string): Result[] | null {
  try {
    const parsed: unknown = JSON.parse(body);
    if (!Array.isArray(parsed)) return null;
    return parsed.map((item) => ({
      content: typeof item?.content === "string" ? item.content : "",
      source_url: typeof item?.source_url === "string" ? item.source_url : "",
    }));
  } catch {
    return null;
  }
}

export function endpointOf(url: URL): Endpoint {
  return url.searchParams.get("via") === "well-known" ||
    url.pathname.replace(/\/+$/, "").endsWith("/.well-known/search")
    ? "well-known"
    : "retrieve";
}

export function chooseFormat(
  params: URLSearchParams,
  accept: string,
  endpoint: Endpoint,
): Format {
  const format = params.get("format")?.trim().toLowerCase();
  if (format === "json") return "json";
  if (format === "md" || format === "markdown") return "markdown";
  // Markdown when the client names it at least as highly as JSON. The
  // well-known endpoint defaults to Markdown unless JSON is named.
  const markdown = acceptQuality(accept, "text/markdown", true);
  if (markdown > 0 && markdown >= acceptQuality(accept, "application/json")) {
    return "markdown";
  }
  if (
    endpoint === "well-known" &&
    acceptQuality(accept, "application/json", true) === 0
  ) {
    return "markdown";
  }
  return "json";
}

function markdownHeaders(accept: string) {
  const type = namesMarkdown(accept) ? "text/markdown" : "text/plain";
  return { "Content-Type": `${type}; charset=utf-8`, ...CORS_HEADERS };
}

// Page URL of a docs result -> its Markdown version. Other URLs unchanged.
export function markdownSourceUrl(sourceUrl: string): string {
  try {
    const url = new URL(sourceUrl);
    if (url.origin !== SITE_ORIGIN) return sourceUrl;
    const path = url.pathname.replace(/\/+$/, "");
    if (path.endsWith(".md") || /\.[a-z0-9]+$/i.test(path)) {
      return `${url.origin}${path}`;
    }
    return `${url.origin}${path === "" ? "/index" : path}.md`;
  } catch {
    return sourceUrl;
  }
}

export function renderMarkdown(q: string, results: Result[]): string {
  // "# Search results for:" marks the body as search results for scanners
  // such as isitagentready (Cloudflare Search for Agents).
  const header = `# Search results for: ${q.replace(/\s+/g, " ").trim()}\n\n`;
  if (results.length === 0) {
    return `${header}No results. Try different words, or browse the index of all pages: ${SITE_ORIGIN}/llms.txt\n`;
  }

  let out = `${header}${results.length} results from ${SITE_ORIGIN}, most relevant first. Open a result's Markdown link to read the full page.\n`;
  let shown = 0;
  for (const [i, result] of results.entries()) {
    const source = result.source_url
      ? `Source: ${result.source_url} (Markdown: ${markdownSourceUrl(result.source_url)})\n\n`
      : "";
    const section = `\n## Result ${i + 1}\n\n${source}${result.content.trim()}\n`;
    if (out.length + section.length > MAX_MARKDOWN_LENGTH && shown > 0) break;
    out += section.slice(0, MAX_MARKDOWN_LENGTH - out.length);
    shown++;
  }
  if (shown < results.length) {
    out += `\n${results.length - shown} more results were left out to keep this response short. Search again with more specific words to narrow them down.\n`;
  }
  return out;
}

export async function handleRetrieve(
  request: Request,
  deps: Deps = defaultDeps,
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: JSON_HEADERS });
  }

  const started = deps.now();
  const url = new URL(request.url);
  const params = url.searchParams;
  const accept = request.headers.get("accept") ?? "";
  const endpoint = endpointOf(url);
  const format = chooseFormat(params, accept, endpoint);
  const rawQ = params.get("q");
  const q = rawQ?.trim() ?? "";

  const error = (status: number, message: string) =>
    format === "markdown"
      ? new Response(
          `# Error\n\n${message} Example: ${SITE_ORIGIN}/retrieve?q=how+to+enable+diarization\n`,
          { status, headers: markdownHeaders(accept) },
        )
      : Response.json({ error: message }, { status, headers: JSON_HEADERS });

  let status: number;
  let resultCount: number | null = null;
  let response: Response;

  if (isCrawler(request.headers.get("user-agent"))) {
    status = 403;
    response =
      format === "markdown"
        ? new Response(`# Error\n\n${CRAWLER_ERROR}\n`, {
            status,
            headers: markdownHeaders(accept),
          })
        : Response.json(
            { error: CRAWLER_ERROR },
            { status, headers: JSON_HEADERS },
          );
  } else if (!q) {
    status = 400;
    response = error(status, MISSING_Q_ERROR);
  } else {
    const upstream = new URL(UPSTREAM_URL);
    upstream.searchParams.set("q", rawQ ?? "");
    try {
      const upstreamResponse = await deps.fetch(upstream, {
        headers: { Accept: "application/json" },
      });
      const body = await upstreamResponse.text();
      status = upstreamResponse.status;
      const results = upstreamResponse.ok ? parseResults(body) : null;
      if (results) resultCount = results.length;

      if (format === "json") {
        response = new Response(body, { status, headers: JSON_HEADERS });
      } else if (results) {
        response = new Response(renderMarkdown(q, results), {
          status,
          headers: markdownHeaders(accept),
        });
      } else {
        response = error(
          status,
          `The search failed (HTTP ${status}). Try again later.`,
        );
      }
    } catch {
      status = 502;
      response = error(status, UNAVAILABLE_ERROR);
    }
  }

  const userAgent = sanitize(
    request.headers.get("user-agent"),
    MAX_USER_AGENT_LENGTH,
  );
  const entry: LogEntry = {
    event: "retrieve",
    timestamp: new Date(started).toISOString(),
    endpoint,
    format,
    q: sanitize(rawQ, MAX_LOGGED_Q_LENGTH),
    src: sanitize(params.get("src"), MAX_SRC_LENGTH),
    agent: sanitize(params.get("agent"), MAX_AGENT_LENGTH),
    jtb: sanitize(params.get("jtb"), MAX_JTB_LENGTH),
    // Guessed from the truncated header, so a huge User-Agent can't make the
    // patterns slow.
    agent_from_ua: agentFromUserAgent(userAgent),
    user_agent: userAgent,
    status,
    result_count: resultCount,
    duration_ms: deps.now() - started,
  };
  deps.log(JSON.stringify(entry));

  return response;
}

export default {
  fetch: (request: Request) => handleRetrieve(request),
};
