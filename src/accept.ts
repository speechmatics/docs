// Accept header parsing shared by middleware.ts and the api/ functions, so
// they all honour q-values the same way (text/markdown;q=0 means "not
// Markdown").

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

// True when the client names text/markdown itself with q above 0. A */* that
// covers it doesn't count, or every curl request would be labelled Markdown.
export function namesMarkdown(accept: string | null): boolean {
  return acceptQuality(accept ?? "", "text/markdown", true) > 0;
}
