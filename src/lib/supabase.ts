import { createClient } from "@supabase/supabase-js";
import {
  isConnectedNativeBuild,
  nativeAuthStorage,
} from "./nativeRuntime";
const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
export const isConfigured =
  import.meta.env.MODE !== "ios-demo" && Boolean(url && key);
export const supabase = isConfigured
  ? createClient(url!, key!, {
      auth: {
        persistSession: true,
        autoRefreshToken: !isConnectedNativeBuild,
        detectSessionInUrl: !isConnectedNativeBuild,
        flowType: isConnectedNativeBuild ? "pkce" : "implicit",
        ...(nativeAuthStorage ? { storage: nativeAuthStorage } : {}),
      },
    })
  : null;
