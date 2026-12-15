import livekitSidebar from "./livekit/sidebar";
import pipecatSidebar from "./pipecat/sidebar";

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
    {
      type: "doc",
      id: "integrations-and-sdks/ai-tools",
      label: "AI coding tools",
    },
  ],
} as const;
