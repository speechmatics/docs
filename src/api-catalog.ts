// The Speechmatics APIs documented on this site, for /.well-known/api-catalog
// (RFC 9727) and the llms.txt section. Both are written after the build by
// scripts/add-agent-instructions.ts.
//
// Only the Batch and Management APIs have a published spec (served from
// static/ as Swagger 2.0 YAML). The websocket APIs link to their reference
// pages only.

import { AI_TOOLS_URL, RETRIEVE_ENDPOINT, SITE } from "./agent-instructions";

export const API_CATALOG_PATH = "/.well-known/api-catalog";
export const API_CATALOG_URL = `${SITE}${API_CATALOG_PATH}`;
export const STATUS_URL = "https://status.speechmatics.com";

export interface CatalogApi {
  name: string;
  // Base URL of the API: the link set's "anchor".
  anchor: string;
  // Machine-readable description (OpenAPI/Swagger), if published.
  spec?: string;
  // Human-readable reference documentation.
  docs: string;
  // Service status page, if the API has one.
  status?: string;
}

export const APIS: CatalogApi[] = [
  {
    name: "Batch API",
    anchor: "https://eu1.asr.api.speechmatics.com/v2",
    spec: `${SITE}/batch.yaml`,
    docs: `${SITE}/api-ref/batch/create-a-new-job`,
    status: STATUS_URL,
  },
  {
    name: "Management API",
    anchor: "https://mp.speechmatics.com/v1",
    spec: `${SITE}/mp-api.yaml`,
    docs: `${SITE}/api-ref/management/create-an-api-key`,
    status: STATUS_URL,
  },
  {
    name: "Realtime API",
    anchor: "wss://global.rt.speechmatics.com/v2",
    docs: `${SITE}/api-ref/realtime-transcription-websocket`,
    status: STATUS_URL,
  },
  {
    name: "Realtime API (agent STT)",
    anchor: "wss://global.rt.speechmatics.com/v2/agent",
    docs: `${SITE}/api-ref/agent-stt-websocket`,
    status: STATUS_URL,
  },
  {
    name: "Docs search API",
    anchor: RETRIEVE_ENDPOINT,
    docs: AI_TOOLS_URL,
  },
];

interface Link {
  href: string;
  type?: string;
}

// RFC 9727 API catalog: an RFC 9264 link set (application/linkset+json).
export function apiCatalog(apis: CatalogApi[] = APIS) {
  return {
    linkset: apis.map((api) => {
      const entry: Record<string, string | Link[]> = { anchor: api.anchor };
      if (api.spec) {
        entry["service-desc"] = [{ href: api.spec, type: "application/yaml" }];
      }
      entry["service-doc"] = [{ href: api.docs, type: "text/html" }];
      if (api.status) entry.status = [{ href: api.status }];
      return entry;
    }),
  };
}

// Markdown list of the published specs, for llms.txt.
export function specList(apis: CatalogApi[] = APIS): string {
  return apis
    .filter((api) => api.spec)
    .map((api) => `- ${api.name}: ${api.spec} (reference: ${api.docs})`)
    .join("\n");
}
