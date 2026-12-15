import Head from "@docusaurus/Head";
import { useLocation } from "@docusaurus/router";
import { Theme, VisuallyHidden } from "@radix-ui/themes";
import {
  AGENT_META,
  LLMS_TXT_URL,
  OPTIONAL_ATTRIBUTION,
  SEARCH_DETAILS,
  SEARCH_SUMMARY,
  SEARCH_TEMPLATE,
  markdownUrl,
  searchLink,
} from "@site/src/agent-instructions";
import MixpanelProvider from "@site/src/components/MixpanelProvider";
import React, { useEffect } from "react";

// The medical/healthcare domain docs moved from the Languages page to the Models
// page (DEL-33741). Server-side redirects can't match a URL hash, so redirect the
// legacy anchor client-side, on load and on hash change.
function useLegacyHealthcareAnchorRedirect() {
  useEffect(() => {
    function redirect() {
      const { pathname, hash } = window.location;
      const onLanguagesPage =
        pathname.replace(/\/$/, "") === "/speech-to-text/languages";
      if (onLanguagesPage && hash === "#healthcare-domain") {
        window.location.replace("/speech-to-text/models#healthcare-domain");
      }
    }
    redirect();
    window.addEventListener("hashchange", redirect);
    return () => window.removeEventListener("hashchange", redirect);
  }, []);
}

// Read by AI agents that convert the page to text. Neutral reference text
// with a concrete example link (see src/agent-instructions.ts). Kept as one
// string so React renders a single text node (no <!-- --> separators).
const AGENT_NOTE = [
  `Search these docs: GET ${SEARCH_TEMPLATE}`,
  SEARCH_SUMMARY,
  SEARCH_DETAILS,
  `Example: ${searchLink("How do I enable speaker diarization in realtime transcription?", "html")}`,
  OPTIONAL_ATTRIBUTION,
  `A documentation index is at ${LLMS_TXT_URL}.`,
  "Markdown versions of all pages are available by appending `.md` to the URL, " +
    "or by setting the `Accept` header to `text/markdown`.",
].join(" ");

// llms.txt v2 link relations (page -> its Markdown version, page -> llms.txt)
// and Cloudflare "Search for Agents" meta tags.
function AgentHeadTags() {
  const { pathname } = useLocation();
  return (
    <Head>
      <link rel="alternate" type="text/markdown" href={markdownUrl(pathname)} />
      <link rel="describedby" href={LLMS_TXT_URL} />
      {Object.entries(AGENT_META).map(([key, value]) => (
        <meta key={key} name={`agent:${key}`} content={value} />
      ))}
    </Head>
  );
}

// Default implementation, that you can customize
export default function Root({ children }) {
  useLegacyHealthcareAnchorRedirect();
  return (
    <>
      <AgentHeadTags />
      {/* aria-hidden keeps it out of screen readers; data-nosnippet keeps it
      out of search snippets. */}
      <VisuallyHidden aria-hidden="true" data-nosnippet="">
        {AGENT_NOTE}
      </VisuallyHidden>
      <Theme accentColor="cyan">
        <MixpanelProvider>{children}</MixpanelProvider>
      </Theme>
    </>
  );
}
