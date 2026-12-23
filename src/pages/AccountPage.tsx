import { useEffect, useRef, useState, type FormEvent } from "react";
import { KeyRound, Plus, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { useHouseholds } from "../lib/households";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { PublicInformationLinks } from "../components/PublicInformationLinks";
import {
  getAIActionPreference,
  getAIActionCapabilities,
  setAIActionPreference,
} from "../lib/ai/client";

export function AccountPage() {
  const { current, setCurrentId } = useHouseholds();
  const { user } = useAuth();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteMessage, setDeleteMessage] = useState("");
  const [confirmRoutine, setConfirmRoutine] = useState(true);
  const [preferenceLoading, setPreferenceLoading] = useState(true);
  const [preferenceMessage, setPreferenceMessage] = useState("");
  const [automaticActionsEnabled, setAutomaticActionsEnabled] = useState(false);
  const preferenceHousehold = useRef(current?.id ?? "");
  useEffect(() => {
    let alive = true;
    preferenceHousehold.current = current?.id ?? "";
    setConfirmRoutine(true);
    setAutomaticActionsEnabled(false);
    setPreferenceLoading(true);
    setPreferenceMessage("");
    if (!current?.id) {
      setPreferenceLoading(false);
      return;
    }
    Promise.all([getAIActionPreference(current.id), getAIActionCapabilities()])
      .then(([value, capabilities]) => {
        if (alive) {
          setConfirmRoutine(value.confirmRoutine);
          setAutomaticActionsEnabled(capabilities.automaticActionsEnabled === true);
        }
      })
      .catch((cause) => {
        if (alive)
          setPreferenceMessage(
            cause instanceof Error ? cause.message : "The preference could not be loaded.",
          );
      })
      .finally(() => {
        if (alive) setPreferenceLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [current?.id]);

  async function changeActionPreference(next: boolean) {
    if (!current?.id) return;
    const householdId = current.id;
    const previous = confirmRoutine;
    setConfirmRoutine(next);
    setPreferenceLoading(true);
    setPreferenceMessage("");
    try {
      const saved = await setAIActionPreference(householdId, next);
      if (preferenceHousehold.current !== householdId) return;
      setConfirmRoutine(saved.confirmRoutine);
      setPreferenceMessage("Ask Luna preference saved.");
    } catch (cause) {
      if (preferenceHousehold.current !== householdId) return;
      setConfirmRoutine(previous);
      setPreferenceMessage(
        cause instanceof Error ? cause.message : "The preference could not be saved.",
      );
    } finally {
      if (preferenceHousehold.current === householdId)
        setPreferenceLoading(false);
    }
  }
  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const { data, error } = await supabase!.rpc("create_household", {
      p_name: name,
    });
    if (error) setMessage(error.message);
    else {
      setCurrentId(data as string);
      setName("");
      setMessage("Household created.");
    }
    setBusy(false);
  }
  async function deleteAccount(event: FormEvent) {
    event.preventDefault();
    if (!user?.email || confirmation !== "DELETE MY ACCOUNT") return;
    setDeleting(true);
    setDeleteMessage("");
    try {
      const reauthenticated = await supabase!.auth.signInWithPassword({
        email: user.email,
        password,
      });
      if (reauthenticated.error)
        throw new Error("Your password was not accepted.");
      const result = await supabase!.rpc("delete_account", {
        p_confirmation: confirmation,
      });
      if (result.error) {
        if (result.error.message.includes("ACCOUNT_TRANSFER_REQUIRED"))
          throw new Error(
            "Choose another administrator for each shared household before deleting your account.",
          );
        throw result.error;
      }
      localStorage.removeItem("nomarion-household");
      sessionStorage.clear();
      await supabase!.auth.signOut({ scope: "local" });
    } catch (cause) {
      setDeleteMessage(
        cause instanceof Error
          ? cause.message
          : "Your account could not be deleted. Please try again.",
      );
      setDeleting(false);
    }
  }
  return (
    <main>
      <header className="page-header compact">
        <div>
          <h1>Account & households</h1>
        </div>
      </header>
      <section className="admin-split">
        <div className="admin-section">
          <h2>New household</h2>
          <form onSubmit={create} className="stack-form">
            <label>
              Household name
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder="Lake house"
              />
            </label>
            {message && <p className="form-message">{message}</p>}
            <button className="primary" disabled={busy}>
              <Plus />
              {busy ? "Creating…" : "Create household"}
            </button>
          </form>
        </div>
        <div className="admin-section">
          <p className="eyebrow">SECURITY</p>
          <h2>Password</h2>
          <Link className="secondary account-link" to="/auth/update-password">
            <KeyRound />
            Change password
          </Link>
        </div>
      </section>
      <section className="admin-section account-luna-settings" aria-labelledby="luna-settings-title">
        <p className="eyebrow">ASK LUNA</p>
        <h2 id="luna-settings-title">Action reviews</h2>
        <label className="account-setting-toggle">
          <input
            type="checkbox"
            checked={confirmRoutine}
            disabled={
              preferenceLoading ||
              !current ||
              (!automaticActionsEnabled && confirmRoutine)
            }
            aria-describedby={!automaticActionsEnabled ? "automatic-actions-unavailable" : undefined}
            onChange={(event) => void changeActionPreference(event.target.checked)}
          />
          <span>
            <strong>Confirm before making routine changes</strong>
            <small>
              Luna will show an editable review before saving. Finance, sensitive changes, and unclear requests always require review.
            </small>
          </span>
        </label>
        {!automaticActionsEnabled && current && !preferenceLoading && (
          <p className="muted" id="automatic-actions-unavailable">Routine actions currently require review.</p>
        )}
        {!current && <p className="muted">Select a household to manage this preference.</p>}
        {preferenceMessage && <p className="form-message" role="status">{preferenceMessage}</p>}
      </section>
      <section
        className="account-danger-zone"
        aria-labelledby="delete-account-title"
      >
        <Trash2 aria-hidden="true" />
        <div>
          <p className="eyebrow">DANGER ZONE</p>
          <h2 id="delete-account-title">Delete account</h2>
          <p>
            Permanently deletes your account, your Finance profiles and recurring
            schedules, and your private Health and Luna data. Shared household
            history remains without your profile.
            Households where you are the only member are also deleted.
          </p>
          <p>
            If other people share a household where you are the only
            administrator, appoint another administrator first.
          </p>
          <form onSubmit={deleteAccount} className="stack-form">
            <label>
              Confirm your password
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </label>
            <label>
              Type <strong>DELETE MY ACCOUNT</strong> to confirm
              <input
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                autoComplete="off"
                required
              />
            </label>
            {deleteMessage && (
              <p className="error" role="alert">
                {deleteMessage}
              </p>
            )}
            <button
              className="danger"
              disabled={
                deleting || !password || confirmation !== "DELETE MY ACCOUNT"
              }
            >
              <Trash2 aria-hidden="true" />
              {deleting ? "Deleting account…" : "Permanently delete account"}
            </button>
          </form>
        </div>
      </section>
      <PublicInformationLinks />
    </main>
  );
}
