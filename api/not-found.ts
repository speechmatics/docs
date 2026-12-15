// GET /<path>.md for a Markdown page that doesn't exist (rewritten here in
// vercel.json; Vercel serves existing files before applying rewrites).
//
// Agents often guess page URLs. Instead of the HTML 404 page, this returns a
// real 404 with a short Markdown body: up to three pages from llms.txt whose
// title, URL or description match words in the requested path, a ready-made
// search link, and the index. Extensionless requests that ask for Markdown
// are redirected to /<path>.md by middleware.ts, so they end up here too.
//
// Query params:
//   path  the requested path without ".md", from the rewrite
//
// One JSON log line per request (event "not_found"). No IP addresses.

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

// Pages scored by how many path words appear in their title (x3), URL (x2)
// and description (x1). Pages with no matching word are left out.
export function suggest(
  path: string,
  pages: PageEntry[],
  limit = MAX_SUGGESTIONS,
): PageEntry[] {
  const wanted = pathWords(path);
  if (wanted.length === 0) return [];
  return pages
    .map((page) => {
      const title = new Set(words(page.title));
      const url = new Set(words(new URL(page.url).pathname));
      const description = new Set(words(page.description));
      let score = 0;
      for (const w of wanted) {
        if (title.has(w)) score += 3;
        if (url.has(w)) score += 2;
        if (description.has(w)) score += 1;
      }
      return { page, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ page }) => page);
}

export function renderNotFound(path: string, suggestions: PageEntry[]) {
  const query = pathWords(path).join(" ");
  const lines = [
    "# Page not found",
    "",
    `There is no page at ${SITE}/${path}.md.`,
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
  const type = accept.toLowerCase().includes("text/markdown")
    ? "text/markdown"
    : "text/plain";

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
