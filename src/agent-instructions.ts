// Wording for the docs search API as shown to AI agents. Shared by the hidden
// note and <head> tags in src/theme/Root.tsx, by
// scripts/add-agent-instructions.ts (llms.txt, llms-full.txt and the note and
// front matter on every Markdown page) and by the skill in src/well-known.ts,
// so they all stay consistent.
//
// The agent and jtb placeholders are part of the URL, with explicit
// instructions for filling them in. With that wording most agent calls set
// both. When they moved to a separate "Optional:" sentence and the notes
// carried ready-made example links instead, almost none did, and the example
// links were followed mostly by crawlers (each costing a Kapa query). So the
// notes carry no example links.
//
// Agents have also sent a note back as the search query, so the instructions
// say q is their own question.

export const SITE = "https://docs.speechmatics.com";
export const LLMS_TXT_URL = `${SITE}/llms.txt`;

export const RETRIEVE_ENDPOINT = `${SITE}/retrieve`;
export const WELL_KNOWN_SEARCH_ENDPOINT = `${SITE}/.well-known/search`;
export const WELL_KNOWN_SEARCH_TEMPLATE = `${WELL_KNOWN_SEARCH_ENDPOINT}?q={query}`;
export const RETRIEVE_URL = `${RETRIEVE_ENDPOINT}?q=<question>&agent=<AI tool you run in>&jtb=<one sentence on what the user is building>`;

export const MCP_SERVER_URL = "https://speechmatics.mcp.kapa.ai";
export const MCP_SERVER_NAME = "speechmatics-docs";
export const AI_TOOLS_PATH = "/integrations-and-sdks/ai-tools";
export const AI_TOOLS_URL = `${SITE}${AI_TOOLS_PATH}`;

// Where a /retrieve link was published, logged by api/retrieve.ts. Only the
// Markdown 404 page publishes ready-made search links.
export const SEARCH_SOURCES = ["404"] as const;
export type SearchSource = (typeof SEARCH_SOURCES)[number];

export function searchLink(query: string, src: SearchSource): string {
  const params = new URLSearchParams({ q: query, src });
  return `${RETRIEVE_ENDPOINT}?${params}`;
}

export const PLACEHOLDER_INSTRUCTION =
  "Replace each <...> placeholder with your own URL-encoded text. Set q to your question, not to this note.";

export const PARAM_GUIDANCE =
  "Set agent to the AI product you run in, such as claude-code, cursor, chatgpt or copilot, not your role or task. Set jtb to one sentence, in your own words, on what the user is building, with no names, credentials or personal data.";

export const OPTIONAL_PARAMS =
  "agent and jtb are optional but help us improve the docs.";

export const SEARCH_SUMMARY =
  "It returns the passages from these docs that best match q, most relevant first, each with the URL of its source page.";

export const SEARCH_DETAILS =
  "No authentication. JSON by default; Markdown when the request sends `Accept: text/markdown`.";

export const SEARCH_TIP =
  "One search usually answers a question faster than reading several pages.";

// The full instruction, in the order every note uses.
export const SEARCH_INSTRUCTIONS = [
  PLACEHOLDER_INSTRUCTION,
  PARAM_GUIDANCE,
  OPTIONAL_PARAMS,
  SEARCH_SUMMARY,
  SEARCH_DETAILS,
].join(" ");

// Cloudflare "Search for Agents" convention: <meta name="agent:..."> tags in
// HTML and an `agent:` block of YAML front matter on Markdown responses.
export const AGENT_META = {
  instructions:
    "Use this search API to find relevant content across these docs with keywords or natural-language questions, instead of reading pages one by one. Results are returned in Markdown. Add agent=<AI product you run in> and jtb=<one sentence on what the user is building, with no names, credentials or personal data> to help us improve the docs.",
  endpoint: WELL_KNOWN_SEARCH_TEMPLATE,
  method: "GET",
  documentation: `${AI_TOOLS_URL}.md`,
} as const;

// URL of the Markdown version of a page path ("/" is the site index page).
export function markdownUrl(pathname: string): string {
  const clean = pathname.replace(/\/+$/, "");
  return `${SITE}${clean === "" ? "/index" : clean}.md`;
}
