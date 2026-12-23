export type Tier = "base" | "premium" | "max";
export const PLANS = {
  base: { name: "Base", dollars: 0, weekly: 350, monthly: 1000 },
  premium: { name: "Premium", dollars: 15, weekly: 2000, monthly: 5000 },
  max: { name: "Max", dollars: 35, weekly: 5000, monthly: 15000 },
} as const;
export const TOPUPS = {
  small: { dollars: 5, credits: 2000 },
  medium: { dollars: 10, credits: 4000 },
  large: { dollars: 25, credits: 10000 },
} as const;
// Standard US processing; micro-USD per token. Never silently substitute models.
// Official pricing verified 2026-09-12. Sol promotion requires review before expiry.
export const MODELS = [
  {
    id: "gpt-5.6-luna",
    name: "Luna",
    base: true,
    input: 0.2,
    cached: 0.02,
    write: 0.25,
    output: 1.2,
  },
  {
    id: "gpt-5.6-terra",
    name: "Terra",
    base: false,
    input: 2,
    cached: 0.2,
    write: 2.5,
    output: 12,
  },
  {
    id: "gpt-5.6-sol",
    name: "Sol",
    base: false,
    input: 4,
    cached: 0.4,
    write: 5,
    output: 20,
  },
  {
    id: "gpt-6-astra",
    name: "Astra",
    base: false,
    input: 10,
    cached: 1,
    write: 12.5,
    output: 50,
  },
] as const;
export type Model = (typeof MODELS)[number];
// Pilot policy is independent of subscription tier. Expanding this allowlist
// also requires a reviewed database policy migration.
export const ENABLED_MODELS = MODELS.filter((model) => model.base);
export const GLOBAL_MONTHLY_CAP = 50_000_000;
export const AI_CATEGORIES = [
  ["general", "General"],
  ["household", "Household"],
  ["finance", "Finance"],
  ["home", "Home"],
  ["health", "Health"],
  ["fitness", "Fitness"],
  ["travel", "Travel"],
  ["design", "Design"],
  ["notes", "Notes"],
  ["account", "Account"],
] as const;
export type AICategory = (typeof AI_CATEGORIES)[number][0];
export const AI_CATEGORY_LABELS = Object.fromEntries(AI_CATEGORIES) as Record<
  AICategory,
  string
>;
export function enabledModelFor(id: string, tier: Tier): Model {
  if (!ENABLED_MODELS.some((model) => model.id === id))
    throw new Error("PLAN_MODEL_DENIED");
  return modelFor(id, tier);
}
export const PRICE_VERSION = "2026-09-12-standard-us-v1";
export const MAX_OUTPUT = 3000;
export const MAX_INPUT = 60000;
export const MAX_STEPS = 4;
export function modelFor(id: string, tier: Tier): Model {
  const model = MODELS.find((m) => m.id === id);
  if (!model || (tier === "base" && !model.base))
    throw new Error("PLAN_MODEL_DENIED");
  return model;
}
export type Usage = {
  input_tokens: number;
  output_tokens: number;
  input_tokens_details?: {
    cached_tokens?: number;
    cache_write_tokens?: number;
  };
};
export function usageCost(model: Model, usage: Usage): number {
  const { input_tokens: input, output_tokens: output } = usage;
  const cached = usage.input_tokens_details?.cached_tokens ?? 0;
  const write = usage.input_tokens_details?.cache_write_tokens ?? 0;
  if (
    ![input, output, cached, write].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    ) ||
    cached + write > input
  )
    throw new Error("INVALID_USAGE");
  // Reasoning is already included in output_tokens. Long contexts are not admitted.
  if (input > MAX_INPUT || output > MAX_OUTPUT)
    throw new Error("USAGE_REQUIRES_REVIEW");
  return Math.ceil(
    (input - cached - write) * model.input +
      cached * model.cached +
      write * model.write +
      output * model.output,
  );
}
export function reserveCost(model: Model, input: number): number {
  if (!Number.isSafeInteger(input) || input < 0 || input > MAX_INPUT)
    throw new Error("CONTEXT_LIMIT");
  return Math.ceil(
    input * Math.max(model.input, model.write) + MAX_OUTPUT * model.output,
  );
}
export type Entitlements = {
  tier: Tier;
  weekly: number;
  monthly: number;
  wallet: number;
  weekEnd: string;
  monthEnd: string;
  enabled: boolean;
  billingEnabled: boolean;
  actionsEnabled: boolean;
  automaticActionsEnabled: boolean;
  models: { id: string; name: string }[];
};
export type Conversation = {
  id: string;
  household_id: string;
  title: string;
  focus: string;
  created_at: string;
  last_activity_at: string;
  archived_at: string | null;
  favorite: boolean;
  category: AICategory;
  classification_source: "unclassified" | "automatic" | "manual";
  classification_confidence: number | null;
  category_locked: boolean;
  expires_at: string | null;
  matched_state?: "active" | "archived";
};
export type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
  run_id: string | null;
};
export type ActionType =
  | "finance.update_profile"
  | "fitness.create_workout"
  | "home.create_task"
  | "home.reschedule_task"
  | "notes.append_block"
  | "life.create_inbox"
  | "life.update_capacity";
export type ActionProposalStatus =
  "pending" | "applied" | "cancelled" | "expired";
export type Proposal = {
  id: string;
  conversation_id?: string;
  action_type?: ActionType;
  payload?: Record<string, unknown>;
  before_state?: Record<string, unknown>;
  expected_version?: number;
  revision?: number;
  review_required?: boolean;
  automatic_eligible?: boolean;
  preference_updated_at?: string | null;
  status?: ActionProposalStatus;
  receipt?: Record<string, unknown> | null;
  plan: Record<string, number> | null;
  before_plan: Record<string, number> | null;
  applied_at: string | null;
  expires_at: string;
};
export type ActionPreference = {
  confirmRoutine: boolean;
  updatedAt?: string | null;
};
export type ActionExecutionReceipt = {
  proposalId: string;
  status: "applied";
  actionType: ActionType;
  result: Record<string, unknown>;
};
export type Run = {
  id: string;
  state:
    "pending" | "running" | "completed" | "failed" | "uncertain" | "cancelled";
  error: string | null;
  cancel_requested: boolean;
};
export type Attachment = {
  id: string;
  name: string;
  mime: string;
  bytes: number;
};
