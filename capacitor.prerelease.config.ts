import type { CapacitorConfig } from "@capacitor/cli";

// Live-account pre-release only. This identity is intentionally separate from
// both the fictional demo and the proposed App Store identifier.
const config: CapacitorConfig = {
  appId: "com.nomarion.app.prerelease",
  appName: "Nomarion Preview",
  webDir: "dist-ios-prerelease",
  ios: { contentInset: "never" },
};

export default config;
