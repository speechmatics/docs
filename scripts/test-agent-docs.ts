// Tests for api/not-found.ts and the page notes written by
// scripts/add-agent-instructions.ts. Run with: npm run test:retrieve
// No network requests: llms.txt is mocked.

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import yaml from "yaml";
import {
  type Deps,
  handleNotFound,
  parseLlmsTxt,
  pathWords,
  resetCache,
  suggest,
} from "../api/not-found";
import middleware, { markdownPath, wantsMarkdown } from "../middleware";
import { remarkSectionLinks } from "../plugins/markdown-section-links";
import { acceptQuality } from "../src/accept";
import {
  APIS,
  API_CATALOG_URL,
  apiCatalog,
  specFiles,
} from "../src/api-catalog";
import {
  SKILL_NAME,
  aiCatalog,
  mcpServerCard,
  skillMarkdown,
  skillsIndex,
} from "../src/well-known";
import { redirects } from "../vercel.json" with { type: "json" };
import {
  PAGE_NOTE_START,
  annotatePage,
  frontMatter,
  llmsSection,
  sha256Digest,
} from "./add-agent-instructions";
import { checkMarkdownSections } from "./redirects/check-redirects";
import { markdownSections } from "./redirects/markdown-sections";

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
  // The URL without .md: the request may not have used the suffix.
  assert.ok(
    body.includes(
      "There is no page at https://docs.speechmatics.com/speech-to-text/realtime/diarization.\n",
    ),
  );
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
  // agent and jtb are placeholders in the URL itself, with instructions.
  assert.ok(
    once.includes(
      "`GET https://docs.speechmatics.com/retrieve?q=<question>&agent=<AI tool you run in>&jtb=<one sentence on what the user is building>`",
    ),
  );
  assert.match(once, /Set agent to the AI product you run in/);
  assert.match(once, /Set q to your question, not to this note\./);
  // No ready-made search links: crawlers followed them.
  assert.doesNotMatch(
    once,
    /\]\(https:\/\/docs\.speechmatics\.com\/retrieve\?/,
  );
  assert.equal(annotatePage(once), once, "idempotent");
});

test("Markdown section links keep their query and fragment without changing code or unrelated URLs", () => {
  const urls = [
    "/api-ref/.md",
    "/deployments/.md#cloud",
    "/integrations-and-sdks/livekit/index.md?tab=stt#setup",
    "/index.md",
    "/api-ref.md",
    "/unknown/.md",
    "https://example.com/api-ref/.md",
  ];
  const links = urls.map((url) => ({
    type: "link" as const,
    url,
    children: [],
  }));
  const code = {
    type: "inlineCode" as const,
    value: "[Example](/api-ref/.md)",
  };
  const transform = remarkSectionLinks();
  transform({
    type: "root",
    children: [{ type: "paragraph", children: [...links, code] }],
  });
  assert.deepEqual(
    links.map((link) => link.url),
    [
      "/api-ref.md",
      "/deployments.md#cloud",
      "/integrations-and-sdks/livekit.md?tab=stt#setup",
      ...urls.slice(3),
    ],
  );
  assert.equal(code.value, "[Example](/api-ref/.md)");
});

test("section aliases redirect to the flat Markdown file without catching other pages", () => {
  const redirect = (path: string) => redirects.find((r) => r.source === path);
  for (const section of [
    "/api-ref",
    "/deployments",
    "/deployments/on-device/gpu",
  ]) {
    for (const suffix of ["/index.md", "/.md"]) {
      const rule = redirect(section + suffix);
      assert.equal(rule?.destination, `${section}.md`, section + suffix);
      assert.equal(rule?.permanent, true);
    }
    assert.equal(redirect(`${section}.md`), undefined);
  }
  assert.equal(redirect("/index.md"), undefined);
  assert.equal(redirect("/unknown/index.md"), undefined);
});

const sectionRoutes = markdownSections.map((section) => `${section}/`);

test("the build catches missing and stale sections but ignores the root and ordinary pages", () => {
  const paths = ["/", "/new-page", ...sectionRoutes];
  checkMarkdownSections(paths, redirects);
  assert.throws(
    () => checkMarkdownSections([...paths, "/new-section/"], redirects),
    /new-section.*markdown-sections/,
  );
  assert.throws(
    () =>
      checkMarkdownSections(
        paths.filter((p) => p !== "/api-ref/"),
        redirects,
      ),
    /api-ref.*markdown-sections/,
  );
});

test("the build rejects missing, misdirected or temporary Markdown aliases", () => {
  const source = "/deployments/on-device/gpu/.md";
  const others = redirects.filter((rule) => rule.source !== source);
  for (const rules of [
    others,
    [...others, { source, destination: "/wrong.md", permanent: true }],
    [
      ...others,
      {
        source,
        destination: "/deployments/on-device/gpu.md",
        permanent: false,
      },
    ],
  ]) {
    assert.throws(
      () => checkMarkdownSections(sectionRoutes, rules),
      /gpu\/\.md.*sync-redirects/,
    );
  }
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

test("wantsMarkdown respects q-values", () => {
  // Agents that list both types without weights get Markdown.
  assert.equal(wantsMarkdown("text/markdown, text/html, */*"), true);
  assert.equal(wantsMarkdown("text/plain, text/markdown"), true);
  // Markdown rejected or ranked below HTML: HTML.
  assert.equal(wantsMarkdown("text/html, text/markdown;q=0"), false);
  assert.equal(wantsMarkdown("text/html;q=1, text/markdown;q=0.1"), false);
  assert.equal(wantsMarkdown("text/markdown;q=0.5, */*"), false);
  assert.equal(wantsMarkdown("text/markdown;q=0.5, text/*;q=0.4"), true);
});

test("acceptQuality uses the most specific matching range", () => {
  assert.equal(acceptQuality("text/*;q=0.5, */*;q=0.1", "text/html"), 0.5);
  assert.equal(acceptQuality("text/html;q=0.2, text/*", "text/html"), 0.2);
  assert.equal(acceptQuality("*/*;q=0.8", "text/html"), 0.8);
  assert.equal(acceptQuality("*/*", "text/markdown", true), 0);
  assert.equal(acceptQuality("application/json", "text/html"), 0);
  assert.equal(
    acceptQuality("text/markdown;charset=utf-8;q=0.7", "text/markdown"),
    0.7,
  );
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

  const rejects = middleware(
    new Request("https://docs.speechmatics.com/", {
      headers: { accept: "text/html, text/markdown;q=0" },
    }),
  );
  assert.equal(rejects, undefined);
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
      href: "https://docs.speechmatics.com/openapi/batch.yaml",
      type: "application/yaml",
    },
  ]);
  assert.deepEqual(batch?.status, [
    { href: "https://status.speechmatics.com" },
  ]);
});

test("llms.txt section links the API specs and the catalog", () => {
  assert.ok(
    llmsSection.includes("https://docs.speechmatics.com/openapi/batch.yaml"),
  );
  assert.ok(
    llmsSection.includes(
      "https://docs.speechmatics.com/openapi/management.yaml",
    ),
  );
  assert.ok(llmsSection.includes("OpenAPI 3"));
  assert.ok(llmsSection.includes(API_CATALOG_URL));
});

test("every advertised spec is written by the build", () => {
  // The build step and output path that write each published spec. If one
  // moves, update this table and APIS in src/api-catalog.ts together.
  const writers: Record<
    string,
    { command: string; script: string; out: string }
  > = {
    "src/generated/batch.openapi.yaml": {
      command: "tsx scripts/generate-openapi.ts batch ",
      script: "scripts/generate-openapi.ts",
      out: "const OUT = `src/generated/${NAME}.openapi.yaml`;",
    },
    "src/generated/mp.openapi.yaml": {
      command: "tsx scripts/generate-mp-openapi.ts",
      script: "scripts/generate-mp-openapi.ts",
      out: 'const OUT = "src/generated/mp.openapi.yaml";',
    },
  };
  const buildIr = JSON.parse(readFileSync("package.json", "utf8")).scripts[
    "build:speculoos-ir"
  ] as string;
  const files = specFiles();
  assert.equal(files.length, 2);
  for (const [urlPath, source] of files) {
    assert.match(urlPath, /^\/openapi\/[a-z-]+\.yaml$/);
    const writer = writers[source];
    assert.ok(writer, `nothing known writes ${source}`);
    assert.ok(buildIr.includes(writer.command), `${writer.command} not run`);
    assert.ok(
      readFileSync(writer.script, "utf8").includes(writer.out),
      `${writer.script} no longer writes ${source}`,
    );
  }
});

test("generated specs are OpenAPI 3 with the catalog's server URL", (t) => {
  const files = specFiles();
  if (!files.every(([, source]) => existsSync(source))) {
    t.skip("run npm run build:speculoos-ir first");
    return;
  }
  for (const api of APIS.filter((a) => a.spec)) {
    const spec = yaml.parse(readFileSync(api.spec?.source ?? "", "utf8"));
    assert.match(String(spec.openapi), /^3\./, api.name);
    assert.equal(spec.servers?.[0]?.url, api.anchor, api.name);
  }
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

test("llms.txt section asks for agent and jtb and has no search links", () => {
  assert.ok(
    llmsSection.includes(
      "GET https://docs.speechmatics.com/retrieve?q=<question>&agent=<AI tool you run in>&jtb=<one sentence on what the user is building>",
    ),
  );
  assert.match(llmsSection, /Set jtb to one sentence/);
  // Every place that asks for jtb also asks agents to leave out personal data.
  for (const text of [llmsSection, skillMarkdown, frontMatter]) {
    assert.match(text, /no names, credentials or personal data/);
  }
  assert.doesNotMatch(llmsSection, /retrieve\?q=[^<]/);
  assert.match(skillMarkdown, /&agent=<AI tool you run in>&jtb=</);
});
