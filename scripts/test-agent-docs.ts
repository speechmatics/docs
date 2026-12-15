// Tests for api/not-found.ts and the page notes written by
// scripts/add-agent-instructions.ts. Run with: npm run test:retrieve
// No network requests: llms.txt is mocked.

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Deps,
  handleNotFound,
  parseLlmsTxt,
  pathWords,
  resetCache,
  suggest,
} from "../api/not-found";
import {
  PAGE_NOTE_START,
  annotatePage,
  cleanHeading,
  exampleQueries,
} from "./add-agent-instructions";

const LLMS = `# Speechmatics Docs

> Developer documentation for Speechmatics APIs

- [Speechmatics Docs](/index.md)

## speech-to-text

- [Realtime diarization](/speech-to-text/realtime/realtime-diarization.md): Label who is speaking in a live transcript.
- [Batch diarization](/speech-to-text/batch/batch-diarization.md): Label speakers in a file.
- [Languages](/speech-to-text/languages.md): Supported languages and codes.
- [Models](/speech-to-text/models.md): Compare the Speechmatics models.
`;

function setup(llms: () => Response | Promise<Response>) {
  resetCache();
  const logs: Record<string, unknown>[] = [];
  let fetches = 0;
  const deps: Deps = {
    fetch: (async () => {
      fetches++;
      return llms();
    }) as typeof fetch,
    log: (line) => logs.push(JSON.parse(line)),
    now: () => Date.UTC(2026, 11, 15, 12, 0, 0),
  };
  return { logs, deps, fetches: () => fetches };
}

const req = (path: string, headers: Record<string, string> = {}) =>
  new Request(
    `https://docs.speechmatics.com/api/not-found?path=${encodeURIComponent(path)}`,
    { headers },
  );

test("parseLlmsTxt reads page entries with absolute URLs", () => {
  const pages = parseLlmsTxt(LLMS);
  assert.equal(pages.length, 5);
  assert.deepEqual(pages[1], {
    title: "Realtime diarization",
    url: "https://docs.speechmatics.com/speech-to-text/realtime/realtime-diarization.md",
    description: "Label who is speaking in a live transcript.",
  });
});

test("pathWords drops separators, stop words and duplicates", () => {
  assert.deepEqual(pathWords("speech-to-text/realtime/diarization"), [
    "speech",
    "text",
    "realtime",
    "diarization",
  ]);
  assert.deepEqual(pathWords("%E0%A4"), ["e0", "a4"]);
});

test("suggest ranks the closest pages first, at most three", () => {
  const pages = parseLlmsTxt(LLMS);
  const result = suggest("speech-to-text/realtime/diarization", pages);
  assert.equal(result[0].title, "Realtime diarization");
  assert.ok(result.length <= 3);
  assert.ok(
    !result.some((p) => p.title === "Languages"),
    "pages matching only common words are left out",
  );
  assert.deepEqual(suggest("zzz", pages), []);
});

test("missing .md: 404 Markdown with suggestions, search link and index", async () => {
  const { logs, deps } = setup(() => new Response(LLMS));
  const res = await handleNotFound(
    req("speech-to-text/realtime/diarization", {
      Accept: "text/markdown",
      "User-Agent": "Claude-User (claude-code/2.1)",
    }),
    deps,
  );
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("content-type"), "text/markdown; charset=utf-8");
  const body = await res.text();
  assert.match(body, /^# Page not found/);
  assert.ok(body.includes("/speech-to-text/realtime/realtime-diarization.md"));
  assert.ok(
    body.includes(
      "https://docs.speechmatics.com/retrieve?q=speech+text+realtime+diarization&src=404",
    ),
  );
  assert.ok(body.includes("https://docs.speechmatics.com/llms.txt"));

  assert.equal(logs[0].event, "not_found");
  assert.equal(logs[0].path, "speech-to-text/realtime/diarization");
  assert.equal(logs[0].suggestions, 2);
  assert.equal(logs[0].user_agent, "Claude-User (claude-code/2.1)");
});

test("without a Markdown Accept header the body is text/plain", async () => {
  const { deps } = setup(() => new Response(LLMS));
  const res = await handleNotFound(req("languages"), deps);
  assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8");
});

test("llms.txt unavailable: still a 404 with search link, and it is cached", async () => {
  const failing = setup(() => {
    throw new TypeError("fetch failed");
  });
  const res = await handleNotFound(req("models"), failing.deps);
  assert.equal(res.status, 404);
  const body = await res.text();
  assert.doesNotMatch(body, /Pages that may match/);
  assert.match(body, /src=404/);

  const cached = setup(() => new Response(LLMS));
  await handleNotFound(req("models"), cached.deps);
  await handleNotFound(req("languages"), cached.deps);
  assert.equal(cached.fetches(), 1, "llms.txt is fetched once");
});

test("odd paths are cleaned before logging and display", async () => {
  const { logs, deps } = setup(() => new Response(LLMS));
  const res = await handleNotFound(req("/a\nb\u202Ec.md"), deps);
  assert.equal(logs[0].path, "a b c");
  assert.doesNotMatch(await res.text(), /[\u202E]/u);
});

// --- page notes --------------------------------------------------------------

const PAGE = `# Models

Compare the Speechmatics models.

## Overview[\u200b](#overview "Direct link to Overview")

## Batch and Realtime models[\u200b](#batch-and-realtime-models "Direct link to Batch and Realtime models")

## Agent STT models[\u200b](#agent-stt-models "Direct link to Agent STT models")

## Models for \`medical\` use
`;

test("cleanHeading strips Docusaurus anchor links and formatting", () => {
  assert.equal(
    cleanHeading(
      '## Agent STT models[\u200b](#agent-stt-models "Direct link to Agent STT models")',
    ),
    "Agent STT models",
  );
  assert.equal(cleanHeading("## Use `diarization`"), "Use diarization");
});

test("exampleQueries: title plus first two specific headings", () => {
  assert.deepEqual(exampleQueries(PAGE), [
    "Models",
    "Batch and Realtime models",
    "Agent STT models",
  ]);
  assert.deepEqual(exampleQueries("# Quickstart\n\n## Install the SDK\n"), [
    "Quickstart",
    "Quickstart: Install the SDK",
  ]);
  assert.deepEqual(exampleQueries("no title"), []);
});

test("annotatePage adds front matter and the note once", () => {
  const once = annotatePage(PAGE);
  assert.ok(once.startsWith("---\nagent:\n  instructions: "));
  assert.ok(
    once.includes(
      '  endpoint: "https://docs.speechmatics.com/.well-known/search?q={query}"',
    ),
  );
  const lines = once.split("\n");
  const h1 = lines.indexOf("# Models");
  assert.ok(lines[h1 + 2].startsWith(PAGE_NOTE_START));
  assert.ok(
    once.includes(
      "[Agent STT models](https://docs.speechmatics.com/retrieve?q=Agent+STT+models&src=page)",
    ),
  );
  const links =
    once.match(/\(https:\/\/docs\.speechmatics\.com\/retrieve\?[^)]*\)/g) ?? [];
  assert.equal(links.length, 3);
  for (const link of links) {
    assert.doesNotMatch(
      link,
      /agent=|jtb=/,
      "example links carry no user data",
    );
  }
  assert.match(
    once,
    /Optional: add `&agent=<AI product[^`]*&jtb=<one sentence/,
  );
  assert.equal(annotatePage(once), once, "idempotent");
});
