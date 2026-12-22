import type { Nodes } from "mdast";
import { markdownSectionRedirects } from "../scripts/redirects/markdown-sections";

const destinations = new Map(
  markdownSectionRedirects.map(({ source, destination }) => [
    source,
    destination,
  ]),
);

// The llms-txt plugin appends .md to routes ending in a slash. Fix the
// resulting link nodes before it writes individual pages and llms-full.txt.
export function remarkSectionLinks() {
  return function visit(node: Nodes): void {
    if (node.type === "link") {
      const [path] = node.url.split(/[?#]/, 1);
      const target = destinations.get(path);
      if (target) node.url = target + node.url.slice(path.length);
    }
    if ("children" in node) node.children.forEach(visit);
  };
}
