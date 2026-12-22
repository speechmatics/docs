// Section indexes are published as /section.md. Keep both the nested index
// URL used by clients and the /.md links emitted by older builds working.
// Only redirect known sections so /index.md and genuine misses are untouched.
export const markdownSections = [
  "/api-ref",
  "/deployments",
  "/deployments/kubernetes",
  "/deployments/on-device",
  "/deployments/on-device/gpu",
  "/deployments/usage-reporting",
  "/deployments/virtual-appliance",
  "/integrations-and-sdks",
  "/integrations-and-sdks/livekit",
  "/integrations-and-sdks/pipecat",
  "/speech-to-text",
  "/speech-to-text/agent-stt",
];

export const markdownSectionRedirects = markdownSections.flatMap((section) =>
  ["index.md", ".md"].map((file) => ({
    source: `${section}/${file}`,
    destination: `${section}.md`,
  })),
);
