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
import middleware, { markdownPath, wantsMarkdown } from "../middleware";
import { APIS, API_CATALOG_URL, apiCatalog } from "../src/api-catalog";
import {
  SKILL_NAME,
  aiCatalog,
  mcpServerCard,
  skillMarkdown,
  skillsIndex,
} from "../src/well-known";
import {
  PAGE_NOTE_START,
  annotatePage,
  cleanHeading,
  exampleQueries,
  llmsSection,
  sha256Digest,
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

test("markdownPath maps page URLs to their .md file", () => {
  assert.equal(markdownPath("/"), "/index.md");
  assert.equal(markdownPath("/speech-to-text"), "/speech-to-text.md");
  assert.equal(markdownPath("/speech-to-text/"), "/speech-to-text.md");
  assert.equal(
    markdownPath("/speech-to-text/realtime/quickstart"),
    "/speech-to-text/realtime/quickstart.md",
  );
  assert.equal(markdownPath("/llms.txt"), null);
  assert.equal(markdownPath("/models.md"), null);
  assert.equal(markdownPath("/img/logo.svg"), null);
});

test("wantsMarkdown only matches an Accept header that names text/markdown", () => {
  assert.equal(wantsMarkdown("text/markdown"), true);
  assert.equal(wantsMarkdown("text/markdown, text/html;q=0.9"), true);
  assert.equal(wantsMarkdown("Text/Markdown"), true);
  assert.equal(
    wantsMarkdown("text/html,application/xhtml+xml,*/*;q=0.8"),
    false,
  );
  assert.equal(wantsMarkdown("*/*"), false);
  assert.equal(wantsMarkdown(null), false);
});

test("middleware rewrites Markdown requests in place, leaves browsers alone", () => {
  const md = (path: string) =>
    middleware(
      new Request(`https://docs.speechmatics.com${path}`, {
        headers: { accept: "text/markdown" },
      }),
    );

  const home = md("/");
  assert.ok(home);
  assert.equal(home.status, 200);
  assert.equal(
    home.headers.get("x-middleware-rewrite"),
    "https://docs.speechmatics.com/index.md",
  );
  assert.equal(
    home.headers.get("content-type"),
    "text/markdown; charset=utf-8",
  );
  assert.equal(home.headers.get("vary"), "Accept");
  assert.equal(home.headers.get("location"), null);

  // Query strings are kept; a missing page is rewritten too and reaches the
  // .md rewrite to api/not-found.ts in vercel.json.
  assert.equal(
    md("/no-such-page?x=1")?.headers.get("x-middleware-rewrite"),
    "https://docs.speechmatics.com/no-such-page.md?x=1",
  );
  assert.equal(md("/models.md"), undefined);

  const browser = middleware(
    new Request("https://docs.speechmatics.com/", {
      headers: { accept: "text/html,application/xhtml+xml,*/*;q=0.8" },
    }),
  );
  assert.equal(browser, undefined);
});

test("apiCatalog is an RFC 9727 link set", () => {
  const catalog = apiCatalog();
  assert.ok(Array.isArray(catalog.linkset));
  assert.equal(catalog.linkset.length, APIS.length);
  for (const entry of catalog.linkset) {
    assert.equal(typeof entry.anchor, "string");
    const docs = entry["service-doc"] as { href: string }[];
    assert.ok(docs[0].href.startsWith("https://docs.speechmatics.com/"));
  }
  const batch = catalog.linkset.find((e) => String(e.anchor).includes("asr"));
  assert.deepEqual(batch?.["service-desc"], [
    {
      href: "https://docs.speechmatics.com/batch.yaml",
      type: "application/yaml",
    },
  ]);
  assert.deepEqual(batch?.status, [
    { href: "https://status.speechmatics.com" },
  ]);
});

test("llms.txt section links the API specs and the catalog", () => {
  assert.ok(llmsSection.includes("https://docs.speechmatics.com/batch.yaml"));
  assert.ok(llmsSection.includes("https://docs.speechmatics.com/mp-api.yaml"));
  assert.ok(llmsSection.includes(API_CATALOG_URL));
});

test("MCP server card has the SEP-2127 required fields", () => {
  assert.equal(
    mcpServerCard.$schema,
    "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
  );
  assert.match(mcpServerCard.name, /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
  assert.match(mcpServerCard.version, /^\d+\.\d+\.\d+$/);
  assert.ok(
    mcpServerCard.description.length >= 1 &&
      mcpServerCard.description.length <= 100,
  );
  assert.deepEqual(mcpServerCard.remotes, [
    { type: "streamable-http", url: "https://speechmatics.mcp.kapa.ai" },
  ]);
});

test("skill file and skills index match, with a sha256 digest", () => {
  const frontMatter = skillMarkdown.match(
    /^---\nname: (.+)\ndescription: (.+)\n---\n/,
  );
  assert.ok(frontMatter, "SKILL.md starts with name/description front matter");
  assert.equal(frontMatter[1], SKILL_NAME);
  assert.match(SKILL_NAME, /^[a-z0-9-]{1,64}$/);
  assert.ok(frontMatter[2].length <= 1024);

  const digest = sha256Digest(skillMarkdown);
  assert.match(digest, /^sha256:[0-9a-f]{64}$/);
  const index = skillsIndex(digest);
  assert.equal(
    index.$schema,
    "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
  );
  assert.equal(index.skills[0].name, SKILL_NAME);
  assert.equal(index.skills[0].type, "skill-md");
  assert.equal(index.skills[0].digest, digest);
  assert.ok(index.skills[0].url.endsWith(`/${SKILL_NAME}/SKILL.md`));
});

test("AI catalog entries have an identifier, name, type and URL", () => {
  const catalog = aiCatalog(sha256Digest(skillMarkdown));
  assert.equal(typeof catalog.specVersion, "string");
  assert.equal(typeof catalog.host.displayName, "string");
  assert.ok(catalog.entries.length > 0);
  for (const entry of catalog.entries) {
    assert.match(entry.identifier, /^urn:air:docs\.speechmatics\.com:/);
    assert.ok(entry.displayName);
    assert.match(entry.type, /^application\//);
    assert.ok(
      entry.url.startsWith("https://docs.speechmatics.com/.well-known/"),
    );
  }
});
