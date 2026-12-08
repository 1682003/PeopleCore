"use client";

import { useCallback, useEffect, useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4202";

type Row = Record<string, unknown>;

type Props = {
  section: "Employees" | "Attendance" | "Leave" | "Payroll";
  token: string;
};

function getRows(value: unknown): Row[] {
  if (Array.isArray(value)) return value as Row[];

  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;

    for (const key of ["data", "items", "results", "records", "employees", "requests", "runs", "components", "structures"]) {
      const found = obj[key];
      if (Array.isArray(found)) return found as Row[];
    }

    if (obj.data && typeof obj.data === "object") {
      return getRows(obj.data);
    }
  }

  return [];
}

function getText(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function label(value: string): string {
  return value
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .replace(/^./, (c) => c.toUpperCase());
}

export default function HrModules({ section, token }: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [extra, setExtra] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");

  const [leaveTypes, setLeaveTypes] = useState<Row[]>([]);
  const [leaveTypeId, setLeaveTypeId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [reason, setReason] = useState("");

  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");

  const request = useCallback(async (
    path: string,
    method = "GET",
    body?: Row
  ): Promise<unknown> => {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
    });

    const result: unknown = await response.json().catch(() => ({}));

    if (!response.ok) {
      const obj = result && typeof result === "object"
        ? result as Record<string, unknown>
        : {};
      throw new Error(getText(obj.message || obj.error || `Request failed (${response.status})`));
    }

    return result;
  }, [token]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setMessage("");

    try {
      if (section === "Employees") {
        const result = await request("/employees/");
        setRows(getRows(result));
        setExtra([]);
      }

      if (section === "Attendance") {
        const result = await request("/attendance/");
        setRows(getRows(result));
        setExtra([]);
      }

      if (section === "Leave") {
        const [requests, types, balances] = await Promise.all([
          request("/leave/requests"),
          request("/leave/types"),
          request("/leave/balances/me").catch(() => null),
        ]);

        setRows(getRows(requests));
        setLeaveTypes(getRows(types));
        setExtra(getRows(balances));
      }

      if (section === "Payroll") {
        const [runs, configuration, components, structures, assignments] =
          await Promise.all([
            request("/payroll/runs"),
            request("/payroll/configuration"),
            request("/payroll/components"),
            request("/payroll/structures"),
            request("/payroll/assignments"),
          ]);

        setRows(getRows(runs));

        const configObject = configuration && typeof configuration === "object"
          ? configuration as Record<string, unknown>
          : {};

        setExtra([
          { _group: "Configuration", ...configObject },
          ...getRows(components).map((r) => ({ _group: "Salary component", ...r })),
          ...getRows(structures).map((r) => ({ _group: "Salary structure", ...r })),
          ...getRows(assignments).map((r) => ({ _group: "Salary assignment", ...r })),
        ]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load module data.");
    } finally {
      setLoading(false);
    }
  }, [section, request]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
    }, 0);

    return () => window.clearTimeout(timer);
  }, [load]);

  async function perform(
    path: string,
    method: string,
    body?: Row,
    successMessage = "Operation completed successfully."
  ) {
    setBusy(true);
    setError("");
    setMessage("");

    try {
      await request(path, method, body);
      setMessage(successMessage);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function applyLeave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!leaveTypeId || !startDate || !endDate || reason.trim().length < 5) {
      setError("Complete all leave fields. Reason must contain at least 5 characters.");
      return;
    }

    await perform("/leave/requests", "POST", {
      leaveTypeId,
      startDate,
      endDate,
      reason,
    }, "Leave request submitted.");

    setReason("");
  }

  async function createPayrollRun(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!periodStart || !periodEnd || periodEnd < periodStart) {
      setError("Enter a valid payroll period.");
      return;
    }

    const idempotencyKey =
      `peoplecore-${periodStart}-${periodEnd}-${Date.now()}`;

    await perform("/payroll/runs", "POST", {
      periodStart,
      periodEnd,
      idempotencyKey,
    }, "Payroll run request submitted.");
  }

  const filtered = rows.filter((row) =>
    JSON.stringify(row).toLowerCase().includes(search.toLowerCase())
  );


  return (
    <section className="panel" style={{ marginTop: 25 }}>
      <div style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 12,
      }}>
        <div>
          <h2 style={{ margin: 0 }}>{section} Management</h2>
          <p className="muted">
            Live information from the PeopleCore backend.
          </p>
        </div>

        <button
          type="button"
          disabled={loading || busy}
          onClick={() => void load()}
          className="button"
        >
          Refresh data
        </button>
      </div>

      {error && (
        <div role="alert" style={{
          padding: 12,
          margin: "15px 0",
          background: "#fee2e2",
          color: "#991b1b",
          borderRadius: 8,
        }}>
          {error}
        </div>
      )}

      {message && (
        <div role="status" style={{
          padding: 12,
          margin: "15px 0",
          background: "#dcfce7",
          color: "#166534",
          borderRadius: 8,
        }}>
          {message}
        </div>
      )}

      {section === "Employees" && (
        <>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search employees..."
            style={{ width: "100%", padding: 12, margin: "12px 0" }}
          />
          <p className="muted">
            {filtered.length} employee records displayed.
          </p>
        </>
      )}

      {section === "Attendance" && (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: "15px 0" }}>
          <button
            disabled={busy}
            onClick={() => void perform(
              "/attendance/clock-in",
              "POST",
              {},
              "Clock-in recorded."
            )}
          >
            Clock In
          </button>

          <button
            disabled={busy}
            onClick={() => void perform(
              "/attendance/clock-out",
              "POST",
              {},
              "Clock-out recorded."
            )}
          >
            Clock Out
          </button>

          <button
            disabled={busy}
            onClick={() => void perform(
              "/attendance/breaks/start",
              "POST",
              {},
              "Break started."
            )}
          >
            Start Break
          </button>

          <button
            disabled={busy}
            onClick={() => void perform(
              "/attendance/breaks/end",
              "POST",
              {},
              "Break ended."
            )}
          >
            End Break
          </button>
        </div>
      )}

      {section === "Leave" && (
        <>
          <form onSubmit={applyLeave} style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))",
            gap: 10,
            margin: "18px 0",
          }}>
            <select
              value={leaveTypeId}
              onChange={(e) => setLeaveTypeId(e.target.value)}
              required
            >
              <option value="">Select leave type</option>
              {leaveTypes.map((item, index) => (
                <option
                  key={getText(item.id || item.leaveTypeId || index)}
                  value={getText(item.id || item.leaveTypeId)}
                >
                  {getText(item.name || item.code || item.id)}
                </option>
              ))}
            </select>

            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
            />

            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              required
            />

            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason (minimum 5 characters)"
              minLength={5}
              maxLength={1000}
              required
            />

            <button disabled={busy || leaveTypes.length === 0}>
              Apply for Leave
            </button>
          </form>

          <h3>My leave balances</h3>
          {extra.length > 0 ? (
            <DataTable rows={extra} />
          ) : (
            <p className="muted">No leave balance records returned.</p>
          )}
        </>
      )}

      {section === "Payroll" && (
        <>
          <h3>Create payroll run</h3>
          <form onSubmit={createPayrollRun} style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 10,
            margin: "15px 0 25px",
          }}>
            <input
              aria-label="Payroll period start"
              type="date"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              required
            />

            <input
              aria-label="Payroll period end"
              type="date"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              required
            />

            <button disabled={busy}>Create payroll run</button>
          </form>

          <h3>Payroll configuration and related records</h3>
          {extra.length > 0 ? (
            <DataTable rows={extra} />
          ) : (
            <p className="muted">No payroll configuration records returned.</p>
          )}
        </>
      )}

      <h3 style={{ marginTop: 25 }}>
        {section === "Payroll" ? "Payroll runs" : `${section} records`}
      </h3>

      {loading ? (
        <p className="muted">Loading live records...</p>
      ) : filtered.length === 0 ? (
        <p className="muted">No records returned by the API.</p>
      ) : (
        <DataTable rows={filtered} />
      )}

      {section === "Leave" && rows.length > 0 && (
        <>
          <h3>Leave request decisions</h3>
          <div style={{ display: "grid", gap: 10 }}>
            {rows.map((row, index) => {
              const id = getText(row.id || row.requestId);
              const status = getText(row.status).toUpperCase();

              if (!id || id === "—" || status !== "PENDING") return null;

              return (
                <div key={id || index} className="data-row">
                  <span>
                    {getText(row.employeeName || row.employeeId)} — {id}
                  </span>
                  <span style={{ display: "flex", gap: 8 }}>
                    <button
                      disabled={busy}
                      onClick={() => void perform(
                        `/leave/requests/${encodeURIComponent(id)}/approve`,
                        "PATCH",
                        {},
                        "Leave request approved."
                      )}
                    >
                      Approve
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => {
                        const rejectionReason = window.prompt(
                          "Enter rejection reason (minimum 5 characters):"
                        );
                        if (rejectionReason && rejectionReason.trim().length >= 5) {
                          void perform(
                            `/leave/requests/${encodeURIComponent(id)}/reject`,
                            "PATCH",
                            { reason: rejectionReason.trim() },
                            "Leave request rejected."
                          );
                        }
                      }}
                    >
                      Reject
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

function DataTable({ rows }: { rows: Row[] }) {
  if (rows.length === 0) return null;

  const keys = Array.from(
    new Set(rows.flatMap((row) => Object.keys(row)))
  ).filter((key) =>
    !key.toLowerCase().includes("password") &&
    !key.toLowerCase().includes("secret") &&
    !key.toLowerCase().includes("token")
  ).slice(0, 8);

  return (
    <div style={{ overflowX: "auto", marginTop: 12 }}>
      <table style={{
        width: "100%",
        borderCollapse: "collapse",
        textAlign: "left",
        fontSize: 13,
      }}>
        <thead>
          <tr>
            {keys.map((key) => (
              <th key={key} style={{
                padding: 10,
                borderBottom: "1px solid #ddd",
                whiteSpace: "nowrap",
              }}>
                {label(key)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={String(row.id || row.employeeId || row.requestId || index)}>
              {keys.map((key) => (
                <td key={key} style={{
                  padding: 10,
                  borderBottom: "1px solid #eee",
                  maxWidth: 260,
                  overflowWrap: "anywhere",
                }}>
                  {displayCell(row[key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function displayCell(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
