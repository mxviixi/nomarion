import { useEffect, useRef, useState, type FormEvent } from "react";
import { Check, Copy, Plus, Shield, Trash2, UserMinus } from "lucide-react";
import { APPS, type AppId } from "../lib/apps";
import { supabase } from "../lib/supabase";
import { useAuth } from "../lib/auth";
import { useHouseholds } from "../lib/households";
import type { Invite, Role } from "../lib/types";
import { publicAppUrl } from "../lib/platform";
function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}
export function AdminPage() {
  const { user } = useAuth();
  const { current, membership, members, roles, assignments, refresh } =
    useHouseholds();
  const [notice, setNotice] = useState("");
  const [roleName, setRoleName] = useState("");
  const [roleApps, setRoleApps] = useState<AppId[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteLink, setInviteLink] = useState("");
  const [householdName, setHouseholdName] = useState(current?.name ?? "");
  const [busy, setBusy] = useState(false);
  const [invites, setInvites] = useState<Invite[]>([]);
  const inviteGeneration = useRef(0);
  async function loadInvites() {
    if (!current?.id || !membership?.is_admin) return;
    const request = ++inviteGeneration.current;
    const { data, error } = await supabase!
      .from("household_invites")
      .select(
        "id,household_id,intended_email,expires_at,max_uses,use_count,revoked_at,created_at",
      )
      .eq("household_id", current.id)
      .order("created_at", { ascending: false });
    if (request !== inviteGeneration.current) return;
    if (error) {
      setNotice(error.message);
      return;
    }
    setInvites((data ?? []) as Invite[]);
  }
  useEffect(() => {
    setHouseholdName(current?.name ?? "");
    setInviteLink("");
    setInvites([]);
    void loadInvites();
    return () => {
      inviteGeneration.current += 1;
    };
  }, [current?.id, current?.name, membership?.is_admin]);
  if (!membership?.is_admin)
    return (
      <main className="empty">
        <Shield />
        <h1>Household admins only</h1>
        <p>App roles and administration are separate permissions.</p>
      </main>
    );
  async function rpc(name: string, args: Record<string, unknown>) {
    if (busy) return false;
    setBusy(true);
    setNotice("");
    const { error } = await supabase!.rpc(name, args);
    if (error) setNotice(error.message);
    else await refresh();
    setBusy(false);
    return !error;
  }
  async function createRole(event: FormEvent) {
    event.preventDefault();
    const succeeded = await rpc("create_household_role", {
      p_household_id: current!.id,
      p_name: roleName,
      p_app_ids: roleApps,
    });
    if (succeeded) {
      setRoleName("");
      setRoleApps([]);
    }
  }
  async function createInvite(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    const token = randomToken();
    const { error } = await supabase!.rpc("create_household_invite", {
      p_household_id: current!.id,
      p_intended_email: inviteEmail || null,
      p_expires_at: new Date(Date.now() + 7 * 864e5).toISOString(),
      p_max_uses: 1,
      p_raw_token: token,
    });
    if (error) {
      setNotice(error.message);
      setBusy(false);
      return;
    }
    setInviteLink(publicAppUrl(`/invite/${token}`));
    setInviteEmail("");
    setBusy(false);
    await loadInvites();
  }
  async function assignRole(userId: string, roleId: string) {
    const currentRoleIds = assignments
      .filter((a) => a.user_id === userId)
      .map((a) => a.role_id);
    const next = currentRoleIds.includes(roleId)
      ? currentRoleIds.filter((id) => id !== roleId)
      : [...currentRoleIds, roleId];
    await rpc("set_member_roles", {
      p_household_id: current!.id,
      p_user_id: userId,
      p_role_ids: next,
    });
  }
  return (
    <main className={busy ? "admin-busy" : ""}>
      <header className="page-header compact">
        <div>
          <p className="eyebrow">HOUSEHOLD SETTINGS</p>
          <h1>{current?.name}</h1>
        </div>
      </header>
      {notice && <p className="notice">{notice}</p>}
      <section className="admin-section">
        <form
          className="stack-form"
          onSubmit={(e) => {
            e.preventDefault();
            void rpc("update_household_name", {
              p_household_id: current!.id,
              p_name: householdName,
            });
          }}
        >
          <label>
            Household name
            <input
              value={householdName}
              onChange={(e) => setHouseholdName(e.target.value)}
              required
            />
          </label>
          <button className="secondary" disabled={busy}>
            {busy ? "Saving…" : "Save name"}
          </button>
        </form>
      </section>
      <section className="admin-section">
        <div className="section-title">
          <div>
            <p className="eyebrow">PEOPLE</p>
            <h2>Members</h2>
          </div>
        </div>
        <div className="member-list">
          {members.map((member) => (
            <div className="member" key={member.user_id}>
              <div className="avatar">
                {(member.profile?.display_name ?? "Member")[0]}
              </div>
              <div className="member-main">
                <strong>
                  {member.profile?.display_name || "Household member"}
                  {member.user_id === user?.id ? " (you)" : ""}
                </strong>
                <span>{member.is_admin ? "Administrator" : "Member"}</span>
                <div className="role-checks">
                  {roles.map((role) => (
                    <label key={role.id}>
                      <input
                        type="checkbox"
                        checked={assignments.some(
                          (a) =>
                            a.user_id === member.user_id &&
                            a.role_id === role.id,
                        )}
                        onChange={() =>
                          void assignRole(member.user_id, role.id)
                        }
                      />
                      {role.name}
                    </label>
                  ))}
                </div>
              </div>
              <div className="row-actions">
                <button
                  title="Toggle admin"
                  onClick={() =>
                    void rpc("set_member_admin", {
                      p_household_id: current!.id,
                      p_user_id: member.user_id,
                      p_is_admin: !member.is_admin,
                    })
                  }
                >
                  <Shield className={member.is_admin ? "active-icon" : ""} />
                </button>
                {member.user_id !== user?.id && (
                  <button
                    title="Remove member"
                    onClick={() =>
                      void rpc("remove_household_member", {
                        p_household_id: current!.id,
                        p_user_id: member.user_id,
                      })
                    }
                  >
                    <UserMinus />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="admin-split">
        <div className="admin-section">
          <h2>App roles</h2>
          <p>
            Roles organize My Apps; they don’t grant data access. Other apps
            remain available under Other Apps.
          </p>
          {roles.map((role) => (
            <RoleRow
              key={role.id}
              role={role}
              save={(name, apps) =>
                void rpc("update_household_role", {
                  p_role_id: role.id,
                  p_name: name,
                  p_app_ids: apps,
                })
              }
              remove={() =>
                void rpc("delete_household_role", { p_role_id: role.id })
              }
            />
          ))}
          <form onSubmit={createRole} className="stack-form">
            <label>
              Role name
              <input
                value={roleName}
                onChange={(e) => setRoleName(e.target.value)}
                placeholder="e.g. Parents"
                required
              />
            </label>
            <div className="checks">
              {APPS.map((app) => (
                <label key={app.id}>
                  <input
                    type="checkbox"
                    checked={roleApps.includes(app.id)}
                    onChange={() =>
                      setRoleApps((currentApps) =>
                        currentApps.includes(app.id)
                          ? currentApps.filter((id) => id !== app.id)
                          : [...currentApps, app.id],
                      )
                    }
                  />
                  {app.name}
                </label>
              ))}
            </div>
            <button className="secondary" disabled={busy}>
              <Plus />
              Add role
            </button>
          </form>
        </div>
        <div className="admin-section">
          <h2>Invite someone</h2>
          <p>
            Links expire in seven days. Share the link yourself; no email is
            sent.
          </p>
          <form onSubmit={createInvite} className="stack-form">
            <label>
              Intended email (optional)
              <input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="name@example.com"
              />
            </label>
            <button className="primary" disabled={busy}>
              {busy ? "Working…" : "Create invite link"}
            </button>
          </form>
          {inviteLink && (
            <div className="invite-link">
              <input readOnly value={inviteLink} />
              <button
                onClick={() => void navigator.clipboard.writeText(inviteLink)}
              >
                <Copy />
                Copy
              </button>
            </div>
          )}
          <div className="invite-list">
            {invites.map((invite) => (
              <div className="role-row" key={invite.id}>
                <div>
                  <strong>{invite.intended_email || "Shareable link"}</strong>
                  <span>
                    {invite.revoked_at
                      ? "Revoked"
                      : invite.use_count >= invite.max_uses
                        ? "Used"
                        : `Expires ${new Date(invite.expires_at).toLocaleDateString()}`}
                  </span>
                </div>
                {!invite.revoked_at && invite.use_count < invite.max_uses && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      void rpc("revoke_household_invite", {
                        p_invite_id: invite.id,
                      }).then(loadInvites)
                    }
                  >
                    Revoke
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
function RoleRow({
  role,
  save,
  remove,
}: {
  role: Role;
  save: (name: string, apps: AppId[]) => void;
  remove: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(role.name);
  const [apps, setApps] = useState<AppId[]>(role.apps);
  if (editing)
    return (
      <form
        className="role-editor"
        onSubmit={(event) => {
          event.preventDefault();
          save(name, apps);
          setEditing(false);
        }}
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        <div className="checks">
          {APPS.map((app) => (
            <label key={app.id}>
              <input
                type="checkbox"
                checked={apps.includes(app.id)}
                onChange={() =>
                  setApps((current) =>
                    current.includes(app.id)
                      ? current.filter((id) => id !== app.id)
                      : [...current, app.id],
                  )
                }
              />
              {app.name}
            </label>
          ))}
        </div>
        <div>
          <button className="secondary">Save role</button>
          <button type="button" onClick={() => setEditing(false)}>
            Cancel
          </button>
        </div>
      </form>
    );
  return (
    <div className="role-row">
      <div>
        <button className="role-name" onClick={() => setEditing(true)}>
          <strong>{role.name}</strong>
        </button>
        <span>
          {role.apps.length ? role.apps.join(" · ") : "No apps assigned"}
        </span>
      </div>
      {!role.is_default ? (
        <button onClick={remove} title="Delete role">
          <Trash2 />
        </button>
      ) : (
        <Check />
      )}
    </div>
  );
}
