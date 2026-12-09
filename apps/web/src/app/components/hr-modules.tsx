"use client";

import { useCallback, useEffect, useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4202";

type Row = Record<string, unknown>;
type Section = "Employees" | "Attendance" | "Leave" | "Payroll";

type Props = {
  section: Section;
  token: string;
};

function getRows(value: unknown): Row[] {
  if (Array.isArray(value)) return value as Row[];

  if (value && typeof value === "object") {
    const obj = value as Row;

    for (const key of [
      "data", "items", "results", "records", "employees",
      "requests", "runs", "components", "structures",
      "departments", "teams", "assignments"
    ]) {
      if (Array.isArray(obj[key])) return obj[key] as Row[];
    }

    if (obj.data && typeof obj.data === "object") {
      return getRows(obj.data);
    }
  }

  return [];
}

function getObject(value: unknown): Row {
  if (!value || typeof value !== "object") return {};
  const obj = value as Row;

  if (obj.data && typeof obj.data === "object" && !Array.isArray(obj.data)) {
    return obj.data as Row;
  }

  return obj;
}

function txt(value: unknown): string {
  if (value === null || value === undefined || value === "") return "-";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function label(value: string): string {
  return value
    .replace(/([A-Z])/g, " $1")
    .replace(/_/g, " ")
    .replace(/^./, c => c.toUpperCase());
}

const inputStyle = {
  padding: 11,
  border: "1px solid #d1d5db",
  borderRadius: 7,
  width: "100%",
  minWidth: 0,
};

const formStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit,minmax(190px,1fr))",
  gap: 10,
  margin: "15px 0",
  padding: 15,
  border: "1px solid #e5e7eb",
  borderRadius: 10,
};

function Field({
  name,
  type = "text",
  required = false,
  placeholder,
  defaultValue,
}: {
  name: string;
  type?: string;
  required?: boolean;
  placeholder?: string;
  defaultValue?: string;
}) {
  return (
    <input
      name={name}
      type={type}
      required={required}
      placeholder={placeholder || label(name)}
      defaultValue={defaultValue}
      style={inputStyle}
    />
  );
}

function SelectField({
  name,
  options,
  required = false,
}: {
  name: string;
  options: string[];
  required?: boolean;
}) {
  return (
    <select name={name} required={required} style={inputStyle} defaultValue="">
      <option value="">Select {label(name)}</option>
      {options.map(option => (
        <option key={option} value={option}>{label(option)}</option>
      ))}
    </select>
  );
}

function Table({ rows }: { rows: Row[] }) {
  if (!rows.length) return <p className="muted">No records available.</p>;

  const keys = Array.from(new Set(rows.flatMap(row => Object.keys(row))))
    .filter(key =>
      !/password|secret|token|hash/i.test(key)
    )
    .slice(0, 10);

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
            {keys.map(key => (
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
            <tr key={String(row.id || row.employeeId || index)}>
              {keys.map(key => (
                <td key={key} style={{
                  padding: 10,
                  borderBottom: "1px solid #eee",
                  maxWidth: 260,
                  overflowWrap: "anywhere",
                }}>
                  {txt(row[key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function HrModules({ section, token }: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [extra, setExtra] = useState<Row[]>([]);
  const [departments, setDepartments] = useState<Row[]>([]);
  const [teams, setTeams] = useState<Row[]>([]);
  const [components, setComponents] = useState<Row[]>([]);
  const [structures, setStructures] = useState<Row[]>([]);
  const [employees, setEmployees] = useState<Row[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<Row[]>([]);
  const [balances, setBalances] = useState<Row[]>([]);
  const [configuration, setConfiguration] = useState<Row>({});
  const [selectedRun, setSelectedRun] = useState("");
  const [runRecords, setRunRecords] = useState<Row[]>([]);

  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");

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
      const obj = getObject(result);
      throw new Error(txt(obj.message || obj.error || `Request failed (${response.status})`));
    }

    return result;
  }, [token]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setMessage("");

    try {
      if (section === "Employees") {
        const [employeeResult, departmentResult, teamResult] = await Promise.all([
          request("/employees/"),
          request("/departments").catch(() => null),
          request("/teams").catch(() => null),
        ]);

        setRows(getRows(employeeResult));
        setEmployees(getRows(employeeResult));
        setDepartments(getRows(departmentResult));
        setTeams(getRows(teamResult));
      }

      if (section === "Attendance") {
        const result = await request("/attendance/");
        setRows(getRows(result));
      }

      if (section === "Leave") {
        const [requests, types, balanceResult] = await Promise.all([
          request("/leave/requests"),
          request("/leave/types"),
          request("/leave/balances/me").catch(() => null),
        ]);

        setRows(getRows(requests));
        setLeaveTypes(getRows(types));
        setBalances(getRows(balanceResult));
      }

      if (section === "Payroll") {
        const [runs, config, componentResult, structureResult, assignmentResult] =
          await Promise.all([
            request("/payroll/runs"),
            request("/payroll/configuration"),
            request("/payroll/components"),
            request("/payroll/structures"),
            request("/payroll/assignments"),
          ]);

        setRows(getRows(runs));
        setConfiguration(getObject(config));
        setComponents(getRows(componentResult));
        setStructures(getRows(structureResult));

        setExtra([
          ...getRows(assignmentResult).map(r => ({ _group: "Assignment", ...r })),
        ]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load module data.");
    } finally {
      setLoading(false);
    }
  }, [section, request]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function perform(
    path: string,
    method: string,
    body?: Row,
    success = "Operation completed successfully."
  ) {
    setBusy(true);
    setError("");
    setMessage("");

    try {
      await request(path, method, body);
      setMessage(success);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function submitForm(
    event: React.FormEvent<HTMLFormElement>,
    path: string,
    success: string,
    method = "POST",
    transform?: (data: Row) => Row
  ) {
    event.preventDefault();

    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form).entries()) as Row;

    Object.keys(data).forEach(key => {
      if (data[key] === "") delete data[key];
    });

    await perform(path, method, transform ? transform(data) : data, success);

    if (!error) form.reset();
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

    const formData = new FormData(event.currentTarget);
    const periodStart = String(formData.get("periodStart") ?? "").trim();
    const periodEnd = String(formData.get("periodEnd") ?? "").trim();

    const isValidDate = (value: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const date = new Date(`${value}T00:00:00.000Z`);
      return !Number.isNaN(date.getTime()) &&
        date.toISOString().slice(0, 10) === value;
    };

    if (
      !isValidDate(periodStart) ||
      !isValidDate(periodEnd) ||
      periodEnd < periodStart
    ) {
      setError("Enter a valid payroll period.");
      return;
    }

    await perform("/payroll/runs", "POST", {
      periodStart,
      periodEnd,
      idempotencyKey: `peoplecore-${periodStart}-${periodEnd}-${Date.now()}`,
    }, "Payroll run submitted.");
  }

  async function viewRun(id: string) {
    setSelectedRun(id);
    setRunRecords([]);
    setError("");

    try {
      const result = await request(`/payroll/runs/${encodeURIComponent(id)}/records`);
      setRunRecords(getRows(result));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load payroll records.");
    }
  }

  async function downloadPayslip(recordId: string) {
    setError("");

    try {
      const response = await fetch(
        `${API}/payroll/records/${encodeURIComponent(recordId)}/payslip.pdf`,
        { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
      );

      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(txt(getObject(result).message || "Payslip download failed."));
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `payslip-${recordId}.pdf`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Download failed.");
    }
  }

  const filtered = rows.filter(row =>
    JSON.stringify(row).toLowerCase().includes(search.toLowerCase())
  );

  const buttonStyle = {
    padding: "10px 15px",
    border: "1px solid #d1d5db",
    borderRadius: 7,
    cursor: "pointer",
  };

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
          <p className="muted">Live information from the PeopleCore backend.</p>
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
          padding: 12, margin: "15px 0",
          background: "#fee2e2", color: "#991b1b", borderRadius: 8,
        }}>{error}</div>
      )}

      {message && (
        <div role="status" style={{
          padding: 12, margin: "15px 0",
          background: "#dcfce7", color: "#166534", borderRadius: 8,
        }}>{message}</div>
      )}

      {section === "Employees" && (
        <>
          <h3>Create employee</h3>
          <form
            style={formStyle}
            onSubmit={e => void submitForm(
              e, "/employees/", "Employee created successfully."
            )}
          >
            <Field name="employeeNumber" placeholder="Employee number" required />
            <Field name="firstName" placeholder="First name" required />
            <Field name="lastName" placeholder="Last name" required />
            <Field name="workEmail" type="email" placeholder="Work email" />
            <Field name="personalEmail" type="email" placeholder="Personal email" />
            <Field name="phone" placeholder="Phone" />
            <Field name="dateOfJoining" type="date" required />
            <Field name="dateOfBirth" type="date" />
            <SelectField name="employmentType" required options={[
              "FULL_TIME", "PART_TIME", "CONTRACT", "INTERN", "TEMPORARY"
            ]} />
            <SelectField name="workMode" options={["ONSITE", "REMOTE", "HYBRID"]} />

            <select name="departmentId" style={inputStyle} defaultValue="">
              <option value="">No department</option>
              {departments.map(d => (
                <option key={txt(d.id)} value={txt(d.id)}>{txt(d.name)}</option>
              ))}
            </select>

            <select name="teamId" style={inputStyle} defaultValue="">
              <option value="">No team</option>
              {teams.map(t => (
                <option key={txt(t.id)} value={txt(t.id)}>{txt(t.name)}</option>
              ))}
            </select>

            <button disabled={busy}>Create employee</button>
          </form>

          <h3>Departments and teams</h3>

          <div style={formStyle}>
            <form onSubmit={e => void submitForm(
              e, "/departments", "Department created."
            )} style={{ display: "grid", gap: 9 }}>
              <strong>Create department</strong>
              <Field name="name" placeholder="Department name" required />
              <Field name="code" placeholder="Department code" required />
              <Field name="description" placeholder="Description" />
              <button disabled={busy}>Create department</button>
            </form>

            <form onSubmit={e => void submitForm(
              e, "/teams", "Team created."
            )} style={{ display: "grid", gap: 9 }}>
              <strong>Create team</strong>
              <Field name="name" placeholder="Team name" required />
              <Field name="description" placeholder="Description" />
              <select name="departmentId" style={inputStyle} defaultValue="">
                <option value="">No department</option>
                {departments.map(d => (
                  <option key={txt(d.id)} value={txt(d.id)}>{txt(d.name)}</option>
                ))}
              </select>
              <button disabled={busy}>Create team</button>
            </form>
          </div>

          <h3>Employee directory</h3>
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search employees..."
            style={{ ...inputStyle, margin: "12px 0" }}
          />

          <div style={{ display: "grid", gap: 10 }}>
            {filtered.map((employee, index) => {
              const id = txt(employee.id);
              const terminated =
                txt(employee.employmentStatus).toUpperCase() === "TERMINATED";

              return (
                <div key={id || index} className="data-row" style={{
                  display: "flex", justifyContent: "space-between",
                  alignItems: "center", flexWrap: "wrap", gap: 10,
                }}>
                  <div>
                    <strong>
                      {txt(employee.firstName)} {txt(employee.lastName)}
                    </strong>
                    <div className="muted">
                      {txt(employee.employeeNumber)} · {txt(employee.workEmail)}
                    </div>
                    <div className="muted">
                      {txt(employee.employmentStatus)} · {txt(employee.department)}
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
                    <button
                      style={buttonStyle}
                      disabled={busy}
                      onClick={() => {
                        const firstName = window.prompt(
                          "First name", txt(employee.firstName)
                        );
                        if (firstName === null || !firstName.trim()) return;

                        const lastName = window.prompt(
                          "Last name", txt(employee.lastName)
                        );
                        if (lastName === null || !lastName.trim()) return;

                        void perform(
                          `/employees/${encodeURIComponent(id)}`,
                          "PATCH",
                          { firstName: firstName.trim(), lastName: lastName.trim() },
                          "Employee updated."
                        );
                      }}
                    >Edit name</button>

                    {!terminated && (
                      <button
                        style={buttonStyle}
                        disabled={busy}
                        onClick={() => {
                          if (window.confirm(
                            "Deactivate this employee? Their account and active sessions will also be disabled."
                          )) {
                            void perform(
                              `/employees/${encodeURIComponent(id)}/deactivate`,
                              "PATCH",
                              {},
                              "Employee deactivated."
                            );
                          }
                        }}
                      >Deactivate</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <h3>Department records</h3>
          <Table rows={departments} />
          <h3>Team records</h3>
          <Table rows={teams} />
        </>
      )}

      {section === "Attendance" && (
        <>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", margin: "15px 0" }}>
            {[
              ["/attendance/clock-in", "Clock In", "Clock-in recorded."],
              ["/attendance/clock-out", "Clock Out", "Clock-out recorded."],
              ["/attendance/breaks/start", "Start Break", "Break started."],
              ["/attendance/breaks/end", "End Break", "Break ended."],
            ].map(([path, title, success]) => (
              <button
                key={path}
                style={buttonStyle}
                disabled={busy}
                onClick={() => void perform(path, "POST", {}, success)}
              >{title}</button>
            ))}
          </div>
        </>
      )}

      {section === "Leave" && (
        <>
          <h3>Apply for leave</h3>
          <form onSubmit={applyLeave} style={formStyle}>
            <select
              value={leaveTypeId}
              onChange={e => setLeaveTypeId(e.target.value)}
              required
              style={inputStyle}
            >
              <option value="">Select leave type</option>
              {leaveTypes.map((item, index) => (
                <option
                  key={txt(item.id || index)}
                  value={txt(item.id || item.leaveTypeId)}
                >{txt(item.name || item.code)}</option>
              ))}
            </select>

            <Field name="startDate" type="date" required />
            <Field name="endDate" type="date" required />

            <input
              value={reason}
              onChange={e => setReason(e.target.value)}
              placeholder="Reason (minimum 5 characters)"
              minLength={5}
              maxLength={1000}
              required
              style={inputStyle}
            />

            <button disabled={busy || !leaveTypes.length}>Apply for leave</button>
          </form>

          <h3>My leave balances</h3>
          <Table rows={balances} />

          <h3>Leave request decisions</h3>
          {rows.map((row, index) => {
            const id = txt(row.id || row.requestId);
            const status = txt(row.status).toUpperCase();

            if (!id || status !== "PENDING") return null;

            return (
              <div key={id || index} className="data-row" style={{
                display: "flex", justifyContent: "space-between",
                alignItems: "center", flexWrap: "wrap", gap: 8,
              }}>
                <span>{txt(row.employeeName || row.employeeId)} · {id}</span>
                <span style={{ display: "flex", gap: 8 }}>
                  <button
                    disabled={busy}
                    onClick={() => void perform(
                      `/leave/requests/${encodeURIComponent(id)}/approve`,
                      "PATCH", {}, "Leave request approved."
                    )}
                  >Approve</button>

                  <button
                    disabled={busy}
                    onClick={() => {
                      const rejectionReason = window.prompt("Rejection reason (minimum 5 characters):");
                      if (rejectionReason && rejectionReason.trim().length >= 5) {
                        void perform(
                          `/leave/requests/${encodeURIComponent(id)}/reject`,
                          "PATCH",
                          { reason: rejectionReason.trim() },
                          "Leave request rejected."
                        );
                      }
                    }}
                  >Reject</button>
                </span>
              </div>
            );
          })}
        </>
      )}

      {section === "Payroll" && (
        <>
          <h3>Payroll configuration</h3>

          <form
            style={formStyle}
            onSubmit={e => void submitForm(
              e,
              "/payroll/configuration",
              "Payroll configuration updated.",
              "PUT",
              data => ({
                ...data,
                payDay: data.payDay ? Number(data.payDay) : undefined,
                financialYearStartMonth: data.financialYearStartMonth
                  ? Number(data.financialYearStartMonth) : undefined,
                providentFundEnabled: data.providentFundEnabled === "true",
                professionalTaxEnabled: data.professionalTaxEnabled === "true",
                taxDeductionEnabled: data.taxDeductionEnabled === "true",
                providentFundRate: data.providentFundRate
                  ? Number(data.providentFundRate) : null,
                employerProvidentFundRate: data.employerProvidentFundRate
                  ? Number(data.employerProvidentFundRate) : null,
              })
            )}
          >
            <Field name="currency" placeholder="Currency e.g. INR" defaultValue={txt(configuration.currency) === "-" ? "INR" : txt(configuration.currency)} />

            <SelectField name="payFrequency" options={[
              "WEEKLY", "BIWEEKLY", "SEMIMONTHLY", "MONTHLY"
            ]} />

            <Field name="payDay" type="number" placeholder="Pay day (1-31)" defaultValue={txt(configuration.payDay) === "-" ? "" : txt(configuration.payDay)} />
            <Field name="financialYearStartMonth" type="number" placeholder="Financial year start month" defaultValue={txt(configuration.financialYearStartMonth) === "-" ? "4" : txt(configuration.financialYearStartMonth)} />
            <Field name="providentFundRate" type="number" placeholder="Employee PF rate %" />
            <Field name="employerProvidentFundRate" type="number" placeholder="Employer PF rate %" />

            <SelectField name="providentFundEnabled" options={["true", "false"]} />
            <SelectField name="professionalTaxEnabled" options={["true", "false"]} />
            <SelectField name="taxDeductionEnabled" options={["true", "false"]} />

            <button disabled={busy}>Save configuration</button>
          </form>

          <h3>Create salary component</h3>

          <form
            style={formStyle}
            onSubmit={e => void submitForm(
              e,
              "/payroll/components",
              "Salary component created.",
              "POST",
              data => ({
                ...data,
                isTaxable: data.isTaxable === "true",
                isStatutory: data.isStatutory === "true",
                percentageBase: data.calculationType === "PERCENTAGE"
                  ? data.percentageBase : null,
              })
            )}
          >
            <Field name="name" placeholder="Component name" required />
            <Field name="code" placeholder="Unique code" required />
            <Field name="description" placeholder="Description" />

            <SelectField name="category" required options={["EARNING", "DEDUCTION"]} />
            <SelectField name="calculationType" required options={["FIXED", "PERCENTAGE"]} />
            <SelectField name="percentageBase" options={["BASIC", "GROSS"]} />
            <SelectField name="isTaxable" options={["true", "false"]} />
            <SelectField name="isStatutory" options={["true", "false"]} />

            <button disabled={busy}>Create component</button>
          </form>

          <h3>Create salary structure</h3>
          <p className="muted">
            Enter component allocations as JSON. Use component IDs from the component table below.
            Example: {'[{"componentId":"UUID","fixedAmount":30000}]'}
          </p>

          <form
            style={formStyle}
            onSubmit={e => void submitForm(
              e,
              "/payroll/structures",
              "Salary structure created.",
              "POST",
              data => ({
                name: data.name,
                code: data.code,
                description: data.description || null,
                currency: data.currency || "INR",
                version: Number(data.version || 1),
                components: JSON.parse(String(data.components || "[]")) as unknown,
              }) as Row
            )}
          >
            <Field name="name" placeholder="Structure name" required />
            <Field name="code" placeholder="Structure code" required />
            <Field name="version" type="number" placeholder="Version" defaultValue="1" />
            <Field name="currency" placeholder="Currency" defaultValue="INR" />

            <textarea
              name="components"
              placeholder='[{"componentId":"UUID","fixedAmount":30000}]'
              style={{ ...inputStyle, minHeight: 85, gridColumn: "1 / -1" }}
            />

            <button disabled={busy}>Create salary structure</button>
          </form>

          <h3>Assign salary structure to employee</h3>

          <form
            style={formStyle}
            onSubmit={e => void submitForm(
              e,
              "/payroll/assignments",
              "Salary assignment created.",
              "POST",
              data => ({
                ...data,
                effectiveTo: data.effectiveTo || null,
              })
            )}
          >
            <select name="employeeId" required style={inputStyle} defaultValue="">
              <option value="">Select employee</option>
              {employees.map(employee => (
                <option key={txt(employee.id)} value={txt(employee.id)}>
                  {txt(employee.employeeNumber)} - {txt(employee.firstName)} {txt(employee.lastName)}
                </option>
              ))}
            </select>

            <select name="salaryStructureId" required style={inputStyle} defaultValue="">
              <option value="">Select salary structure</option>
              {structures.map(structure => (
                <option key={txt(structure.id)} value={txt(structure.id)}>
                  {txt(structure.name)} ({txt(structure.code)})
                </option>
              ))}
            </select>

            <Field name="effectiveFrom" type="date" required />
            <Field name="effectiveTo" type="date" />
            <Field name="notes" placeholder="Notes" />

            <button disabled={busy}>Assign salary structure</button>
          </form>

          <h3>Create payroll run</h3>

          <form onSubmit={createPayrollRun} style={formStyle}>
            <Field name="periodStart" type="date" required />
            <Field name="periodEnd" type="date" required />
            <button disabled={busy}>Process payroll</button>
          </form>

          <h3>Payroll configuration</h3>
          <Table rows={[configuration]} />

          <h3>Salary components</h3>
          <Table rows={components} />

          <h3>Salary structures</h3>
          <Table rows={structures} />

          <h3>Salary assignments</h3>
          <Table rows={extra} />

          <h3>Payroll runs</h3>
          <Table rows={rows} />

          <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
            {rows.map((run, index) => {
              const id = txt(run.id);

              return (
                <div key={id || index} className="data-row" style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 10,
                }}>
                  <span>
                    {txt(run.periodStart)} to {txt(run.periodEnd)}
                    {" · "}{txt(run.status)}
                    {" · "}{txt(run.employeeCount)} employees
                  </span>

                  <button
                    style={buttonStyle}
                    disabled={busy}
                    onClick={() => void viewRun(id)}
                  >View records</button>
                </div>
              );
            })}
          </div>

          {selectedRun && (
            <>
              <h3>Payroll records for run {selectedRun}</h3>
              <Table rows={runRecords} />

              {runRecords.map((record, index) => (
                <div key={txt(record.id) || index} className="data-row" style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 10,
                }}>
                  <span>
                    {txt(record.employeeNumber)} · {txt(record.employee)}
                    {" · Net: "}{txt(record.totalNet || record.netSalary || record.netPay)}
                  </span>

                  <button
                    style={buttonStyle}
                    onClick={() => void downloadPayslip(txt(record.id))}
                  >Download payslip</button>
                </div>
              ))}
            </>
          )}
        </>
      )}

      <h3 style={{ marginTop: 25 }}>
        {section} records
      </h3>

      {loading ? (
        <p className="muted">Loading live records...</p>
      ) : section !== "Employees" && section !== "Payroll" && section !== "Leave" ? (
        <Table rows={filtered} />
      ) : null}
    </section>
  );
}