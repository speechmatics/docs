import livekitSidebar from "./livekit/sidebar";
import pipecatSidebar from "./pipecat/sidebar";
import vercelAiSdkSidebar from "./vercel-ai-sdk/sidebar";

export default {
  type: "category",
  label: "Integrations and SDKs",
  collapsible: false,
  collapsed: false,
  items: [
    {
      type: "doc",
      id: "integrations-and-sdks/index",
      label: "Overview",
    },
    livekitSidebar,
    pipecatSidebar,
    {
      type: "doc",
      id: "integrations-and-sdks/vapi",
      label: "Vapi",
    },
    vercelAiSdkSidebar,
    {
      type: "doc",
      id: "integrations-and-sdks/twilio",
      label: "Twilio",
    },
    {
      type: "doc",
      id: "integrations-and-sdks/zapier",
      label: "Zapier",
    },
    {
      type: "doc",
      id: "integrations-and-sdks/sdks",
      label: "SDKs",
    },
    {
      type: "doc",
      id: "integrations-and-sdks/voice-sdk",
      label: "Voice SDK",
    },
  ],
} as const;
