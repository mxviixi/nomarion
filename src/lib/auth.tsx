import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Session, User } from "@supabase/supabase-js";
import { clearNoteDrafts } from "./notes";
import { supabase } from "./supabase";
import { installNativeAuthBridge } from "./nativeAuth";
import { endPerformanceSpan, startPerformanceSpan } from "./performance";
type AuthValue = {
  session: Session | null;
  user: User | null;
  status: "loading" | "authenticated" | "anonymous";
  /** @deprecated Prefer status === "loading". */
  loading: boolean;
  signOut: () => Promise<void>;
};
const AuthContext = createContext<AuthValue>({
  session: null,
  user: null,
  status: "loading",
  loading: true,
  signOut: async () => {},
});
export function AuthProvider({ children }: { children: ReactNode }) {
  const accountId = useRef<string | null>(null);
  const generation = useRef(0);
  const [session, setSession] = useState<Session | null>(null);
  const [status, setStatus] = useState<AuthValue["status"]>(
    supabase ? "loading" : "anonymous",
  );
  useEffect(() => {
    if (!supabase) {
      setStatus("anonymous");
      return;
    }
    startPerformanceSpan("auth-restore");
    const applySession = (next: Session | null) => {
      const previousAccount = accountId.current;
      const nextAccount = next?.user.id ?? null;
      if (previousAccount && previousAccount !== nextAccount)
        clearNoteDrafts(previousAccount);
      accountId.current = nextAccount;
      setSession(next);
      setStatus(next ? "authenticated" : "anonymous");
      endPerformanceSpan("auth-restore");
    };
    const request = generation.current;
    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (request !== generation.current) return;
        applySession(error ? null : data.session);
      })
      .catch(() => {
        if (request === generation.current) applySession(null);
      });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, next) => {
      generation.current += 1;
      if (_event === "SIGNED_OUT") clearNoteDrafts();
      applySession(next);
    });
    const removeNativeBridge = installNativeAuthBridge(supabase);
    return () => {
      removeNativeBridge();
      subscription.unsubscribe();
    };
  }, []);
  const value = useMemo(
    () => ({
      session,
      user: session?.user ?? null,
      status,
      loading: status === "loading",
      signOut: async () => {
        if (!supabase) return;
        const { error } = await supabase.auth.signOut();
        if (error) throw error;
      },
    }),
    [session, status],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
export const useAuth = () => useContext(AuthContext);
