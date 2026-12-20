export {
  DEFAULT_BASE_URL,
  EmaApiClient,
  EmaApiError,
  MAX_WEIGHT_KG,
  USER_AGENT,
  createClientFromEnv,
  normalizeBaseUrl,
  redactSecret,
} from "./client.js";
export type { EmaApiClientOptions } from "./client.js";
export { FERRY_ISLANDS, evaluatePostcode, isDenmark, isSjaelland, normalizePostcode } from "./coverage.js";
export { createEmaMcpServer } from "./mcp-server.js";
export type { ClientProvider } from "./mcp-server.js";
export type * from "./types.js";
