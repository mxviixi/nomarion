import { useMemo } from "react";
import { Info } from "lucide-react";
import { AIChat, type AITransport } from "../components/AIChat";
import { LocalLunaPlanner } from "../components/LocalLunaPlanner";
import { ThemeToggle } from "../components/ThemeToggle";
import { useOptionalLocalDemo } from "../lib/localDemo";
import { previewAction } from "../lib/ai/previewActions";
import {
  MODELS,
  type Message,
  type Conversation,
  type Attachment,
  type Proposal,
} from "../../shared/ai/catalog";
export function AIPreview() {
  const demo = useOptionalLocalDemo();
  const request = useMemo(() => {
    const threads: Conversation[] = [];
    const contents = new Map<
      string,
      { messages: Message[]; attachments: Attachment[]; proposals: Proposal[] }
    >();
    let confirmRoutine = true;
    const transport: AITransport = async <T,>(
      path: string,
      options?: RequestInit,
    ): Promise<T> => {
      const data = options?.body ? JSON.parse(String(options.body)) : {};
      const conversationId =
        path.match(/^\/ai\/conversations\/([^/?]+)/)?.[1] ?? data.conversation;
      const state = contents.get(conversationId) ??
        [...contents.values()].find((item) =>
          item.attachments.some((file) => path.endsWith(file.id)),
        ) ?? { messages: [], attachments: [], proposals: [] };
      const { messages, attachments, proposals } = state;
      let result: unknown;
      const proposalId = path.match(/^\/ai\/proposals\/([^/?]+)/)?.[1];
      const proposal = [...contents.values()]
        .flatMap((entry) => entry.proposals)
        .find((entry) => entry.id === proposalId);
      if (path.startsWith("/ai/action-preference")) {
        if (options?.method === "POST") confirmRoutine = data.confirmRoutine;
        result = { confirmRoutine };
      } else if (proposal) {
        if (data.revision !== undefined && data.revision !== proposal.revision)
          throw new Error("This proposal changed. Reopen its latest version.");
        if (options?.method === "PATCH") {
          proposal.payload = data.payload;
          proposal.revision = (proposal.revision ?? 1) + 1;
          if (proposal.action_type === "finance.update_profile")
            proposal.plan = data.payload.plan;
          result = proposal;
        } else if (path.endsWith("/apply")) {
          proposal.status = "applied";
          proposal.applied_at = new Date().toISOString();
          proposal.receipt = {
            proposalId: proposal.id,
            status: "applied",
            actionType: proposal.action_type,
            result: proposal.payload,
          };
          if (data.skipReview) confirmRoutine = false;
          result = proposal.receipt;
        } else if (path.endsWith("/cancel")) {
          proposal.status = "cancelled";
          result = proposal;
        } else result = proposal;
      } else if (path === "/ai/entitlements")
        result = {
          tier: "base",
          weekly: 312000,
          monthly: 962000,
          wallet: 0,
          weekEnd: "2026-09-14T00:00:00Z",
          monthEnd: "2026-10-12T00:00:00Z",
          enabled: true,
          actionsEnabled: true,
          automaticActionsEnabled: true,
          billingEnabled: false,
          models: MODELS.filter((m) => m.base),
        };
      else if (path.startsWith("/ai/conversations?")) result = threads;
      else if (path === "/ai/conversations") {
        const thread = {
          id: crypto.randomUUID(),
          title: "Preview conversation",
          household_id: "sample",
          focus: data.focus,
          created_at: new Date().toISOString(),
          last_activity_at: new Date().toISOString(),
          archived_at: null,
          favorite: false,
          category: "general" as const,
          classification_source: "unclassified" as const,
          classification_confidence: null,
          category_locked: false,
          expires_at: new Date(Date.now() + 90 * 86400000).toISOString(),
        };
        threads.push(thread);
        contents.set(thread.id, {
          messages: [],
          attachments: [],
          proposals: [],
        });
        result = thread;
      } else if (path.endsWith("/runs")) {
        const action = previewAction(data.message);
        if (action) {
          action.conversation_id = conversationId;
          if (
            !confirmRoutine &&
            action.action_type !== "finance.update_profile"
          ) {
            action.status = "applied";
            action.applied_at = new Date().toISOString();
            action.review_required = false;
            action.receipt = {
              proposalId: action.id,
              status: "applied",
              actionType: action.action_type,
              result: action.payload,
            };
          }
          proposals.push(action);
        }
        messages.push(
          {
            id: crypto.randomUUID(),
            role: "user",
            content: data.message,
            created_at: new Date().toISOString(),
            run_id: null,
          },
          {
            id: crypto.randomUUID(),
            role: "assistant",
            content: action
              ? action.status === "applied"
                ? "Saved in this fictional preview session. No app records changed."
                : "Here is a fictional action to review. No model was called and no app records will change."
              : "This is a local interface preview; no model was called. Try ‘Log a workout’, ‘Create a task’, ‘Reschedule a task’, ‘Append to a note’, or ‘Update my Finance profile’ to review fictional actions.",
            created_at: new Date().toISOString(),
            run_id: null,
          },
        );
        result = { id: crypto.randomUUID(), state: "completed" };
      } else if (path === "/ai/attachments") {
        const file = {
          id: crypto.randomUUID(),
          name: data.name,
          mime: data.mime,
          bytes: atob(data.base64).length,
        };
        attachments.push(file);
        result = file;
      } else if (options?.method === "DELETE") {
        if (path.startsWith("/ai/attachments/"))
          attachments.splice(
            attachments.findIndex((a) => path.endsWith(a.id)),
            1,
          );
        else {
          threads.splice(
            threads.findIndex((t) => path.endsWith(t.id)),
            1,
          );
          messages.splice(0);
          attachments.splice(0);
        }
        result = { deleted: true };
      } else
        result = {
          messages: [...messages],
          attachments: [...attachments],
          proposals: [...proposals],
          run: null,
        };
      // A mock response must not share mutable arrays with React state.
      return structuredClone(result) as T;
    };
    return transport;
  }, []);
  return (
    <main className="ai-page ai-preview">
      {demo ? (
        <h1 className="ai-visually-hidden">Luna preview</h1>
      ) : (
        <ThemeToggle />
      )}
      <div className="ai-preview-info">
        <span className="muted">
          {demo ? "Local planner · fictional chat" : "Demo · fictional saves"}
        </span>
        <details className="ai-preview-help">
          <summary aria-label="About Ask Luna" title="About Ask Luna">
            <Info size={20} aria-hidden="true" />
          </summary>
          <div className="ai-preview-help-content">
            <strong>About Ask Luna</strong>
            <p>
              This is a local interface preview. No AI is called and there is no
              AI spend. Reviewed planner actions affect only this demo session;
              chat saves are fictional.
            </p>
            <p>
              Try “Log a workout”, “Create a task”, “Reschedule a task”, “Append
              to a note”, or “Update my Finance profile”.
            </p>
          </div>
        </details>
      </div>
      {demo ? <LocalLunaPlanner demo={demo} /> : null}
      <AIChat
        household="sample"
        householdName={demo?.householdName ?? "Sample household"}
        focus="finance"
        request={request}
      />
    </main>
  );
}
