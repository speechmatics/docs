import administrationSidebar from "./docs/administration/sidebar";
import apiRefSidebar from "./docs/api-ref/sidebar";
import deploymentsSidebar from "./docs/deployments/sidebar";
import gettingStartedSidebar from "./docs/get-started/sidebar";
import integrationsAndSDKSidebar from "./docs/integrations-and-sdks/sidebar";
import speechToTextSidebar from "./docs/speech-to-text/sidebar";
import textToSpeechSidebar from "./docs/text-to-speech/sidebar";

export default {
  docs: [
    gettingStartedSidebar,
    speechToTextSidebar,
    textToSpeechSidebar,
    integrationsAndSDKSidebar,
    deploymentsSidebar,
    administrationSidebar,
    {
      type: "category",
      label: "Developer Resources",
      collapsible: false,
      collapsed: false,
      items: [
        {
          type: "doc",
          id: "integrations-and-sdks/ai-tools",
          label: "AI coding tools",
        },
        {
          type: "link",
          href: "https://github.com/speechmatics",
          label: "GitHub",
        },
        {
          type: "link",
          href: "https://github.com/speechmatics/speechmatics-academy",
          label: "Academy",
        },
        {
          type: "link",
          href: "https://discord.gg/wHQaMFzQJX",
          label: "Discord",
        },
        {
          type: "link",
          href: "https://status.speechmatics.com",
          label: "Status",
        },
        {
          type: "link",
          label: "Support",
          href: "https://support.speechmatics.com/hc/en-gb",
        },
        {
          type: "link",
          label: "Feature request",
          href: "https://github.com/orgs/speechmatics/discussions/new?category=ideas-suggestions",
        },
        {
          type: "link",
          label: "Blog",
          href: "https://blog.speechmatics.com",
        },
        {
          type: "link",
          label: "Website",
          href: "https://speechmatics.com",
        },
      ],
    },
  ],
  apiRef: apiRefSidebar,
};
