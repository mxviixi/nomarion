import { useState, type FormEvent } from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";
import { BrandMark } from "../components/BrandMark";
import { ThemeToggle } from "../components/ThemeToggle";
import { PublicInformationLinks } from "../components/PublicInformationLinks";
import { publicAppUrl } from "../lib/platform";

const authRequestTimeoutMs = 20_000;

async function waitForAuthRequest<T>(request: Promise<T>) {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () => reject(new Error("AUTH_REQUEST_TIMEOUT")),
          authRequestTimeoutMs,
        );
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export function AuthPage() {
  const invited =
    sessionStorage.getItem("nomarion-return-to")?.startsWith("/invite/") ??
    false;
  const [mode, setMode] = useState<"sign-in" | "sign-up" | "forgot">(
    invited ? "sign-up" : "sign-in",
  );
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(() => {
    const pending = sessionStorage.getItem("nomarion-auth-message") ?? "";
    sessionStorage.removeItem("nomarion-auth-message");
    return pending;
  });
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!supabase || busy) return;
    setBusy(true);
    setMessage("");
    try {
      let error;
      if (mode === "sign-in")
        ({ error } = await waitForAuthRequest(
          supabase.auth.signInWithPassword({ email, password }),
        ));
      else if (mode === "sign-up") {
        const returnTo = sessionStorage.getItem("nomarion-return-to");
        const token = returnTo?.match(/^\/invite\/(.+)$/)?.[1];
        if (!token) {
          setMessage(
            "A valid household invitation is required to create an account.",
          );
          return;
        }
        ({ error } = await waitForAuthRequest(
          supabase.auth.signUp({
            email,
            password,
            options: {
              emailRedirectTo: publicAppUrl("/auth/callback"),
              data: {
                display_name: name,
                nomarion_invite_token: token,
              },
            },
          }),
        ));
      } else {
        ({ error } = await waitForAuthRequest(
          supabase.auth.resetPasswordForEmail(email, {
            redirectTo: publicAppUrl("/auth/update-password"),
          }),
        ));
      }
      setMessage(
        error?.message ??
          (mode === "forgot"
            ? "If email delivery is configured for this account, a reset link has been requested."
            : mode === "sign-up"
              ? "Check your email to confirm your account."
              : ""),
      );
    } catch (error) {
      setMessage(
        error instanceof Error && error.message === "AUTH_REQUEST_TIMEOUT"
          ? "Sign-in is taking too long. Check your connection and try again."
          : "Sign-in could not be completed. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-wrap">
      <ThemeToggle compact className="page-theme-toggle" />
      <section className="auth-intro">
        <BrandMark />
        <p className="eyebrow">NOMARION</p>
        <h1>
          A quieter place
          <br />
          for life at home.
        </h1>
        <p>Your household’s plans and details, in one place.</p>
      </section>
      <section className="auth-card">
        <p className="eyebrow">
          {invited
            ? "HOUSEHOLD INVITATION"
            : mode === "forgot"
              ? "ACCOUNT RECOVERY"
              : mode === "sign-up"
                ? "BEGIN YOUR HOUSEHOLD"
                : "WELCOME BACK"}
        </p>
        <h2>
          {mode === "forgot"
            ? "Reset your password"
            : mode === "sign-up"
              ? "Create your account"
              : "Sign in"}
        </h2>
        {invited && (
          <p>Sign in or create an account to accept your invitation.</p>
        )}
        {!invited && mode === "sign-in" && (
          <p>
            Nomarion is currently invitation-only. Ask a household administrator
            to invite your email address. If you expected an invitation, ask the
            sender to check the address and send a new link.
          </p>
        )}
        <form onSubmit={submit}>
          {mode === "sign-up" && (
            <label>
              Your name
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                autoComplete="name"
              />
            </label>
          )}
          <label>
            Email address
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />
          </label>
          {mode !== "forgot" && (
            <label>
              Password
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
                autoComplete={
                  mode === "sign-up" ? "new-password" : "current-password"
                }
              />
            </label>
          )}
          {message && (
            <p className="form-message" role="status">
              {message}
            </p>
          )}
          <button type="submit" className="primary" disabled={busy}>
            {busy
              ? "Please wait…"
              : mode === "forgot"
                ? "Send reset link"
                : mode === "sign-up"
                  ? "Create account"
                  : "Sign in"}
          </button>
        </form>
        <PublicInformationLinks />
        <div className="auth-links">
          {mode === "sign-in" && (
            <button
              onClick={() => {
                setMessage("");
                setMode("forgot");
              }}
            >
              Forgot password?
            </button>
          )}
          {mode === "forgot" && (
            <button
              onClick={() => {
                setMessage("");
                setMode("sign-in");
              }}
            >
              Back to sign in
            </button>
          )}
          {invited && mode !== "forgot" && (
            <button
              onClick={() => {
                setMessage("");
                setMode(mode === "sign-up" ? "sign-in" : "sign-up");
              }}
            >
              {mode === "sign-up"
                ? "Already have an account?"
                : "Create an account"}
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
export function PasswordUpdatePage() {
  const { user } = useAuth();
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!user) return <Navigate to="/auth" />;
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const { error } = await supabase!.auth.updateUser({ password });
    setMessage(error?.message ?? "Password changed.");
    setDone(!error);
    setBusy(false);
  }
  return (
    <main className="auth-wrap">
      <ThemeToggle compact className="page-theme-toggle" />
      <section className="auth-card">
        <p className="eyebrow">ACCOUNT SECURITY</p>
        <h1>Choose a new password.</h1>
        <form onSubmit={submit}>
          <label>
            New password
            <input
              type="password"
              minLength={8}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {message && <p className="form-message">{message}</p>}
          <button className="primary" disabled={busy || done}>
            {busy ? "Updating…" : done ? "Password updated" : "Update password"}
          </button>
          {done && <Link to="/">Return to your household</Link>}
        </form>
      </section>
    </main>
  );
}
