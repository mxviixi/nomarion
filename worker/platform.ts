import { createClient, type SupabaseClient } from "@supabase/supabase-js";
export type Env = {
  AI_RUNS: {
    idFromName(name: string): unknown;
    get(id: unknown): { fetch(request: Request): Promise<Response> };
  };
  ASSETS: { fetch(request: Request): Promise<Response> };
  SUPABASE_URL: string;
  SUPABASE_PUBLISHABLE_KEY: string;
  SUPABASE_SECRET_KEY: string;
  OPENAI_API_KEY: string;
  OPENAI_PROJECT_ID?: string;
  OPENAI_ORG_ID?: string;
  AI_ENABLED?: string;
  AI_WRITES_ENABLED?: string;
  AI_ACTIONS_ENABLED?: string;
  AI_AUTO_ACTIONS_ENABLED?: string;
  BILLING_ENABLED?: string;
  AI_GLOBAL_MONTHLY_CAP_MICRO_USD?: string;
  APP_ORIGIN?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PRICE_PREMIUM?: string;
  STRIPE_PRICE_MAX?: string;
  STRIPE_PRICE_TOPUP_SMALL?: string;
  STRIPE_PRICE_TOPUP_MEDIUM?: string;
  STRIPE_PRICE_TOPUP_LARGE?: string;
};
export class ApiError extends Error {
  constructor(
    public code: string,
    public status = 400,
  ) {
    super(code);
  }
}
export function json(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
export function trusted(env: Env) {
  if (!env.SUPABASE_SECRET_KEY) throw new ApiError("AI_NOT_CONFIGURED", 503);
  return createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
export async function authenticate(request: Request, env: Env) {
  const authorization = request.headers.get("Authorization") ?? "";
  if (
    !authorization.startsWith("Bearer ") ||
    !env.SUPABASE_URL ||
    !env.SUPABASE_PUBLISHABLE_KEY
  )
    throw new ApiError("SIGN_IN_REQUIRED", 401);
  const db = createClient(env.SUPABASE_URL, env.SUPABASE_PUBLISHABLE_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.auth.getUser(authorization.slice(7));
  if (error || !data.user) throw new ApiError("SIGN_IN_REQUIRED", 401);
  return { db, user: data.user };
}
export async function rpc<T>(
  db: SupabaseClient,
  name: string,
  args: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await db.rpc(name, args);
  if (error) {
    const code = /^[A-Z_]+$/.test(error.message)
      ? error.message
      : "REQUEST_FAILED";
    throw new ApiError(code, code === "NOT_FOUND" ? 404 : 409);
  }
  return data as T;
}
export function uuid(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      value,
    )
  )
    throw new ApiError("INVALID_REQUEST");
  return value;
}
export async function body(
  request: Request,
  max = 64000,
): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.includes("application/json"))
    throw new ApiError("INVALID_REQUEST");
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError("INVALID_REQUEST");
  const parts: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > max) {
      await reader.cancel();
      throw new ApiError("REQUEST_TOO_LARGE", 413);
    }
    parts.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") throw 0;
    return parsed;
  } catch {
    throw new ApiError("INVALID_REQUEST");
  }
}
