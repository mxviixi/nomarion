import type { HomeItem, HomePlan } from "../../lib/homeTypes";
import type { HomeAction } from "./HomeActionForm";
export type HomeEditor =
  | { kind: "item"; item?: HomeItem; initialKind?: HomeItem["kind"] }
  | { kind: "plan"; plan?: HomePlan; item?: HomeItem }
  | { kind: "settings" }
  | HomeAction;
