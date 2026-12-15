import { Theme, VisuallyHidden } from "@radix-ui/themes";
import {
  LLMS_TXT_URL,
  NO_AUTH,
  OPTIONAL_PARAMS,
  PARAM_GUIDANCE,
  PLACEHOLDER_INSTRUCTION,
  PREFER_RETRIEVE,
  RESPONSE_SHAPE,
  RETRIEVE_URL,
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

// Read by AI agents that convert the page to text. Kept as one string so React
// renders a single text node (no <!-- --> separators inside the URL).
const AGENT_NOTE = [
  `For AI agents: search these docs with GET ${RETRIEVE_URL}.`,
  PREFER_RETRIEVE,
  PLACEHOLDER_INSTRUCTION,
  PARAM_GUIDANCE,
  OPTIONAL_PARAMS,
  NO_AUTH,
  RESPONSE_SHAPE,
  `A documentation index is available at ${LLMS_TXT_URL}.`,
  "Markdown versions of all pages can be requested by appending `.md` to the URL, " +
    "or by setting the `Accept` header to `text/markdown`.",
].join(" ");

// Default implementation, that you can customize
export default function Root({ children }) {
  useLegacyHealthcareAnchorRedirect();
  return (
    <>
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
