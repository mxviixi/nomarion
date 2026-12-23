import { supabase } from "../supabase";
import { apiUrl } from "../platform";
import type { Entitlements } from "../../../shared/ai/catalog";
export const ERROR_TEXT: Record<string, string> = {
  AI_NOT_CONFIGURED:
    "AI is being set up. Your household apps remain available.",
  BILLING_NOT_CONFIGURED: "Purchases are not available yet.",
  SIGN_IN_REQUIRED: "Please sign in again to continue.",
  WEEKLY_LIMIT:
    "Your weekly allowance cannot cover this response. Try a shorter conversation or wait for the weekly reset. Extra-credit purchases are locked during the pilot.",
  MONTHLY_LIMIT:
    "Your monthly allowance cannot cover this response. Try a shorter conversation or wait for the monthly reset. Extra-credit purchases are locked during the pilot.",
  EXTRA_CREDITS_REQUIRED:
    "There are not enough extra credits to cover this response.",
  GLOBAL_LIMIT:
    "Nomarion has reached its AI spending limit. Please try again after the reset.",
  PLAN_MODEL_DENIED:
    "This model is not available on your current plan. Select an eligible model.",
  RUN_IN_PROGRESS:
    "You already have a response running or awaiting usage review. Open that conversation to see its status.",
  PROFILE_CONFLICT:
    "Your saved profile changed after this preview. Ask for a fresh proposal before saving.",
  PROPOSAL_EXPIRED: "This preview has expired. Ask for a fresh proposal.",
  PROPOSAL_CONFLICT:
    "This proposal changed after you opened it. Close this review and open the latest version before saving.",
  PROPOSAL_UNAVAILABLE:
    "This proposal is no longer available. Ask Luna to prepare a new one.",
  ACTION_TARGET_UNAVAILABLE:
    "The record Luna was changing is no longer available. Refresh the destination app and ask for a new proposal.",
  NOTE_CONFLICT:
    "This note changed after Luna prepared the action. Review the latest note and ask for a new proposal.",
  REVIEW_REQUIRED: "Review and confirm this action before Luna can save it.",
  AUTOMATIC_ACTIONS_DISABLED:
    "Automatic routine actions are currently unavailable. Turn action reviews on and confirm the change.",
  WRITES_DISABLED: "Luna actions are temporarily read-only. Your proposal was not saved.",
  INVALID_ACTION:
    "Luna could not validate this action. Correct the details or ask Luna to prepare a new proposal.",
  REQUEST_REUSED:
    "This save identity belongs to a different action. Close this review and try the latest proposal.",
  CONTEXT_LIMIT:
    "This conversation is too large for one response. Remove attachments or start a new conversation with your key assumptions.",
  INVALID_ATTACHMENT:
    "This file could not be read. Use a valid JPG, PNG, PDF, UTF-8 text, or CSV file.",
  INVALID_PDF: "Use an unencrypted PDF with no more than 50 pages.",
  ATTACHMENT_LIMIT:
    "Attachment limit reached: 10 MB per file, 100 KB for text/CSV, and 100 MB retained per account.",
  ATTACHMENT_CONTEXT_LIMIT:
    "The five latest attachments exceed the 5 MB per-response limit. Remove some attachments or use smaller files.",
  RUN_TIME_LIMIT:
    "The response reached its time limit. Completed work is saved; you can continue with a shorter request.",
  PROVIDER_UNAVAILABLE:
    "The AI provider could not finish this response. Usage may be pending review.",
  RUN_RECOVERED:
    "This response was interrupted. Credits held for its unfinished step have been restored. You can send another message.",
  USE_BILLING_PORTAL:
    "Use Manage billing to change your existing subscription.",
  RATE_LIMIT: "Please wait a minute before starting another response.",
  NOT_FOUND: "This conversation or household is no longer available.",
};
export async function aiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const session = await supabase?.auth.getSession();
  if (!session?.data.session) throw new Error(ERROR_TEXT.SIGN_IN_REQUIRED);
  const response = await fetch(apiUrl(path), {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.data.session.access_token}`,
      ...options.headers,
    },
  });
  let value;
  try {
    value = await response.json();
  } catch {
    throw new Error(ERROR_TEXT.AI_NOT_CONFIGURED);
  }
  if (!response.ok)
    throw new Error(
      ERROR_TEXT[value.error] ??
        "The request could not be completed. Please try again.",
    );
  return value as T;
}
export const post = (value: unknown): RequestInit => ({
  method: "POST",
  body: JSON.stringify(value),
});

export type AIActionPreference = { confirmRoutine: boolean };

export function getAIActionPreference(household: string) {
  return aiRequest<AIActionPreference>(
    `/ai/action-preference?household=${encodeURIComponent(household)}`,
  );
}

export function setAIActionPreference(
  household: string,
  confirmRoutine: boolean,
) {
  return aiRequest<AIActionPreference>(
    "/ai/action-preference",
    post({ household, confirmRoutine }),
  );
}

export function getAIActionCapabilities() {
  return aiRequest<Entitlements>("/ai/entitlements");
}
export function fileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.readAsDataURL(file);
  });
}
