import type { Dispatch, SetStateAction } from "react";
import { Plus } from "lucide-react";
import type { HealthProfile, HealthRecordKind } from "../lib/healthTypes";
import { healthRecordLabels } from "../lib/healthTypes";
import {
  healthLocalDate,
  newGuideAppointment,
  type GuideRecord,
  type GuideAppointment,
} from "../lib/healthGuide";

export function GuideAppointments({
  profile,
  appointments,
  setAppointments,
}: {
  profile: HealthProfile;
  appointments: GuideAppointment[];
  setAppointments: Dispatch<SetStateAction<GuideAppointment[]>>;
}) {
  const updateAppointment = (key: string, patch: Partial<GuideAppointment>) =>
    setAppointments((rows) =>
      rows.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  return (
    <>
      <p>Update visits or add an appointment. No reminders are sent.</p>
      {appointments.length === 0 && (
        <p className="health-muted">
          No appointments yet. Add one or continue to review.
        </p>
      )}
      {appointments.map((row, index) => (
        <fieldset className="health-guide-entry" key={row.key}>
          <legend>
            {row.id ? "Review appointment" : `New appointment ${index + 1}`}
          </legend>
          <div className="health-form-grid">
            <label className="health-form-wide">
              Appointment
              <input
                required
                maxLength={200}
                value={row.title}
                onChange={(e) =>
                  updateAppointment(row.key, { title: e.target.value })
                }
              />
            </label>
            <label>
              Clinician
              <input
                maxLength={200}
                value={row.clinician}
                onChange={(e) =>
                  updateAppointment(row.key, {
                    clinician: e.target.value,
                  })
                }
              />
            </label>
            <label>
              Facility
              <input
                maxLength={300}
                value={row.facility}
                onChange={(e) =>
                  updateAppointment(row.key, {
                    facility: e.target.value,
                  })
                }
              />
            </label>
            <label>
              Date and time
              <input
                required
                type="datetime-local"
                value={row.starts_at ? healthLocalDate(row.starts_at) : ""}
                onChange={(e) =>
                  updateAppointment(row.key, {
                    starts_at: e.target.value
                      ? new Date(e.target.value).toISOString()
                      : "",
                  })
                }
              />
            </label>
            <label>
              Status
              <select
                value={row.status}
                onChange={(e) =>
                  updateAppointment(row.key, {
                    status: e.target.value as GuideAppointment["status"],
                  })
                }
              >
                <option value="upcoming">Upcoming</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
                <option value="no_show">No-show</option>
              </select>
            </label>
            <label className="health-form-wide">
              Reason
              <input
                maxLength={1000}
                value={row.reason}
                onChange={(e) =>
                  updateAppointment(row.key, { reason: e.target.value })
                }
              />
            </label>
            <label>
              Preparation notes
              <textarea
                maxLength={3000}
                value={row.preparation}
                onChange={(e) =>
                  updateAppointment(row.key, {
                    preparation: e.target.value,
                  })
                }
              />
            </label>
            <label>
              Private visit notes
              <textarea
                maxLength={5000}
                value={row.visit_note}
                onChange={(e) =>
                  updateAppointment(row.key, {
                    visit_note: e.target.value,
                  })
                }
              />
            </label>
          </div>
          <p className="health-muted">
            Date and time shown in{" "}
            {Intl.DateTimeFormat().resolvedOptions().timeZone}.
          </p>
          {!row.id && (
            <button
              className="secondary"
              type="button"
              onClick={() =>
                setAppointments(
                  appointments.filter((item) => item.key !== row.key),
                )
              }
            >
              Remove new appointment
            </button>
          )}
        </fieldset>
      ))}
      <button
        className="secondary"
        type="button"
        onClick={() =>
          setAppointments([
            ...appointments,
            newGuideAppointment(profile.timezone),
          ])
        }
      >
        <Plus size={16} /> Add appointment
      </button>
    </>
  );
}

export function GuideRecords({
  kinds,
  records,
  update,
  add,
  remove,
}: {
  kinds: HealthRecordKind[];
  records: GuideRecord[];
  update: (key: string, patch: Partial<GuideRecord>) => void;
  add: (kind: HealthRecordKind) => void;
  remove: (key: string) => void;
}) {
  return (
    <>
      <p>
        Update existing records or add new ones. Use status for inactive or
        resolved records.
      </p>
      {kinds.map((kind) => (
        <section
          className="health-guide-category"
          key={kind}
          aria-label={healthRecordLabels[kind]}
        >
          <h3>{healthRecordLabels[kind]}</h3>
          {!records.some((row) => row.kind === kind) && (
            <p className="health-muted">None recorded.</p>
          )}
          {records
            .filter((row) => row.kind === kind)
            .map((row) => (
              <fieldset className="health-guide-entry" key={row.key}>
                <legend>
                  {row.id ? "Review" : "New"}{" "}
                  {healthRecordLabels[kind].toLowerCase()}
                </legend>
                <div className="health-form-grid">
                  <label>
                    Name
                    <input
                      required
                      maxLength={200}
                      value={row.title}
                      onChange={(e) =>
                        update(row.key, { title: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Status
                    <select
                      value={row.status}
                      onChange={(e) =>
                        update(row.key, {
                          status: e.target.value as GuideRecord["status"],
                        })
                      }
                    >
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                      <option value="resolved">Resolved</option>
                    </select>
                  </label>
                  <label>
                    Relevant date
                    <input
                      type="date"
                      value={row.occurred_on || ""}
                      onChange={(e) =>
                        update(row.key, { occurred_on: e.target.value || null })
                      }
                    />
                  </label>
                  {kind === "medication" && (
                    <label>
                      Schedule
                      <input
                        maxLength={500}
                        value={row.schedule}
                        onChange={(e) =>
                          update(row.key, { schedule: e.target.value })
                        }
                      />
                    </label>
                  )}
                  <label className="health-form-wide">
                    Details
                    <textarea
                      maxLength={2000}
                      value={row.detail}
                      onChange={(e) =>
                        update(row.key, { detail: e.target.value })
                      }
                    />
                  </label>
                </div>
                {!row.id && (
                  <button
                    className="secondary"
                    type="button"
                    onClick={() => remove(row.key)}
                  >
                    Remove new {healthRecordLabels[kind].toLowerCase()}
                  </button>
                )}
              </fieldset>
            ))}
          <button className="secondary" type="button" onClick={() => add(kind)}>
            <Plus size={16} /> Add {healthRecordLabels[kind].toLowerCase()}
          </button>
        </section>
      ))}
    </>
  );
}
