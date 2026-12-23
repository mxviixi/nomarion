import { supabase } from "./supabase";
import type { HealthData, HealthService } from "./healthTypes";

function client() {
  if (!supabase) throw new Error("Health is not configured.");
  return supabase;
}

export const healthService: HealthService = {
  async load(household, profile = null) {
    const result = await client()
      .rpc("load_health", {
        p_household: household,
        p_profile: profile,
      })
      .abortSignal(AbortSignal.timeout(15000));
    if (result.error) throw result.error;
    return result.data as HealthData;
  },
  async mutate(household, profile, request, operation, data) {
    const result = await client()
      .rpc("mutate_health", {
        p_household: household,
        p_profile: profile,
        p_request: request,
        p_operation: operation,
        p_data: data,
      })
      .abortSignal(AbortSignal.timeout(20000));
    if (result.error) throw result.error;
    return result.data as { id: string; version?: number };
  },
  async exportProfile(household, profile) {
    const result = await client()
      .rpc("export_health", { p_household: household, p_profile: profile })
      .abortSignal(AbortSignal.timeout(20000));
    if (result.error) throw result.error;
    return result.data as Record<string, unknown>;
  },
  async deleteProfile(household, profile, confirmation) {
    const result = await client()
      .rpc("delete_health_profile", {
        p_household: household,
        p_profile: profile,
        p_confirmation: confirmation,
      })
      .abortSignal(AbortSignal.timeout(20000));
    if (result.error) throw result.error;
  },
};

export function healthError(error: unknown) {
  const message =
    error && typeof error === "object" && "message" in error
      ? String(error.message)
      : "Health could not be updated. Please retry.";
  if (message.includes("ACCESS_DENIED"))
    return "Access to this health profile ended. Its information has been cleared from this screen.";
  if (message.includes("CONFLICT"))
    return "This record changed elsewhere. Your input is preserved; refresh and review before retrying.";
  if (message.includes("ADULT_CONSENT_REQUIRED"))
    return "Health is currently available only to adults managing their own profile.";
  if (message.includes("INVALID_UNIT"))
    return "Choose the standard unit shown for this measurement.";
  if (message.includes("OWNER_REQUIRED"))
    return "Only the health profile owner can complete this action.";
  if (message.includes("REQUEST_REUSED"))
    return "This retry no longer matches the original request. Review the form and try again.";
  if (message.includes("INVALID_"))
    return "Review the highlighted health information and try again.";
  return "Health could not complete that request. Please retry.";
}
