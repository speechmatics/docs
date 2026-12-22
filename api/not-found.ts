// GET /<path>.md for a Markdown page that doesn't exist (rewritten here in
// vercel.json; Vercel serves existing files before applying rewrites).
//
// Agents often guess page URLs. Instead of the HTML 404 page, this returns a
// real 404 with a short Markdown body: up to three pages from llms.txt whose
// title, URL or description match words in the requested path, a ready-made
// search link, and the index. Extensionless requests that ask for Markdown
// are rewritten to /<path>.md by middleware.ts, so they end up here too.
//
// Query params:
//   path  the requested path without ".md", from the rewrite
//
// One JSON log line per request (event "not_found"). No IP addresses.

import { namesMarkdown } from "../src/accept";
import { LLMS_TXT_URL, SITE, searchLink } from "../src/agent-instructions";

const MAX_PATH_LENGTH = 300;
const MAX_USER_AGENT_LENGTH = 256;
const MAX_SUGGESTIONS = 3;
const LLMS_CACHE_MS = 10 * 60 * 1000;
const LLMS_TIMEOUT_MS = 2000;

const STOP_WORDS = new Set([
  "md",
  "index",
  "docs",
  "doc",
  "the",
  "and",
  "for",
  "with",
  "how",
  "to",
  "of",
  "in",
  "a",
  "an",
]);

export interface PageEntry {
  title: string;
  url: string;
  description: string;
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

const UNSAFE_CHARS = /[\p{Cc}\p{Cf}\u2028\u2029]/gu;

function clean(value: string | null | undefined, maxLength: number) {
  if (value == null) return null;
  const cleaned = value.replace(UNSAFE_CHARS, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  return Array.from(cleaned).slice(0, maxLength).join("");
}

// "- [Title](/path.md): Description" lines from llms.txt.
export function parseLlmsTxt(text: string): PageEntry[] {
  const pages: PageEntry[] = [];
  for (const line of text.split("\n")) {
    const match = line.match(/^- \[([^\]]+)\]\(([^)\s]+)\)(?::\s*(.*))?$/);
    if (!match) continue;
    const [, title, href, description = ""] = match;
    pages.push({
      title,
      url: new URL(href, SITE).toString(),
      description: description.trim(),
    });
  }
  return pages;
}

function words(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
}

export function pathWords(path: string): string[] {
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {}
  return [...new Set(words(decoded))];
}

const SECTION_BOOST = 0.5;

// Number of leading path segments the request and a page URL share.
function sharedSegments(path: string, pageUrl: string): number {
  const wanted = path.split("/").filter(Boolean);
  const page = new URL(pageUrl).pathname
    .replace(/\.md$/, "")
    .split("/")
    .filter(Boolean);
  let n = 0;
  while (n < wanted.length && n < page.length && wanted[n] === page[n]) n++;
  return n;
}

// Only pages scoring at least this share of the best match are suggested.
const MIN_SHARE_OF_BEST = 0.4;

// Pages scored by the path words found in their title (x3), URL (x2) and
// description (x1). Each word is weighted by how rare it is across all pages
// (inverse document frequency), so words in almost every URL, such as
// "speech" and "text", count for little. Weak matches are left out.
export function suggest(
  path: string,
  pages: PageEntry[],
  limit = MAX_SUGGESTIONS,
): PageEntry[] {
  const wanted = pathWords(path);
  if (wanted.length === 0 || pages.length === 0) return [];

  const indexed = pages.map((page) => ({
    page,
    title: new Set(words(page.title)),
    url: new Set(words(new URL(page.url).pathname)),
    description: new Set(words(page.description)),
  }));
  const weight = new Map<string, number>();
  for (const w of wanted) {
    const df = indexed.filter(
      (p) => p.title.has(w) || p.url.has(w) || p.description.has(w),
    ).length;
    weight.set(w, Math.log((pages.length + 1) / (df + 1)));
  }

  const scored = indexed
    .map(({ page, title, url, description }) => {
      let score = 0;
      for (const w of wanted) {
        const fields =
          (title.has(w) ? 3 : 0) +
          (url.has(w) ? 2 : 0) +
          (description.has(w) ? 1 : 0);
        score += fields * (weight.get(w) ?? 0);
      }
      // Small boost for pages in the same URL section as the request, so
      // /speech-to-text/translation prefers speech-to-text pages.
      if (score > 0) score += SECTION_BOOST * sharedSegments(path, page.url);
      return { page, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score);

  const best = scored[0]?.score ?? 0;
  return scored
    .filter(({ score }) => score >= best * MIN_SHARE_OF_BEST)
    .slice(0, limit)
    .map(({ page }) => page);
}

export function renderNotFound(path: string, suggestions: PageEntry[]) {
  const query = pathWords(path).join(" ");
  const lines = [
    "# Page not found",
    "",
    // No ".md": the request may have been for /<path> with Accept:
    // text/markdown (rewritten here by middleware.ts), and this function can't
    // tell which form was asked for.
    `There is no page at ${SITE}/${path}.`,
    "",
  ];
  if (suggestions.length > 0) {
    lines.push("## Pages that may match", "");
    for (const page of suggestions) {
      lines.push(
        page.description
          ? `- [${page.title}](${page.url}): ${page.description}`
          : `- [${page.title}](${page.url})`,
      );
    }
    lines.push("");
  }
  lines.push("## Search these docs", "");
  if (query) lines.push(`- Search for "${query}": ${searchLink(query, "404")}`);
  lines.push(`- Index of all pages: ${LLMS_TXT_URL}`, "");
  return lines.join("\n");
}

let llmsCache: { pages: PageEntry[]; at: number } | null = null;

async function loadPages(origin: string, deps: Deps): Promise<PageEntry[]> {
  const now = deps.now();
  if (llmsCache && now - llmsCache.at < LLMS_CACHE_MS) return llmsCache.pages;
  try {
    const response = await deps.fetch(new URL("/llms.txt", origin), {
      signal: AbortSignal.timeout(LLMS_TIMEOUT_MS),
    });
    if (!response.ok) return llmsCache?.pages ?? [];
    const pages = parseLlmsTxt(await response.text());
    llmsCache = { pages, at: now };
    return pages;
  } catch {
    return llmsCache?.pages ?? [];
  }
}

export function resetCache() {
  llmsCache = null;
}

export async function handleNotFound(
  request: Request,
  deps: Deps = defaultDeps,
): Promise<Response> {
  const url = new URL(request.url);
  const rawPath =
    url.searchParams.get("path") ?? url.pathname.replace(/\.md$/, "");
  const path = (clean(rawPath, MAX_PATH_LENGTH) ?? "")
    .replace(/^\/+/, "")
    .replace(/\.md$/, "");

  const pages = await loadPages(url.origin, deps);
  const suggestions = suggest(path, pages);

  const accept = request.headers.get("accept") ?? "";
  const type = namesMarkdown(accept) ? "text/markdown" : "text/plain";

  deps.log(
    JSON.stringify({
      event: "not_found",
      timestamp: new Date(deps.now()).toISOString(),
      path,
      suggestions: suggestions.length,
      user_agent: clean(
        request.headers.get("user-agent"),
        MAX_USER_AGENT_LENGTH,
      ),
    }),
  );

  return new Response(renderNotFound(path, suggestions), {
    status: 404,
    headers: {
      "Content-Type": `${type}; charset=utf-8`,
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
      Vary: "Accept",
    },
  });
}

export default {
  fetch: (request: Request) => handleNotFound(request),
};
