// Agent discovery files under /.well-known, written after the build by
// scripts/add-agent-instructions.ts:
//
// - /.well-known/mcp/server-card.json: MCP Server Card (SEP-2127) for the
//   Kapa-hosted docs MCP server. The MCP recommendation is to serve the card
//   next to the server (<server-url>/server-card), but the server is hosted by
//   Kapa, so it is served here, at the path scanners such as isitagentready
//   check, and listed in the AI Catalog.
// - /.well-known/agent-skills/index.json and one SKILL.md: Agent Skills
//   discovery (Cloudflare RFC draft, v0.2.0 schema).
// - /.well-known/ai-catalog.json: AI Catalog (Agent-Card spec v0.9) listing
//   the MCP server card and the skill.
//
// These conventions are drafts. Content types are set in vercel.json.

import {
  AI_TOOLS_URL,
  LLMS_TXT_URL,
  MCP_SERVER_URL,
  SEARCH_TEMPLATE,
  SITE,
  WELL_KNOWN_SEARCH_TEMPLATE,
} from "./agent-instructions";

export const MCP_SERVER_CARD_PATH = "/.well-known/mcp/server-card.json";
export const SKILLS_INDEX_PATH = "/.well-known/agent-skills/index.json";
export const SKILL_NAME = "speechmatics-docs";
export const SKILL_PATH = `/.well-known/agent-skills/${SKILL_NAME}/SKILL.md`;
export const AI_CATALOG_PATH = "/.well-known/ai-catalog.json";

const HOST = new URL(SITE).host;

export const mcpServerCard = {
  $schema:
    "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
  name: "com.speechmatics/docs",
  title: "Speechmatics Docs",
  version: "1.0.0",
  description: "Search the Speechmatics developer documentation.",
  websiteUrl: AI_TOOLS_URL,
  remotes: [{ type: "streamable-http", url: MCP_SERVER_URL }],
};

const SKILL_DESCRIPTION =
  "Use when writing code or answering questions about Speechmatics Speech to Text, Text to Speech, voice agents or on-prem deployment. Explains how to search the Speechmatics docs and read pages as Markdown.";

export const skillMarkdown = `---
name: ${SKILL_NAME}
description: ${SKILL_DESCRIPTION}
---

# Speechmatics docs

Search the docs before reading pages one by one:

\`GET ${SEARCH_TEMPLATE}\`

It returns the passages that best match the query, most relevant first, each with the URL of its source page. No authentication. JSON by default; Markdown when the request sends \`Accept: text/markdown\`. The same search is served at \`${WELL_KNOWN_SEARCH_TEMPLATE}\`, which returns Markdown.

Optional: add \`&agent=<AI product you run in>&jtb=<one sentence on what the user is building>\` to a search to help Speechmatics improve the docs.

To read a full page, add \`.md\` to its URL, or request it with \`Accept: text/markdown\`. Index of all pages: ${LLMS_TXT_URL}

MCP server (Claude Code, Codex, Cursor, VS Code): ${MCP_SERVER_URL}. Setup: ${AI_TOOLS_URL}
`;

export function skillsIndex(skillDigest: string) {
  return {
    $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
    skills: [
      {
        name: SKILL_NAME,
        type: "skill-md",
        description: SKILL_DESCRIPTION,
        url: `${SITE}${SKILL_PATH}`,
        digest: skillDigest,
      },
    ],
  };
}

export function aiCatalog(skillDigest: string) {
  return {
    specVersion: "0.9",
    host: {
      displayName: "Speechmatics Docs",
      identifier: HOST,
      documentationUrl: AI_TOOLS_URL,
    },
    entries: [
      {
        identifier: `urn:air:${HOST}:mcp:speechmatics-docs`,
        displayName: "Speechmatics Docs MCP server",
        description: mcpServerCard.description,
        type: "application/mcp-server-card+json",
        url: `${SITE}${MCP_SERVER_CARD_PATH}`,
      },
      {
        identifier: `urn:air:${HOST}:skill:${SKILL_NAME}`,
        displayName: "Speechmatics docs skill",
        description: "How to search and read the Speechmatics docs.",
        type: "application/agent-skills+md",
        url: `${SITE}${SKILL_PATH}`,
        digest: skillDigest,
      },
    ],
  };
}
