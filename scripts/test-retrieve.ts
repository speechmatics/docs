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
  handleRetrieve,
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
    "duration_ms",
    "event",
    "jtb",
    "q",
    "result_count",
    "status",
    "timestamp",
    "user_agent",
  ]);
  assert.equal(logs[0].event, "retrieve");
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
