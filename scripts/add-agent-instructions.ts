// Post-build step: tells AI agents about the docs search API (/retrieve).
//
// - Adds a "Search these docs" section near the top of llms.txt and
//   llms-full.txt (agents often read only the start of a long file).
// - On every generated Markdown page:
//   - adds `agent:` YAML front matter (Cloudflare "Search for Agents"
//     convention) pointing at /.well-known/search, and
//   - adds a short note under the title with ready-to-open example searches
//     built from the page title and headings.
// - Writes /.well-known/api-catalog (RFC 9727) from src/api-catalog.ts. The
//   llms.txt section links the published API specs and the catalog.
// - Writes the MCP server card, Agent Skills index and skill, and AI Catalog
//   from src/well-known.ts.
//
// The llms-txt plugin has no option for custom content at the top of its
// output, so this runs after `docusaurus build`. Usage:
//   tsx scripts/add-agent-instructions.ts [buildDir]

import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  AGENT_META,
  AI_TOOLS_URL,
  LLMS_TXT_URL,
  MCP_SERVER_URL,
  OPTIONAL_ATTRIBUTION,
  SEARCH_DETAILS,
  SEARCH_SUMMARY,
  SEARCH_TEMPLATE,
  SEARCH_TIP,
  WELL_KNOWN_SEARCH_TEMPLATE,
  searchLink,
} from "../src/agent-instructions";
import {
  API_CATALOG_PATH,
  API_CATALOG_URL,
  apiCatalog,
  specList,
} from "../src/api-catalog";
import {
  AI_CATALOG_PATH,
  MCP_SERVER_CARD_PATH,
  SKILLS_INDEX_PATH,
  SKILL_PATH,
  aiCatalog,
  mcpServerCard,
  skillMarkdown,
  skillsIndex,
} from "../src/well-known";

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

// Agent Skills digest format: sha256 of the file's bytes, as hex.
export function sha256Digest(content: string): string {
  return `sha256:${createHash("sha256").update(content, "utf8").digest("hex")}`;
}

export const LLMS_HEADING = "## Search these docs";
export const llmsSection = `${LLMS_HEADING}

\`GET ${SEARCH_TEMPLATE}\` ${SEARCH_SUMMARY} ${SEARCH_DETAILS} ${SEARCH_TIP}

Examples:

- ${searchLink("How do I enable speaker diarization in realtime transcription?", "llms")}
- ${searchLink("Which languages does Melia 1 support?", "llms")}
- ${searchLink("Batch transcription quickstart in Python", "llms")}

${OPTIONAL_ATTRIBUTION}

The same search is also served at \`${WELL_KNOWN_SEARCH_TEMPLATE}\`, which returns Markdown.

MCP server for coding tools (Claude Code, Codex, Cursor, VS Code): ${MCP_SERVER_URL}. Setup: ${AI_TOOLS_URL}.md

API specs (Swagger 2.0, YAML):

${specList()}

All APIs, including the WebSocket APIs: ${API_CATALOG_URL} (RFC 9727 API catalog).

`;

export const PAGE_NOTE_START = "> Search these docs:";

// Headings that make poor search queries on their own.
const GENERIC_HEADINGS = new Set([
  "overview",
  "introduction",
  "example",
  "examples",
  "next steps",
  "prerequisites",
  "summary",
  "see also",
  "related",
  "resources",
  "faq",
  "faqs",
  "notes",
  "note",
]);

// Docusaurus headings in the generated Markdown end with an anchor link:
// `## Agent STT models[\u200b](#agent-stt-models "Direct link to Agent STT models")`
export function cleanHeading(raw: string): string {
  return raw
    .replace(/^#+\s*/, "")
    .replace(/\[\u200b?\]\(#[^)]*\)\s*$/u, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[`*_]/g, "")
    .replace(/\u200b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Up to three example searches for a page: its title, then "title: heading"
// for the first two specific H2 headings.
export function exampleQueries(content: string): string[] {
  const lines = content.split("\n");
  const title = cleanHeading(lines.find((l) => l.startsWith("# ")) ?? "");
  if (!title) return [];

  const queries = [title];
  for (const line of lines) {
    if (queries.length >= 3) break;
    if (!line.startsWith("## ")) continue;
    const heading = cleanHeading(line);
    if (!heading || GENERIC_HEADINGS.has(heading.toLowerCase())) continue;
    const query = heading.toLowerCase().includes(title.toLowerCase())
      ? heading
      : `${title}: ${heading}`;
    if (!queries.includes(query)) queries.push(query);
  }
  return queries;
}

export function pageNote(content: string): string {
  const examples = exampleQueries(content)
    .map((q) => `[${q.replace(/[[\]]/g, "")}](${searchLink(q, "page")})`)
    .join(", ");
  const exampleText = examples ? ` Examples: ${examples}.` : "";
  return `${PAGE_NOTE_START} \`GET ${SEARCH_TEMPLATE}\` ${SEARCH_SUMMARY} ${SEARCH_DETAILS}${exampleText} ${OPTIONAL_ATTRIBUTION} Full index: ${LLMS_TXT_URL}

`;
}

// JSON strings are valid YAML double-quoted scalars.
export const frontMatter = `---
agent:
${Object.entries(AGENT_META)
  .map(([key, value]) => `  ${key}: ${JSON.stringify(value)}`)
  .join("\n")}
---

`;

export function addFrontMatter(content: string): string {
  if (content.startsWith("---\n")) return content;
  return frontMatter + content;
}

// Insert `block` after the leading H1 and, if present, the blockquote that
// follows it. Falls back to the top of the file. `key` makes it idempotent.
export function insertAfterHeader(content: string, block: string, key: string) {
  if (content.includes(key)) return content;
  const lines = content.split("\n");
  if (!lines[0]?.startsWith("# ")) return block + content;

  let i = 1;
  while (i < lines.length && lines[i].trim() === "") i++;
  if (lines[i]?.startsWith(">")) {
    while (i < lines.length && lines[i].startsWith(">")) i++;
    while (i < lines.length && lines[i].trim() === "") i++;
  }
  return [...lines.slice(0, i), block + lines.slice(i).join("\n")].join("\n");
}

export function annotatePage(content: string): string {
  return addFrontMatter(
    insertAfterHeader(content, pageNote(content), PAGE_NOTE_START),
  );
}

async function findMarkdownFiles(dir: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    // Skip .well-known: its SKILL.md is not a docs page and has a digest.
    if (entry.isDirectory() && entry.name === ".well-known") continue;
    if (entry.isDirectory()) files.push(...(await findMarkdownFiles(full)));
    else if (entry.isFile() && entry.name.endsWith(".md")) files.push(full);
  }
  return files;
}

async function update(file: string, transform: (content: string) => string) {
  const before = await readFile(file, "utf8");
  const after = transform(before);
  if (after === before) return false;
  await writeFile(file, after);
  return true;
}

async function main() {
  const buildDir = path.resolve(process.argv[2] ?? "build");

  for (const name of ["llms.txt", "llms-full.txt"]) {
    const file = path.join(buildDir, name);
    try {
      await update(file, (c) =>
        insertAfterHeader(c, llmsSection, LLMS_HEADING),
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      console.warn(`[agent-instructions] ${name} not found, skipped`);
    }
  }

  // Discovery files under /.well-known. Content types are set in vercel.json.
  const skillDigest = sha256Digest(skillMarkdown);
  const wellKnown: [string, string][] = [
    [API_CATALOG_PATH, json(apiCatalog())],
    [MCP_SERVER_CARD_PATH, json(mcpServerCard)],
    [SKILL_PATH, skillMarkdown],
    [SKILLS_INDEX_PATH, json(skillsIndex(skillDigest))],
    [AI_CATALOG_PATH, json(aiCatalog(skillDigest))],
  ];
  for (const [urlPath, content] of wellKnown) {
    const file = path.join(buildDir, ...urlPath.split("/"));
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }

  const pages = await findMarkdownFiles(buildDir);
  let updated = 0;
  for (const file of pages) {
    if (await update(file, annotatePage)) updated++;
  }
  console.log(
    `[agent-instructions] llms.txt section and ${wellKnown.length} /.well-known files added; ${updated}/${pages.length} Markdown pages noted`,
  );
}

// Run only when executed as a script, so tests can import the helpers.
if (process.argv[1]?.includes("add-agent-instructions")) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
