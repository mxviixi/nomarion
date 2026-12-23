import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

const LIVE_SUPABASE_HOST = "ybabqtixlamsmrzrczqw.supabase.co";

export default defineConfig(({ mode }) => {
  if (mode === "ios-prerelease") {
    const environment = loadEnv(mode, process.cwd(), "");
    let configuredHost = "";
    try {
      configuredHost = new URL(environment.VITE_SUPABASE_URL ?? "").hostname;
    } catch {
      // The generic boundary error below intentionally does not expose values.
    }
    if (
      configuredHost !== LIVE_SUPABASE_HOST ||
      !environment.VITE_SUPABASE_ANON_KEY?.trim()
    ) {
      throw new Error(
        "The connected iOS build requires the authorized live Supabase values in an ignored environment file.",
      );
    }
  }

  return {
    ...(mode === "ios-demo"
      ? {
          envDir: false,
          define: {
            "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(""),
            "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify(""),
          },
          build: { outDir: "dist-ios-demo" },
        }
      : mode === "ios-prerelease"
        ? {
            build: { outDir: "dist-ios-prerelease" },
            define: {
              "import.meta.env.VITE_TRAVEL_ENABLED": JSON.stringify("true"),
            },
          }
        : {}),
    plugins: [react()],
    server: {
      proxy: { "/api": "http://127.0.0.1:8787" },
      fs: {
        deny: [
          ".env",
          ".env.*",
          "*.{crt,pem}",
          "**/.git/**",
          "**/.local/**",
          "**/general-access.txt",
          "**/.dev.vars*",
        ],
      },
    },
  };
});
