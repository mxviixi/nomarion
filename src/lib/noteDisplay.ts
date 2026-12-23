import type { NoteRevision } from "./notes";

export function relativeTime(value: string) {
  const minutes = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(value)) / 60000),
  );
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} hr ago`;
  if (minutes < 2880) return "Yesterday";
  return new Date(value).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}
export function groupHistory(revisions: NoteRevision[]) {
  const groups: NoteRevision[][] = [];
  for (const revision of revisions) {
    const group = groups.at(-1);
    const last = group?.at(-1);
    if (
      last &&
      last.actor_id === revision.actor_id &&
      Date.parse(last.created_at) - Date.parse(revision.created_at) < 5 * 60000
    )
      group!.push(revision);
    else groups.push([revision]);
  }
  return groups;
}
