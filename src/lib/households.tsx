import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useAuth } from "./auth";
import type { AppId } from "./apps";
import { loadHouseholdBootstrap } from "./householdBootstrap";
import { endPerformanceSpan, startPerformanceSpan } from "./performance";
import type { Household, Membership, Role } from "./types";

type Assignment = { user_id: string; role_id: string };
type HouseholdContext = {
  households: Household[];
  current: Household | null;
  setCurrentId: (id: string) => void;
  membership: Membership | null;
  members: Membership[];
  roles: Role[];
  assignments: Assignment[];
  roleAppIds: AppId[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
};
const Context = createContext<HouseholdContext>({
  households: [],
  current: null,
  setCurrentId: () => {},
  membership: null,
  members: [],
  roles: [],
  assignments: [],
  roleAppIds: [],
  loading: true,
  error: null,
  refresh: async () => {},
});

export function HouseholdProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [households, setHouseholds] = useState<Household[]>([]);
  const [currentId, setId] = useState(
    () => localStorage.getItem("nomarion-household") ?? "",
  );
  const [members, setMembers] = useState<Membership[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [householdAccountId, setHouseholdAccountId] = useState<string | null>(
    null,
  );
  const [detailScope, setDetailScope] = useState("");
  const generation = useRef(0);
  const acceptedSelection = useRef("");
  const refresh = useCallback(async () => {
    const request = ++generation.current;
    if (!user) {
      setHouseholds([]);
      setMembers([]);
      setRoles([]);
      setAssignments([]);
      setHouseholdAccountId(null);
      setDetailScope("");
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    setMembers([]);
    setRoles([]);
    setAssignments([]);
    setDetailScope("");
    startPerformanceSpan("household-bootstrap");
    try {
      const bootstrap = await loadHouseholdBootstrap(currentId || null);
      if (request !== generation.current) return;
      const selected = bootstrap.currentHouseholdId ?? "";
      setHouseholds(bootstrap.households);
      setHouseholdAccountId(user.id);
      setMembers(bootstrap.members);
      setRoles(bootstrap.roles);
      setAssignments(bootstrap.assignments);
      setDetailScope(selected ? `${user.id}:${selected}` : "");
      if (selected !== currentId) {
        acceptedSelection.current = selected;
        setId(selected);
      }
      if (selected) localStorage.setItem("nomarion-household", selected);
      else localStorage.removeItem("nomarion-household");
      setLoading(false);
      endPerformanceSpan("household-bootstrap");
    } catch (reason) {
      if (request !== generation.current) return;
      setHouseholds([]);
      setHouseholdAccountId(null);
      setError(
        reason instanceof Error
          ? reason.message
          : "We couldn’t load your household.",
      );
      setLoading(false);
      endPerformanceSpan("household-bootstrap");
    }
  }, [user, currentId]);
  useEffect(() => {
    if (acceptedSelection.current && acceptedSelection.current === currentId) {
      acceptedSelection.current = "";
      return;
    }
    void refresh();
    return () => {
      generation.current += 1;
    };
  }, [refresh]);
  const setCurrentId = (id: string) => {
    generation.current += 1;
    setId(id);
    setMembers([]);
    setRoles([]);
    setAssignments([]);
    setDetailScope("");
    setError(null);
    setLoading(true);
  };
  const accountHouseholds = householdAccountId === user?.id ? households : [];
  const detailsMatch = detailScope === `${user?.id ?? ""}:${currentId}`;
  const scopedMembers = detailsMatch ? members : [];
  const scopedRoles = detailsMatch ? roles : [];
  const scopedAssignments = detailsMatch ? assignments : [];
  const current = accountHouseholds.find((h) => h.id === currentId) ?? null;
  const membership = scopedMembers.find((m) => m.user_id === user?.id) ?? null;
  const myRoles = new Set(
    scopedAssignments
      .filter((a) => a.user_id === user?.id)
      .map((a) => a.role_id),
  );
  const roleAppIds = [
    ...new Set(
      scopedRoles.filter((r) => myRoles.has(r.id)).flatMap((r) => r.apps),
    ),
  ];
  const value = useMemo(
    () => ({
      households: accountHouseholds,
      current,
      setCurrentId,
      membership,
      members: scopedMembers,
      roles: scopedRoles,
      assignments: scopedAssignments,
      roleAppIds,
      loading,
      error,
      refresh,
    }),
    [
      accountHouseholds,
      current,
      membership,
      scopedMembers,
      scopedRoles,
      scopedAssignments,
      roleAppIds,
      loading,
      error,
    ],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export const useHouseholds = () => useContext(Context);
