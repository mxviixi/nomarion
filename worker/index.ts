import {
  ENABLED_MODELS,
  type Entitlements,
  type Run,
} from "../shared/ai/catalog";
import {
  ApiError,
  authenticate,
  body,
  json,
  rpc,
  trusted,
  uuid,
  type Env,
} from "./platform";
export { AIRunJob } from "./ai/job";
import { validateAttachment } from "./ai/attachments";
import { classifyConversation } from "./ai/run";
import { billingReady, checkout, webhook } from "./billing/stripe";
export default {
  async scheduled(_event: unknown, env: Env): Promise<void> {
    await rpc(trusted(env), "ai_maintenance", {});
  },
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      const path = url.pathname.slice(4);
      const method = request.method;
      if (path === "/billing/webhook" && method === "POST") {
        await webhook(request, env);
        return json({ received: true });
      }
      const origin = request.headers.get("origin");
      if (origin && origin !== url.origin)
        throw new ApiError("INVALID_ORIGIN", 403);
      const { db, user } = await authenticate(request, env);
      const ledger = trusted(env);
      if (path === "/ai/entitlements" && method === "GET") {
        const ent = await rpc<Entitlements>(ledger, "ai_entitlements", {
          p_user: user.id,
        });
        const policy = await ledger
          .from("ai_runtime_policy")
          .select(
            "enabled,monthly_cap,allowed_models,action_writes_enabled,automatic_actions_enabled",
          )
          .single();
        if (policy.error) throw new ApiError("AI_NOT_CONFIGURED", 503);
        return json({
          ...ent,
          enabled:
            env.AI_ENABLED === "true" &&
            policy.data.enabled &&
            policy.data.monthly_cap > 0 &&
            Boolean(env.OPENAI_API_KEY) &&
            Number(env.AI_GLOBAL_MONTHLY_CAP_MICRO_USD) > 0,
          billingEnabled: billingReady(env),
          actionsEnabled:
            env.AI_WRITES_ENABLED === "true" &&
            env.AI_ACTIONS_ENABLED === "true" &&
            policy.data.action_writes_enabled,
          automaticActionsEnabled:
            env.AI_WRITES_ENABLED === "true" &&
            env.AI_ACTIONS_ENABLED === "true" &&
            env.AI_AUTO_ACTIONS_ENABLED === "true" &&
            policy.data.action_writes_enabled &&
            policy.data.automatic_actions_enabled,
          models: ENABLED_MODELS.filter(
            (m) =>
              policy.data.allowed_models.includes(m.id) &&
              (ent.tier !== "base" || m.base),
          ).map(({ id, name }) => ({ id, name })),
        });
      }
      if (path === "/ai/conversations") {
        if (method === "GET") {
          const cursor = url.searchParams.get("cursor")?.split("|") ?? [];
          const result = await rpc<unknown[]>(db, "ai_conversation_summaries", {
            p_household: uuid(url.searchParams.get("household")),
            p_view:
              url.searchParams.get("view") === "archived"
                ? "archived"
                : "active",
            p_query: (url.searchParams.get("q") ?? "").slice(0, 120),
            p_category: url.searchParams.get("category") || null,
            p_favorite: url.searchParams.get("favorite") === "true",
            p_cursor_favorite: cursor[0] ? cursor[0] === "1" : null,
            p_cursor_activity: cursor[1] || null,
            p_cursor_id: cursor[2] ? uuid(cursor[2]) : null,
            p_limit: 25,
          });
          return json(result);
        }
        if (method === "POST") {
          const data = await body(request);
          const result = await db
            .from("ai_conversations")
            .insert({
              household_id: uuid(data.household),
              focus: data.focus ?? "household",
            })
            .select(
              "id,household_id,title,focus,created_at,last_activity_at,archived_at,favorite,category,classification_source,classification_confidence,category_locked,expires_at",
            )
            .single();
          if (result.error) throw new ApiError("REQUEST_FAILED");
          return json(result.data, 201);
        }
      }
      const thread = path.match(/^\/ai\/conversations\/([^/]+)$/);
      if (thread) {
        const id = uuid(thread[1]);
        if (method === "DELETE") {
          await rpc(db, "ai_delete_conversation", { p_id: id });
          return json({ deleted: true });
        }
        if (method === "GET") {
          const conversation = await db
            .from("ai_conversations")
            .select("id")
            .eq("id", id)
            .single();
          if (conversation.error) throw new ApiError("NOT_FOUND", 404);
          const cursor = url.searchParams.get("cursor")?.split("|") ?? [];
          const [messages, proposals, attachments, runs] = await Promise.all([
            db.rpc("ai_conversation_messages", {
              p_id: id,
              p_cursor_at: cursor[0] || null,
              p_cursor_id: cursor[1] ? uuid(cursor[1]) : null,
              p_limit: 30,
            }),
            db
              .from("ai_proposals")
              .select(
                "id,conversation_id,action_type,payload,before_state,expected_version,revision,review_required,automatic_eligible,preference_updated_at,status,receipt,plan,before_plan,expires_at,applied_at",
              )
              .eq("conversation_id", id)
              .order("expires_at", { ascending: false })
              .limit(20),
            db
              .from("ai_attachments")
              .select("id,name,mime,bytes")
              .eq("conversation_id", id)
              .order("created_at", { ascending: false })
              .limit(100),
            db
              .from("ai_runs")
              .select("id,state,error,cancel_requested")
              .eq("conversation_id", id)
              .order("created_at", { ascending: false })
              .limit(1),
          ]);
          if ([messages, proposals, attachments, runs].some((r) => r.error))
            throw new ApiError("REQUEST_FAILED");
          return json({
            messages: [...(messages.data ?? [])].reverse(),
            hasOlder: (messages.data?.length ?? 0) === 30,
            proposals: proposals.data,
            attachments: attachments.data,
            run: runs.data?.[0] ?? null,
          });
        }
      }
      const mutate = path.match(
        /^\/ai\/conversations\/([^/]+)\/(favorite|archive|restore|category|automatic)$/,
      );
      if (mutate && method === "POST") {
        const data = await body(request);
        const changed = await rpc<{ id: string; focus: string }>(
          db,
          "ai_mutate_conversation",
          {
            p_id: uuid(mutate[1]),
            p_action: mutate[2],
            p_category:
              typeof data.category === "string" ? data.category : null,
          },
        );
        if (mutate[2] === "automatic") {
          await classifyConversation(
            env,
            db,
            ledger,
            changed.id,
            changed.focus,
          ).catch(() => undefined);
          const refreshed = await db
            .from("ai_conversations")
            .select(
              "id,household_id,title,focus,created_at,last_activity_at,archived_at,favorite,category,classification_source,classification_confidence,category_locked,expires_at",
            )
            .eq("id", changed.id)
            .single();
          if (!refreshed.error) return json(refreshed.data);
        }
        return json(changed);
      }
      const start = path.match(/^\/ai\/conversations\/([^/]+)\/runs$/);
      if (start && method === "POST") {
        if (
          env.AI_ENABLED !== "true" ||
          !env.AI_RUNS ||
          !env.OPENAI_API_KEY ||
          !(Number(env.AI_GLOBAL_MONTHLY_CAP_MICRO_USD) > 0)
        )
          throw new ApiError("AI_NOT_CONFIGURED", 503);
        const data = await body(request);
        if (
          typeof data.message !== "string" ||
          typeof data.model !== "string" ||
          typeof data.useWallet !== "boolean"
        )
          throw new ApiError("INVALID_REQUEST");
        if (!ENABLED_MODELS.some((model) => model.id === data.model))
          throw new ApiError("PLAN_MODEL_DENIED", 403);
        const result = await rpc<{
          run: Run & { model: string; conversation_id: string };
          created: boolean;
        }>(ledger, "ai_start_run", {
          p_user: user.id,
          p_conversation: uuid(start[1]),
          p_request: uuid(data.requestId),
          p_model: data.model,
          p_message: data.message,
        });
        if (result.run.state === "pending") {
          const job = env.AI_RUNS.get(env.AI_RUNS.idFromName(result.run.id));
          const scheduled = await job.fetch(
            new Request("https://internal.invalid/schedule", {
              method: "POST",
              body: JSON.stringify({
                authorization: request.headers.get("Authorization"),
                user: user.id,
                run: result.run,
                wallet: data.useWallet,
              }),
            }),
          );
          if (!scheduled.ok) throw new ApiError("REQUEST_FAILED", 503);
        }
        return json(result.run, 202);
      }
      const cancel = path.match(/^\/ai\/runs\/([^/]+)\/cancel$/);
      if (cancel && method === "POST") {
        const result = await db
          .from("ai_runs")
          .select("id")
          .eq("id", uuid(cancel[1]))
          .single();
        if (result.error) throw new ApiError("NOT_FOUND", 404);
        const saved = await ledger
          .from("ai_runs")
          .update({ cancel_requested: true })
          .eq("id", result.data.id);
        if (saved.error) throw new ApiError("REQUEST_FAILED");
        return json({ cancelled: true });
      }
      if (path === "/ai/attachments" && method === "POST") {
        const data = await body(request, 14500000);
        const id = uuid(data.conversation);
        const access = await db
          .from("ai_conversations")
          .select("id")
          .eq("id", id)
          .single();
        if (access.error) throw new ApiError("NOT_FOUND", 404);
        const file = await validateAttachment(
          data.name,
          data.mime,
          data.base64,
        );
        const fileId = await rpc<string>(ledger, "ai_upload", {
          p_user: user.id,
          p_conversation: id,
          p_name: file.name,
          p_mime: file.mime,
          p_bytes: file.bytes,
          p_content: file.content,
        });
        return json(
          { id: fileId, name: file.name, mime: file.mime, bytes: file.bytes },
          201,
        );
      }
      const attachment = path.match(/^\/ai\/attachments\/([^/]+)$/);
      if (attachment && method === "DELETE") {
        const result = await db
          .from("ai_attachments")
          .select("id")
          .eq("id", uuid(attachment[1]))
          .single();
        if (result.error) throw new ApiError("NOT_FOUND", 404);
        const deleted = await ledger
          .from("ai_attachments")
          .delete()
          .eq("id", result.data.id);
        if (deleted.error) throw new ApiError("REQUEST_FAILED");
        return json({ deleted: true });
      }
      const proposal = path.match(/^\/ai\/proposals\/([^/]+)\/apply$/);
      if (proposal && method === "POST") {
        if (env.AI_WRITES_ENABLED !== "true")
          throw new ApiError("WRITES_DISABLED", 403);
        const proposalAccess = await db
          .from("ai_proposals")
          .select("action_type")
          .eq("id", uuid(proposal[1]))
          .single();
        if (proposalAccess.error) throw new ApiError("NOT_FOUND", 404);
        if (
          proposalAccess.data.action_type !== "finance.update_profile" &&
          env.AI_ACTIONS_ENABLED !== "true"
        )
          throw new ApiError("WRITES_DISABLED", 403);
        const data = await body(request);
        if (data.revision === undefined || data.requestId === undefined)
          return json(
            await rpc(db, "ai_apply_proposal", { p_id: uuid(proposal[1]) }),
          );
        const result =
          proposalAccess.data.action_type === "life.create_inbox"
            ? await rpc(db, "ai_execute_life_inbox_proposal", {
                p_id: uuid(proposal[1]),
                p_revision: Number(data.revision),
                p_request: uuid(data.requestId),
              })
            : await rpc(db, "ai_execute_action_proposal_with_preference", {
                p_id: uuid(proposal[1]),
                p_revision: Number(data.revision),
                p_request: uuid(data.requestId),
                p_skip_review: data.skipReview === true,
              });
        return json(result);
      }
      const proposalEdit = path.match(/^\/ai\/proposals\/([^/]+)$/);
      if (proposalEdit && method === "PATCH") {
        if (env.AI_WRITES_ENABLED !== "true")
          throw new ApiError("WRITES_DISABLED", 403);
        const proposalAccess = await db
          .from("ai_proposals")
          .select("action_type")
          .eq("id", uuid(proposalEdit[1]))
          .single();
        if (proposalAccess.error) throw new ApiError("NOT_FOUND", 404);
        if (
          proposalAccess.data.action_type !== "finance.update_profile" &&
          env.AI_ACTIONS_ENABLED !== "true"
        )
          throw new ApiError("WRITES_DISABLED", 403);
        const data = await body(request);
        return json(
          await rpc(db, "ai_update_action_proposal", {
            p_id: uuid(proposalEdit[1]),
            p_revision: Number(data.revision),
            p_payload: data.payload,
          }),
        );
      }
      const proposalCancel = path.match(/^\/ai\/proposals\/([^/]+)\/cancel$/);
      if (proposalCancel && method === "POST") {
        const data = await body(request);
        return json(
          await rpc(db, "ai_cancel_action_proposal", {
            p_id: uuid(proposalCancel[1]),
            p_revision: Number(data.revision),
          }),
        );
      }
      if (path === "/ai/action-preference" && method === "GET") {
        return json(
          await rpc(db, "ai_action_preference", {
            p_household: uuid(url.searchParams.get("household")),
            p_confirm_routine: null,
          }),
        );
      }
      if (
        path === "/ai/action-preference" &&
        (method === "PUT" || method === "POST")
      ) {
        const data = await body(request);
        if (typeof data.confirmRoutine !== "boolean")
          throw new ApiError("INVALID_REQUEST");
        return json(
          await rpc(db, "ai_action_preference", {
            p_household: uuid(data.household),
            p_confirm_routine: data.confirmRoutine,
          }),
        );
      }
      if (
        ["/billing/checkout", "/billing/topups", "/billing/portal"].includes(
          path,
        ) &&
        method === "POST"
      ) {
        const data = await body(request);
        const result = await checkout(
          env,
          user.id,
          data.selection,
          data.requestId,
          path === "/billing/portal",
        );
        return json({ url: result.url });
      }
      throw new ApiError("NOT_FOUND", 404);
    } catch (error) {
      return json(
        { error: error instanceof ApiError ? error.code : "REQUEST_FAILED" },
        error instanceof ApiError ? error.status : 500,
      );
    }
  },
};
