import { redirects } from "../../vercel.json" with { type: "json" };
import {
  markdownSectionRedirects,
  markdownSections,
} from "./markdown-sections";
import oldSiteRoutes from "./old-site-routes.json" with { type: "json" };
import superOldSiteRoutes from "./super-old-site-routes.json" with {
  type: "json",
};

export function checkMarkdownSections(
  paths: string[],
  rules: typeof redirects,
) {
  // Docusaurus gives section indexes a trailing slash. Check them before
  // normalizePath makes them indistinguishable from ordinary pages.
  const sections = new Set(
    paths.filter((p) => p !== "/" && p.endsWith("/")).map(normalizePath),
  );
  for (const section of sections) {
    if (!markdownSections.includes(section)) {
      throw new Error(
        `Missing section ${section}. Add it to markdown-sections.ts and run npm run sync-redirects.`,
      );
    }
  }
  for (const section of markdownSections) {
    if (!sections.has(section)) {
      throw new Error(
        `Stale section ${section}. Remove it from markdown-sections.ts and run npm run sync-redirects.`,
      );
    }
  }
  for (const { source, destination } of markdownSectionRedirects) {
    const rule = rules.find((r) => r.source === source);
    if (rule?.destination !== destination || !rule.permanent) {
      throw new Error(
        `Expected a permanent redirect from ${source} to ${destination}. Run npm run sync-redirects.`,
      );
    }
  }
}

export function checkRedirects([...newSitePaths]: string[]) {
  checkMarkdownSections(newSitePaths, redirects);
  newSitePaths = newSitePaths.map(normalizePath);

  const vercelRedirects = Object.fromEntries(
    redirects.map((redirect) => [
      normalizePath(redirect.source),
      normalizePath(redirect.destination),
    ]),
  );

  // Check Vercel.json and ensure it has an entry for each old site path
  // and that the target exists in newSitePaths
  for (const oldRoute of oldSiteRoutes.map(normalizePath)) {
    const dest = vercelRedirects[oldRoute] ?? oldRoute;

    if (!newSitePaths.includes(dest)) {
      if (dest.startsWith("https://")) {
        continue;
      }

      throw new Error(
        `Target redirect ${vercelRedirects[oldRoute]} does not exist for old URL ${oldRoute}`,
      );
    }
  }

  // Check the same as above for the super old routes
  for (const superOldRoute of superOldSiteRoutes.map(normalizePath)) {
    if (!vercelRedirects[superOldRoute]) {
      throw new Error(`Missing redirect for ${superOldRoute}`);
    }

    if (vercelRedirects[superOldRoute].startsWith("https://")) {
      continue;
    }

    if (!newSitePaths.includes(vercelRedirects[superOldRoute])) {
      throw new Error(
        `Target redirect ${vercelRedirects[superOldRoute]} does not exist for old URL ${superOldRoute}`,
      );
    }
  }
}

export function normalizePath(path: string) {
  if (path === "/") return path;
  return path.replace(/#.*$/, "").replace(/\/$/, "");
}
