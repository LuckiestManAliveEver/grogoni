/**
 * Verified upstream versions (docs/messaging/android-sms-gateway/audit.md). The adapter was
 * written against these exact sources. Bump only after re-auditing the API, webhook and
 * permission surface of the new release.
 */
export const androidSmsGatewayUpstream = {
  app: {
    repository: "https://github.com/capcom6/android-sms-gateway",
    version: "v1.79.5",
    commit: "e2ee3a9a8288d6e62ee0d7a1e42c1f44abf0118b",
    releaseUrl: "https://github.com/capcom6/android-sms-gateway/releases/tag/v1.79.5",
    license: "Apache-2.0"
  },
  server: {
    repository: "https://github.com/android-sms-gateway/server",
    version: "v1.54.0",
    commit: "f07dbc74c353e87a7781203d8af74918aa6784c8",
    image: "ghcr.io/android-sms-gateway/server:1.54.0",
    license: "Apache-2.0"
  },
  cloudBaseUrl: "https://api.sms-gate.app/3rdparty/v1"
} as const;
