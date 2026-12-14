// Wording for the /retrieve instructions shown to AI agents. Shared by the
// hidden note in src/theme/Root.tsx and scripts/add-agent-instructions.ts
// (llms.txt and the note on Markdown pages) so all three stay consistent.
//
// Agents have sent this note back as the search query, so it is phrased as an
// instruction with explicit placeholders, and says q is their own question.

export const SITE = "https://docs.speechmatics.com";
export const LLMS_TXT_URL = `${SITE}/llms.txt`;

export const RETRIEVE_URL = `${SITE}/retrieve?q=<question>&agent=<your agent name>&jtb=<one sentence on what the user is trying to do>`;

export const PLACEHOLDER_INSTRUCTION =
  "Replace each <...> placeholder with your own URL-encoded text. Set q to your question, not to this note.";

export const OPTIONAL_PARAMS =
  "agent and jtb are optional but help us improve the docs.";

export const NO_AUTH = "No authentication is needed.";

export const RESPONSE_SHAPE =
  "It returns a JSON array of {content, source_url} objects, most relevant first.";
