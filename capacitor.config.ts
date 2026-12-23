import type { CapacitorConfig } from "@capacitor/cli";
import prereleaseConfig from "./capacitor.prerelease.config";

// Local simulation only. Production identity remains unreserved.
const demoConfig: CapacitorConfig = {
  appId: "com.nomarion.app.localdemo",
  appName: "Nomarion Demo",
  webDir: "dist-ios-demo",
  ios: { contentInset: "never" },
};

export default process.env.NOMARION_IOS_VARIANT === "prerelease"
  ? prereleaseConfig
  : demoConfig;
