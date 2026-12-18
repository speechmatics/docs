// Tests for api/retrieve.ts. Run with: npm run test:retrieve
// The upstream worker is mocked, so no requests reach Kapa.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Deps,
  type LogEntry,
  MAX_AGENT_LENGTH,
  MAX_JTB_LENGTH,
  UPSTREAM_URL,
  agentFromUserAgent,
  chooseFormat,
  handleRetrieve,
  isCrawler,
  markdownSourceUrl,
  sanitize,
} from "../api/retrieve";

const RESULTS = [
  { content: "Use the batch API.", source_url: "https://docs.example/a" },
  { content: "Set the language.", source_url: "https://docs.example/b" },
];

function setup(upstream: () => Promise<Response> | Response) {
  const calls: URL[] = [];
  const logs: LogEntry[] = [];
  const deps: Deps = {
    fetch: (async (input: URL | string) => {
      calls.push(new URL(input.toString()));
      return upstream();
    }) as typeof fetch,
    log: (line) => {
      assert.ok(!line.includes("\n"), "log must be one line");
      logs.push(JSON.parse(line));
    },
    now: () => Date.UTC(2026, 11, 11, 12, 0, 0),
  };
  return { calls, logs, deps };
}

const ok = () => Response.json(RESULTS);
const req = (query: string, headers: Record<string, string> = {}) =>
  new Request(`https://docs.speechmatics.com/retrieve${query}`, { headers });

function assertStandardHeaders(res: Response) {
  assert.equal(res.headers.get("content-type"), "application/json");
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  assert.equal(res.headers.get("access-control-allow-methods"), "GET, OPTIONS");
}

test("q only: forwards only q and returns the upstream response unchanged", async () => {
  const { calls, logs, deps } = setup(ok);
  const res = await handleRetrieve(req("?q=how%20to%20diarize"), deps);

  assert.equal(res.status, 200);
  assertStandardHeaders(res);
  assert.deepEqual(await res.json(), RESULTS);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].origin + calls[0].pathname, UPSTREAM_URL);
  assert.deepEqual([...calls[0].searchParams.keys()], ["q"]);
  assert.equal(calls[0].searchParams.get("q"), "how to diarize");

  assert.equal(logs.length, 1);
  assert.equal(logs[0].q, "how to diarize");
  assert.equal(logs[0].agent, null);
  assert.equal(logs[0].jtb, null);
  assert.equal(logs[0].status, 200);
  assert.equal(logs[0].result_count, 2);
});

test("q + agent + jtb: 200, agent and jtb are logged but not forwarded", async () => {
  const { calls, logs, deps } = setup(ok);
  const res = await handleRetrieve(
    req(
      "?q=languages&agent=claude-code&jtb=Add%20French%20transcription%20to%20an%20app",
      { "User-Agent": "claude-code/2.1", "X-Forwarded-For": "203.0.113.7" },
    ),
    deps,
  );

  assert.equal(res.status, 200);
  assertStandardHeaders(res);
  assert.deepEqual([...calls[0].searchParams.keys()], ["q"]);

  assert.deepEqual(Object.keys(logs[0]).sort(), [
    "agent",
    "agent_from_ua",
    "duration_ms",
    "endpoint",
    "event",
    "format",
    "jtb",
    "q",
    "result_count",
    "src",
    "status",
    "timestamp",
    "user_agent",
  ]);
  assert.equal(logs[0].event, "retrieve");
  assert.equal(logs[0].endpoint, "retrieve");
  assert.equal(logs[0].format, "json");
  assert.equal(logs[0].src, null);
  assert.equal(logs[0].timestamp, "2026-12-11T12:00:00.000Z");
  assert.equal(logs[0].q, "languages");
  assert.equal(logs[0].agent, "claude-code");
  assert.equal(logs[0].jtb, "Add French transcription to an app");
  assert.equal(logs[0].user_agent, "claude-code/2.1");
  assert.equal(logs[0].status, 200);
  assert.equal(logs[0].result_count, 2);
  assert.ok(!JSON.stringify(logs[0]).includes("203.0.113.7"), "no IP logged");
});

test("over-long and odd-character agent/jtb are sanitised, not rejected", async () => {
  const { logs, deps } = setup(ok);
  const agent = `  evil\r\nagent\u0000\u202E${"x".repeat(200)}`;
  const jtb = `line one\nline two\t${"y".repeat(500)}`;
  const res = await handleRetrieve(
    req(
      `?q=test&agent=${encodeURIComponent(agent)}&jtb=${encodeURIComponent(jtb)}`,
    ),
    deps,
  );

  assert.equal(res.status, 200);
  const logged = logs[0];
  assert.ok(logged.agent);
  assert.ok(logged.jtb);
  assert.ok(Array.from(logged.agent).length <= MAX_AGENT_LENGTH);
  assert.ok(Array.from(logged.jtb).length <= MAX_JTB_LENGTH);
  assert.ok(logged.agent.startsWith("evil agent x"));
  assert.ok(logged.jtb.startsWith("line one line two y"));
  for (const value of [logged.agent, logged.jtb]) {
    assert.doesNotMatch(value, /[\p{Cc}\p{Cf}]/u);
  }
});

test("sanitize: empty or whitespace-only becomes null; emoji aren't split", () => {
  assert.equal(sanitize(null, 10), null);
  assert.equal(sanitize("  \n\t ", 10), null);
  assert.equal(sanitize("😀😀😀", 2), "😀😀");
  assert.equal(sanitize("  cursor ", 64), "cursor");
});

test("missing q: still 400 with the same error, logged, no upstream call", async () => {
  for (const query of ["", "?q=", "?q=%20%20", "?agent=cursor"]) {
    const { calls, logs, deps } = setup(ok);
    const res = await handleRetrieve(req(query), deps);
    assert.equal(res.status, 400, `status for "${query}"`);
    assertStandardHeaders(res);
    assert.deepEqual(await res.json(), {
      error: "Pass the question as the q query parameter.",
    });
    assert.equal(calls.length, 0);
    assert.equal(logs[0].status, 400);
    assert.equal(logs[0].result_count, null);
  }
});

test("OPTIONS: 204 with CORS headers, not logged", async () => {
  const { calls, logs, deps } = setup(ok);
  const res = await handleRetrieve(
    new Request("https://docs.speechmatics.com/retrieve", {
      method: "OPTIONS",
    }),
    deps,
  );
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  assert.equal(calls.length, 0);
  assert.equal(logs.length, 0);
});

test("upstream error status and body pass through", async () => {
  const { logs, deps } = setup(() =>
    Response.json({ detail: "rate limited" }, { status: 429 }),
  );
  const res = await handleRetrieve(req("?q=test"), deps);
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { detail: "rate limited" });
  assert.equal(logs[0].status, 429);
  assert.equal(logs[0].result_count, null);
});

test("upstream unreachable: 502 JSON error, logged", async () => {
  const { logs, deps } = setup(() => {
    throw new TypeError("fetch failed");
  });
  const res = await handleRetrieve(req("?q=test"), deps);
  assert.equal(res.status, 502);
  assertStandardHeaders(res);
  assert.equal(logs[0].status, 502);
});

// --- Markdown responses, /.well-known/search and src -------------------------

const DOCS_RESULTS = [
  {
    content: "Set `diarization` to `speaker`.",
    source_url:
      "https://docs.speechmatics.com/speech-to-text/realtime/realtime-diarization#config",
  },
  { content: "Other site.", source_url: "https://example.com/page" },
];
const docsOk = () => Response.json(DOCS_RESULTS);

test("src is logged and not forwarded", async () => {
  const { calls, logs, deps } = setup(ok);
  await handleRetrieve(req("?q=languages&src=page"), deps);
  assert.deepEqual([...calls[0].searchParams.keys()], ["q"]);
  assert.equal(logs[0].src, "page");
});

test("Accept: text/markdown returns Markdown as text/markdown", async () => {
  const { logs, deps } = setup(docsOk);
  const res = await handleRetrieve(
    req("?q=diarization", {
      Accept: "text/markdown, text/html;q=0.9, */*;q=0.8",
    }),
    deps,
  );
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "text/markdown; charset=utf-8");
  assert.equal(res.headers.get("vary"), "Accept");
  const body = await res.text();
  assert.match(body, /^# Search results for: diarization\n/);
  assert.match(body, /## Result 1/);
  assert.ok(
    body.includes(
      "https://docs.speechmatics.com/speech-to-text/realtime/realtime-diarization.md",
    ),
    "docs source links point at the Markdown page",
  );
  assert.ok(body.includes("Markdown: https://example.com/page"));
  assert.equal(logs[0].format, "markdown");
  assert.equal(logs[0].result_count, 2);
});

test("format=md without a Markdown Accept header is sent as text/plain", async () => {
  const { deps } = setup(docsOk);
  const res = await handleRetrieve(req("?q=diarization&format=md"), deps);
  assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.match(await res.text(), /# Search results/);
});

test("/.well-known/search: Markdown by default, JSON when asked", async () => {
  for (const url of [
    "https://docs.speechmatics.com/.well-known/search?q=diarization",
    "https://docs.speechmatics.com/api/retrieve?q=diarization&via=well-known",
  ]) {
    const { logs, deps } = setup(docsOk);
    const res = await handleRetrieve(new Request(url), deps);
    assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
    assert.match(await res.text(), /# Search results/);
    assert.equal(logs[0].endpoint, "well-known");
    assert.equal(logs[0].format, "markdown");
  }

  const { deps } = setup(docsOk);
  const res = await handleRetrieve(
    new Request("https://docs.speechmatics.com/.well-known/search?q=x", {
      headers: { Accept: "application/json" },
    }),
    deps,
  );
  assertStandardHeaders(res);
  assert.deepEqual(await res.json(), DOCS_RESULTS);
});

test("Markdown: missing q and upstream errors are Markdown too", async () => {
  const { deps } = setup(docsOk);
  const missing = await handleRetrieve(req("?format=md"), deps);
  assert.equal(missing.status, 400);
  assert.match(await missing.text(), /^# Error\n\nPass the question/);

  const failing = setup(() => Response.json({ detail: "x" }, { status: 429 }));
  const res = await handleRetrieve(req("?q=x&format=md"), failing.deps);
  assert.equal(res.status, 429);
  assert.match(await res.text(), /HTTP 429/);
});

test("Markdown: no results and long results are handled", async () => {
  const empty = setup(() => Response.json([]));
  const res = await handleRetrieve(req("?q=nothing&format=md"), empty.deps);
  assert.match(await res.text(), /No results/);

  const long = Array.from({ length: 30 }, (_, i) => ({
    content: `${i} ${"word ".repeat(400)}`,
    source_url: `https://docs.speechmatics.com/page-${i}`,
  }));
  const big = setup(() => Response.json(long));
  const body = await (
    await handleRetrieve(req("?q=big&format=md"), big.deps)
  ).text();
  assert.ok(body.length <= 20_500, `body is ${body.length} chars`);
  assert.match(body, /more results were left out/);
});

test("markdownSourceUrl and chooseFormat", () => {
  assert.equal(
    markdownSourceUrl("https://docs.speechmatics.com/a/b/?x=1#h"),
    "https://docs.speechmatics.com/a/b.md",
  );
  assert.equal(
    markdownSourceUrl("https://docs.speechmatics.com/"),
    "https://docs.speechmatics.com/index.md",
  );
  assert.equal(
    markdownSourceUrl("https://docs.speechmatics.com/llms.txt"),
    "https://docs.speechmatics.com/llms.txt",
  );
  assert.equal(markdownSourceUrl("not a url"), "not a url");

  const p = (s: string) => new URLSearchParams(s);
  assert.equal(chooseFormat(p(""), "", "retrieve"), "json");
  assert.equal(chooseFormat(p(""), "*/*", "retrieve"), "json");
  assert.equal(
    chooseFormat(p("format=json"), "text/markdown", "retrieve"),
    "json",
  );
  assert.equal(chooseFormat(p(""), "*/*", "well-known"), "markdown");
  assert.equal(chooseFormat(p(""), "application/json", "well-known"), "json");

  // q-values: text/markdown;q=0 is not a request for Markdown.
  const pick = (accept: string, endpoint: "retrieve" | "well-known") =>
    chooseFormat(p(""), accept, endpoint);
  assert.equal(pick("text/markdown", "retrieve"), "markdown");
  assert.equal(pick("application/json, text/markdown", "retrieve"), "markdown");
  assert.equal(pick("application/json, text/markdown;q=0", "retrieve"), "json");
  assert.equal(
    pick("text/markdown;q=0.5, application/json", "retrieve"),
    "json",
  );
  assert.equal(pick("application/json;q=0", "well-known"), "markdown");
});

test("Accept: text/markdown;q=0 gets JSON, and Markdown is labelled by q", async () => {
  const { deps } = setup(ok);
  const json = await handleRetrieve(
    req("?q=diarization", { accept: "application/json, text/markdown;q=0" }),
    deps,
  );
  assert.match(json.headers.get("content-type") ?? "", /^application\/json/);
  const plain = await handleRetrieve(
    req("?q=diarization&format=md", { accept: "*/*, text/markdown;q=0" }),
    deps,
  );
  assert.equal(plain.headers.get("content-type"), "text/plain; charset=utf-8");
});

test("agent_from_ua uses the truncated User-Agent", async () => {
  const { logs, deps } = setup(ok);
  const huge = `${"Claude/1 ".repeat(5000)}Electron/1`;
  await handleRetrieve(req("?q=diarization", { "user-agent": huge }), deps);
  // Electron/ is past the 256-character limit, so it isn't seen.
  assert.equal(logs[0].agent_from_ua, null);
  assert.ok(String(logs[0].user_agent).length <= 256);
});

test("known crawlers get a 403 without a Kapa query, and are logged", async () => {
  const { calls, logs, deps } = setup(ok);
  const crawler =
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)";

  const res = await handleRetrieve(
    req("?q=Authentication&src=page", { "user-agent": crawler }),
    deps,
  );
  assert.equal(res.status, 403);
  assertStandardHeaders(res);
  assert.match((await res.json()).error, /not for crawling/);

  const md = await handleRetrieve(
    req("?q=Authentication&format=md", { "user-agent": "Googlebot/2.1" }),
    deps,
  );
  assert.equal(md.status, 403);
  assert.match(await md.text(), /^# Error/);

  assert.equal(calls.length, 0);
  assert.equal(logs.length, 2);
  assert.equal(logs[0].status, 403);
  assert.equal(logs[0].src, "page");
  assert.equal(logs[0].result_count, null);
});

test("user-driven agents are not treated as crawlers", () => {
  for (const ua of [
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
    "Claude-User (claude-code/2.1.345; +https://support.anthropic.com/)",
    "Mozilla/5.0 (compatible; Perplexity-User/1.0)",
    "curl/8.7.1",
  ]) {
    assert.equal(isCrawler(ua), false, ua);
  }
  for (const ua of ["ClaudeBot/1.0", "Claude-SearchBot/1.0", "CCBot/2.0"]) {
    assert.equal(isCrawler(ua), true, ua);
  }
  assert.equal(isCrawler(null), false);
});

test("agent_from_ua: the tool is guessed from the User-Agent and logged", async () => {
  const cases: [string, string | null][] = [
    [
      "Claude-User (claude-code/2.1.346; +https://support.anthropic.com/)",
      "claude-code",
    ],
    ["Claude-User (+https://support.anthropic.com/)", "claude"],
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Claude/19.9903.1 Chrome/156.0.8078.129 Electron/45.7.0 Safari/537.36 MSIX",
      "claude-desktop",
    ],
    [
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
      "chatgpt",
    ],
    [
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OpenCode-User/1.0; +https://opencode.ai",
      "opencode",
    ],
    ["curl/8.7.1", "curl"],
    ["python-requests/2.34.2", "python"],
    [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_7_2) Chrome/122.0.0.0 Safari/537.36",
      null,
    ],
  ];
  for (const [ua, expected] of cases) {
    assert.equal(agentFromUserAgent(ua), expected, ua);
  }
  assert.equal(agentFromUserAgent(null), null);

  const { logs, deps } = setup(ok);
  await handleRetrieve(
    req("?q=diarization", { "user-agent": "curl/8.7.1" }),
    deps,
  );
  assert.equal(logs[0].agent, null);
  assert.equal(logs[0].agent_from_ua, "curl");
});

test("crawlers seen in the logs are blocked; scanners and browsers are not", () => {
  for (const ua of [
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ShapBot/0.1.0",
    "Mozilla/5.0 (compatible; SpiceHarvester/1.0; research; contact: searchbot@faustian.trade)",
    "Mozilla/5.0 (compatible; GoogleOther)",
    "Mozilla/5.0 (compatible; MJ12bot/v1.4.8; http://mj12bot.com/)",
    "Mozilla/5.0 (compatible; zedsearch-bot/1.0)",
    "Algolia Crawler/1.0",
    "PGB/1.0 (+https://pargion.com)",
    "Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/48.0.2564.116 Safari/537.36",
  ]) {
    assert.equal(isCrawler(ua), true, ua);
  }
  for (const ua of [
    "OraBot/1.0 (+https://ora.ai/bot)",
    "Mozilla/5.0 (compatible; AgentReadinessScanner/1.0; +https://isitagentready.com)",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
  ]) {
    assert.equal(isCrawler(ua), false, ua);
  }
});
