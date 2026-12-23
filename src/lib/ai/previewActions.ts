import type { Proposal } from "../../../shared/ai/catalog";
import { SAMPLE_PLAN } from "../finance";

/** Fictional, in-memory fixtures. This is not an intent parser or a live adapter. */
export function previewAction(message: string): Proposal | null {
  const common = {
    id: crypto.randomUUID(),
    revision: 1,
    review_required: true,
    status: "pending" as const,
    receipt: null,
    plan: null,
    before_plan: null,
    applied_at: null,
    expires_at: new Date(Date.now() + 86400000).toISOString(),
  };
  if (/walk|workout/i.test(message))
    return { ...common, action_type: "fitness.create_workout", payload: {
      title: "Walk", date: "2026-09-27", minutes: 30, details: "Fictional preview workout", source_plan: null,
    }, before_state: {} };
  if (/reschedule|move.*task/i.test(message))
    return { ...common, action_type: "home.reschedule_task", payload: {
      plan_id: "preview-plan", plan_version: 1, occurrence_version: 1, due_date: "2026-10-02",
    }, before_state: { title: "Replace air filter", due_date: "2026-09-30" } };
  if (/task|filter/i.test(message))
    return { ...common, action_type: "home.create_task", payload: {
      title: "Replace air filter", due_date: "2026-10-02", location: "Hallway", instructions: "Fictional preview task", item_id: null, assignee: null,
    }, before_state: {} };
  if (/note|checklist/i.test(message))
    return { ...common, action_type: "notes.append_block", payload: {
      note_id: "preview-note", expected_revision: 1, kind: "check", text: "Buy replacement filters", block_id: null,
    }, before_state: { title: "Household checklist", revision: 1 } };
  if (/update.*financ|change.*income/i.test(message)) {
    const before = { ...SAMPLE_PLAN };
    const plan = { ...before, income: before.income + 100 };
    return { ...common, action_type: "finance.update_profile", plan, before_plan: before, payload: { plan }, before_state: before };
  }
  return null;
}
