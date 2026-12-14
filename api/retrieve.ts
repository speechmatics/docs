// GET /retrieve (rewritten here in vercel.json): documentation search for AI
// agents. Logs who is calling and why, then proxies the question to the Kapa
// retrieval worker, which holds the Kapa API key and sends only
// `query` + `integration_id` to Kapa.
//
// Query params:
//   q      (required) the agent's question; forwarded to the worker unchanged
//   agent  (optional) the calling agent's name, e.g. claude-code; logged only
//   jtb    (optional) one sentence on the user's job-to-be-done; logged only
//
// One JSON log line per request (see LogEntry). No IP addresses or keys.

export const UPSTREAM_URL = "https://speechmatics.kapa-retrieval.workers.dev/";

export const MAX_AGENT_LENGTH = 64;
export const MAX_JTB_LENGTH = 300;
const MAX_LOGGED_Q_LENGTH = 1000;
const MAX_USER_AGENT_LENGTH = 256;

// Same headers the worker sets, so callers see no difference.
const RESPONSE_HEADERS = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

const MISSING_Q_ERROR = "Pass the question as the q query parameter.";

export interface LogEntry {
  event: "retrieve";
  timestamp: string;
  q: string | null;
  agent: string | null;
  jtb: string | null;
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

function countResults(body: string): number | null {
  try {
    const parsed: unknown = JSON.parse(body);
    return Array.isArray(parsed) ? parsed.length : null;
  } catch {
    return null;
  }
}

export async function handleRetrieve(
  request: Request,
  deps: Deps = defaultDeps,
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: RESPONSE_HEADERS });
  }

  const started = deps.now();
  const params = new URL(request.url).searchParams;
  const rawQ = params.get("q");
  const q = rawQ?.trim() ?? "";

  let status: number;
  let resultCount: number | null = null;
  let response: Response;

  if (!q) {
    status = 400;
    response = Response.json(
      { error: MISSING_Q_ERROR },
      { status, headers: RESPONSE_HEADERS },
    );
  } else {
    const upstream = new URL(UPSTREAM_URL);
    upstream.searchParams.set("q", rawQ ?? "");
    try {
      const upstreamResponse = await deps.fetch(upstream, {
        headers: { Accept: "application/json" },
      });
      const body = await upstreamResponse.text();
      status = upstreamResponse.status;
      if (upstreamResponse.ok) resultCount = countResults(body);
      response = new Response(body, { status, headers: RESPONSE_HEADERS });
    } catch {
      status = 502;
      response = Response.json(
        { error: "The retrieval service is unavailable. Try again later." },
        { status, headers: RESPONSE_HEADERS },
      );
    }
  }

  const entry: LogEntry = {
    event: "retrieve",
    timestamp: new Date(started).toISOString(),
    q: sanitize(rawQ, MAX_LOGGED_Q_LENGTH),
    agent: sanitize(params.get("agent"), MAX_AGENT_LENGTH),
    jtb: sanitize(params.get("jtb"), MAX_JTB_LENGTH),
    user_agent: sanitize(
      request.headers.get("user-agent"),
      MAX_USER_AGENT_LENGTH,
    ),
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
