// Markdown content negotiation. A page request that prefers Markdown
// (Accept: text/markdown, not outranked by text/html) gets the page's .md version at the same URL, with
// status 200 and Content-Type text/markdown. Browsers, which don't ask for
// Markdown, get the HTML page unchanged.
//
// The page is rewritten, not redirected, so agents keep the URL they asked
// for. "/" serves /index.md (the homepage). Section index pages such as
// /speech-to-text have a flat sibling file (/speech-to-text.md) in the build.
// A page that doesn't exist ends up at api/not-found.ts, through the .md
// rewrite in vercel.json, and gets a Markdown 404.

export const MARKDOWN_TYPE = "text/markdown; charset=utf-8";

// Path of the Markdown version of a page, or null when the request should
// pass through unchanged.
export function markdownPath(pathname: string): string | null {
  // Paths with a file extension (including .md itself) are left alone.
  if (/\.[a-zA-Z0-9]+$/.test(pathname)) return null;
  const clean = pathname.replace(/\/+$/, "");
  return clean === "" ? "/index.md" : `${clean}.md`;
}

// Quality (q) an Accept header gives `type`: from its most specific matching
// media range (type, then major/*, then */* unless `exactOnly`), 0 if none.
export function acceptQuality(
  accept: string,
  type: string,
  exactOnly = false,
): number {
  const major = type.split("/")[0];
  let specificity = -1;
  let quality = 0;
  for (const part of accept.toLowerCase().split(",")) {
    const [range, ...params] = part.split(";").map((p) => p.trim());
    const level =
      range === type
        ? 2
        : exactOnly
          ? -1
          : range === `${major}/*`
            ? 1
            : range === "*/*"
              ? 0
              : -1;
    if (level < 0 || level < specificity) continue;
    let q = 1;
    for (const param of params) {
      const [key, value] = param.split("=").map((p) => p.trim());
      if (key === "q") {
        const parsed = Number.parseFloat(value ?? "");
        q = Number.isFinite(parsed) ? Math.min(Math.max(parsed, 0), 1) : 1;
      }
    }
    quality = level > specificity ? q : Math.max(quality, q);
    specificity = level;
  }
  return quality;
}

// Markdown only when the client names text/markdown itself (a */* that
// covers it doesn't count, or curl would get Markdown), with q above 0 and at
// least as high as text/html's.
export function wantsMarkdown(accept: string | null): boolean {
  if (!accept) return false;
  const markdown = acceptQuality(accept, "text/markdown", true);
  return markdown > 0 && markdown >= acceptQuality(accept, "text/html");
}

export default function middleware(request: Request): Response | undefined {
  if (!wantsMarkdown(request.headers.get("accept"))) return;

  const url = new URL(request.url);
  const path = markdownPath(url.pathname);
  if (!path) return;
  url.pathname = path;

  // Same as rewrite() from @vercel/functions: x-middleware-rewrite serves the
  // destination in place, and the other headers are added to the response.
  return new Response(null, {
    headers: {
      "x-middleware-rewrite": url.toString(),
      "Content-Type": MARKDOWN_TYPE,
      Vary: "Accept",
    },
  });
}

export const config = {
  // /retrieve, /.well-known/ and /api/ are excluded so agent search requests
  // skip the middleware: /retrieve and /.well-known/search are rewritten to
  // the api/retrieve.ts function in vercel.json and must not be rewritten to
  // /retrieve.md or /.well-known/search.md.
  matcher: ["/((?!assets/|img/|js/|search/|api/|retrieve$|\\.well-known/).*)"],
};
