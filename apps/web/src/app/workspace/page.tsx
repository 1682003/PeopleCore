"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

type Endpoint = {
  group: string;
  label: string;
  method: Method;
  path: string;
  body?: string;
  upload?: boolean;
  download?: boolean;
};

type ApiResult = {
  success?: boolean;
  message?: string;
  data?: unknown;
  pagination?: unknown;
  [key: string]: unknown;
};

const API = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:4202"
).replace(/\/$/, "");

const ENDPOINTS: Endpoint[] = [
  // EMPLOYEES
  { group: "Employees", label: "List employees", method: "GET", path: "/employees" },
  { group: "Employees", label: "Get employee", method: "GET", path: "/employees/EMPLOYEE_ID" },
  {
    group: "Employees",
    label: "Create employee",
    method: "POST",
    path: "/employees",
    body: JSON.stringify({
      employeeNumber: "EMP-002",
      firstName: "Rahul",
      lastName: "Sharma",
      workEmail: "rahul@example.com",
      dateOfJoining: "2026-12-01",
      employmentType: "FULL_TIME",
      employmentStatus: "ACTIVE",
      workMode: "ONSITE"
    }, null, 2)
  },
  {
    group: "Employees",
    label: "Update employee",
    method: "PATCH",
    path: "/employees/EMPLOYEE_ID",
    body: JSON.stringify({
      phone: "9876543210",
      workMode: "HYBRID"
    }, null, 2)
  },
  { group: "Employees", label: "Deactivate employee", method: "PATCH", path: "/employees/EMPLOYEE_ID/deactivate", body: "{}" },

  // ATTENDANCE
  { group: "Attendance", label: "My attendance", method: "GET", path: "/attendance/me" },
  { group: "Attendance", label: "Organization attendance", method: "GET", path: "/attendance" },
  { group: "Attendance", label: "Attendance events", method: "GET", path: "/attendance/ATTENDANCE_ID/events" },
  { group: "Attendance", label: "Clock in", method: "POST", path: "/attendance/clock-in", body: "{}" },
  { group: "Attendance", label: "Clock out", method: "POST", path: "/attendance/clock-out", body: "{}" },
  { group: "Attendance", label: "Start break", method: "POST", path: "/attendance/breaks/start", body: "{}" },
  { group: "Attendance", label: "End break", method: "POST", path: "/attendance/breaks/end", body: "{}" },
  { group: "Attendance", label: "Correct attendance status", method: "PATCH", path: "/attendance/ATTENDANCE_ID/status", body: JSON.stringify({ status: "PRESENT", notes: "Correction" }, null, 2) },

  // LEAVE
  { group: "Leave", label: "Leave types", method: "GET", path: "/leave/types" },
  { group: "Leave", label: "Create leave type", method: "POST", path: "/leave/types", body: JSON.stringify({ name: "Casual Leave", code: "CL" }, null, 2) },
  { group: "Leave", label: "My leave balance", method: "GET", path: "/leave/balances/me" },
  { group: "Leave", label: "Employee leave balance", method: "GET", path: "/leave/balances/EMPLOYEE_ID" },
  { group: "Leave", label: "My leave ledger", method: "GET", path: "/leave/ledger/me" },
  { group: "Leave", label: "Employee leave ledger", method: "GET", path: "/leave/ledger/EMPLOYEE_ID" },
  { group: "Leave", label: "List holidays", method: "GET", path: "/leave/holidays" },
  { group: "Leave", label: "Create holiday", method: "POST", path: "/leave/holidays", body: JSON.stringify({ name: "Public Holiday", date: "2026-12-25" }, null, 2) },
  { group: "Leave", label: "Update holiday", method: "PATCH", path: "/leave/holidays/HOLIDAY_ID", body: JSON.stringify({ name: "Updated Holiday" }, null, 2) },
  { group: "Leave", label: "Deactivate holiday", method: "PATCH", path: "/leave/holidays/HOLIDAY_ID/deactivate", body: "{}" },
  {
    group: "Leave",
    label: "Create leave request",
    method: "POST",
    path: "/leave/requests",
    body: JSON.stringify({
      leaveTypeId: "LEAVE_TYPE_UUID",
      startDate: "2026-12-20",
      endDate: "2026-12-21",
      reason: "Personal work"
    }, null, 2)
  },
  { group: "Leave", label: "My leave requests", method: "GET", path: "/leave/requests/me" },
  { group: "Leave", label: "Organization leave requests", method: "GET", path: "/leave/requests" },
  { group: "Leave", label: "Approve leave", method: "PATCH", path: "/leave/requests/REQUEST_ID/approve", body: JSON.stringify({ reason: "Approved" }, null, 2) },
  { group: "Leave", label: "Reject leave", method: "PATCH", path: "/leave/requests/REQUEST_ID/reject", body: JSON.stringify({ reason: "Insufficient balance" }, null, 2) },
  { group: "Leave", label: "Cancel leave", method: "PATCH", path: "/leave/requests/REQUEST_ID/cancel", body: "{}" },

  // PAYROLL
  { group: "Payroll", label: "Payroll configuration", method: "GET", path: "/payroll/configuration" },
  {
    group: "Payroll",
    label: "Update configuration",
    method: "PUT",
    path: "/payroll/configuration",
    body: JSON.stringify({
      currency: "INR",
      payFrequency: "MONTHLY",
      payDay: 1,
      financialYearStartMonth: 4,
      providentFundEnabled: false,
      professionalTaxEnabled: false,
      taxDeductionEnabled: false
    }, null, 2)
  },
  { group: "Payroll", label: "Salary components", method: "GET", path: "/payroll/components" },
  {
    group: "Payroll",
    label: "Create salary component",
    method: "POST",
    path: "/payroll/components",
    body: JSON.stringify({
      name: "Basic Salary",
      code: "BASIC",
      category: "EARNING",
      calculationType: "FIXED",
      isTaxable: true,
      isStatutory: false
    }, null, 2)
  },
  { group: "Payroll", label: "Update component", method: "PATCH", path: "/payroll/components/COMPONENT_ID", body: JSON.stringify({ name: "Updated Component" }, null, 2) },
  { group: "Payroll", label: "Salary structures", method: "GET", path: "/payroll/structures" },
  {
    group: "Payroll",
    label: "Create salary structure",
    method: "POST",
    path: "/payroll/structures",
    body: JSON.stringify({
      name: "Standard Monthly",
      code: "STD-MONTHLY",
      version: 1,
      currency: "INR",
      components: []
    }, null, 2)
  },
  {
    group: "Payroll",
    label: "Add structure component",
    method: "POST",
    path: "/payroll/structures/STRUCTURE_ID/components",
    body: JSON.stringify({
      componentId: "COMPONENT_UUID",
      fixedAmount: 25000
    }, null, 2)
  },
  { group: "Payroll", label: "Remove structure component", method: "DELETE", path: "/payroll/structures/STRUCTURE_ID/components/COMPONENT_ID" },
  { group: "Payroll", label: "My salary assignments", method: "GET", path: "/payroll/assignments/me" },
  { group: "Payroll", label: "Organization assignments", method: "GET", path: "/payroll/assignments" },
  {
    group: "Payroll",
    label: "Create salary assignment",
    method: "POST",
    path: "/payroll/assignments",
    body: JSON.stringify({
      employeeId: "EMPLOYEE_UUID",
      salaryStructureId: "STRUCTURE_UUID",
      effectiveFrom: "2026-12-01"
    }, null, 2)
  },
  { group: "Payroll", label: "End assignment", method: "PATCH", path: "/payroll/assignments/ASSIGNMENT_ID/end", body: JSON.stringify({ effectiveTo: "2026-12-31" }, null, 2) },
  { group: "Payroll", label: "Calculate my payroll", method: "POST", path: "/payroll/calculate/me", body: JSON.stringify({ calculationDate: "2026-12-31" }, null, 2) },
  { group: "Payroll", label: "Calculate employee payroll", method: "POST", path: "/payroll/calculate/EMPLOYEE_ID", body: JSON.stringify({ calculationDate: "2026-12-31" }, null, 2) },
  {
    group: "Payroll",
    label: "Process payroll run",
    method: "POST",
    path: "/payroll/runs",
    body: JSON.stringify({
      periodStart: "2026-12-01",
      periodEnd: "2026-12-31",
      idempotencyKey: "payroll-dec-2026-unique-001"
    }, null, 2)
  },
  { group: "Payroll", label: "Payroll runs", method: "GET", path: "/payroll/runs" },
  { group: "Payroll", label: "Payroll run details", method: "GET", path: "/payroll/runs/RUN_ID" },
  { group: "Payroll", label: "Payroll run records", method: "GET", path: "/payroll/runs/RUN_ID/records" },
  { group: "Payroll", label: "My payroll records", method: "GET", path: "/payroll/records/me" },
  { group: "Payroll", label: "Download my payslip", method: "GET", path: "/payroll/records/me/RECORD_ID/payslip.pdf", download: true },
  { group: "Payroll", label: "Download organization payslip", method: "GET", path: "/payroll/records/RECORD_ID/payslip.pdf", download: true },

  // DOCUMENTS
  { group: "Documents", label: "List documents", method: "GET", path: "/documents" },
  {
    group: "Documents",
    label: "Upload employee document",
    method: "POST",
    path: "/documents/EMPLOYEE_ID/upload",
    upload: true,
    body: JSON.stringify({ category: "IDENTITY", name: "Identity document" }, null, 2)
  },
  {
    group: "Documents",
    label: "Verify document",
    method: "PATCH",
    path: "/documents/DOCUMENT_ID/verify",
    body: JSON.stringify({ status: "VERIFIED" }, null, 2)
  },
  { group: "Documents", label: "Download document", method: "GET", path: "/documents/DOCUMENT_ID/download", download: true },

  // ONBOARDING
  {
    group: "Onboarding",
    label: "Create onboarding record",
    method: "POST",
    path: "/onboarding/EMPLOYEE_ID",
    body: JSON.stringify({
      startDate: "2026-12-10",
      targetDate: "2026-12-31",
      notes: "New employee onboarding"
    }, null, 2)
  },
  { group: "Onboarding", label: "List onboarding records", method: "GET", path: "/onboarding" },
  { group: "Onboarding", label: "Get onboarding record", method: "GET", path: "/onboarding/RECORD_ID" },
  {
    group: "Onboarding",
    label: "Update onboarding record",
    method: "PATCH",
    path: "/onboarding/RECORD_ID",
    body: JSON.stringify({ status: "IN_PROGRESS" }, null, 2)
  },
  {
    group: "Onboarding",
    label: "Create onboarding task",
    method: "POST",
    path: "/onboarding/RECORD_ID/tasks",
    body: JSON.stringify({
      title: "Complete documentation",
      description: "Submit required documents",
      dueDate: "2026-12-20"
    }, null, 2)
  },
  {
    group: "Onboarding",
    label: "Update onboarding task",
    method: "PATCH",
    path: "/onboarding/RECORD_ID/tasks/TASK_ID",
    body: JSON.stringify({ status: "COMPLETED" }, null, 2)
  },

  // SHIFTS
  {
    group: "Shifts",
    label: "Create shift template",
    method: "POST",
    path: "/shifts/templates",
    body: JSON.stringify({
      name: "General Shift",
      startTime: "09:00",
      endTime: "18:00",
      timeZone: "Asia/Kolkata"
    }, null, 2)
  },
  { group: "Shifts", label: "List shift templates", method: "GET", path: "/shifts/templates" },
  { group: "Shifts", label: "Get shift template", method: "GET", path: "/shifts/templates/TEMPLATE_ID" },
  { group: "Shifts", label: "Update shift template", method: "PATCH", path: "/shifts/templates/TEMPLATE_ID", body: JSON.stringify({ name: "Updated Shift" }, null, 2) },
  {
    group: "Shifts",
    label: "Create shift assignment",
    method: "POST",
    path: "/shifts/assignments",
    body: JSON.stringify({
      employeeId: "EMPLOYEE_UUID",
      shiftTemplateId: "TEMPLATE_UUID",
      startDate: "2026-12-10",
      endDate: "2026-12-31"
    }, null, 2)
  },
  { group: "Shifts", label: "My shifts", method: "GET", path: "/shifts/my" },
  { group: "Shifts", label: "Organization assignments", method: "GET", path: "/shifts/assignments" },
  { group: "Shifts", label: "End shift assignment", method: "PATCH", path: "/shifts/assignments/ASSIGNMENT_ID/end", body: JSON.stringify({ effectiveTo: "2026-12-31" }, null, 2) },
  { group: "Shifts", label: "Preview shift", method: "GET", path: "/shifts/preview/EMPLOYEE_ID" },

  // ORGANIZATION
  { group: "Organization", label: "Departments", method: "GET", path: "/organization/departments" },
  { group: "Organization", label: "Create department", method: "POST", path: "/organization/departments", body: JSON.stringify({ name: "Engineering", code: "ENG" }, null, 2) },
  { group: "Organization", label: "Get department", method: "GET", path: "/organization/departments/DEPARTMENT_ID" },
  { group: "Organization", label: "Update department", method: "PATCH", path: "/organization/departments/DEPARTMENT_ID", body: JSON.stringify({ name: "Engineering Updated" }, null, 2) },
  { group: "Organization", label: "Deactivate department", method: "PATCH", path: "/organization/departments/DEPARTMENT_ID/deactivate", body: "{}" },
  { group: "Organization", label: "Teams", method: "GET", path: "/organization/teams" },
  { group: "Organization", label: "Create team", method: "POST", path: "/organization/teams", body: JSON.stringify({ name: "Platform Team", code: "PLATFORM" }, null, 2) },
  { group: "Organization", label: "Get team", method: "GET", path: "/organization/teams/TEAM_ID" },
  { group: "Organization", label: "Update team", method: "PATCH", path: "/organization/teams/TEAM_ID", body: JSON.stringify({ name: "Updated Team" }, null, 2) },
  { group: "Organization", label: "Deactivate team", method: "PATCH", path: "/organization/teams/TEAM_ID/deactivate", body: "{}" },

  // AUDIT
  { group: "Audit", label: "Audit logs", method: "GET", path: "/audit" },
  { group: "Audit", label: "Audit log details", method: "GET", path: "/audit/AUDIT_LOG_ID" },

  // ANALYTICS
  {
    group: "Analytics",
    label: "Workforce analytics",
    method: "GET",
    path: "/analytics/workforce?periodStart=2026-12-01&periodEnd=2026-12-31"
  }
];

const GROUPS = [
  "Overview",
  "Employees",
  "Attendance",
  "Leave",
  "Payroll",
  "Documents",
  "Onboarding",
  "Shifts",
  "Organization",
  "Audit",
  "Analytics"
];

const styles: Record<string, React.CSSProperties> = {
  app: { minHeight: "100vh", background: "#f3f5f9", color: "#172033", fontFamily: "Arial, sans-serif" },
  shell: { display: "grid", gridTemplateColumns: "245px minmax(0,1fr)", minHeight: "100vh" },
  sidebar: { background: "#111c32", color: "#e8edf8", padding: 20 },
  logo: { fontSize: 23, fontWeight: 800, letterSpacing: "-1px", marginBottom: 8 },
  muted: { color: "#8b98ad", fontSize: 12 },
  nav: { display: "grid", gap: 5, marginTop: 30 },
  main: { minWidth: 0, padding: "28px clamp(14px,3vw,38px)" },
  card: { background: "#fff", border: "1px solid #e4e8ef", borderRadius: 13, padding: 20, boxShadow: "0 3px 12px rgba(20,35,60,.035)" },
  button: { border: 0, borderRadius: 8, padding: "10px 14px", cursor: "pointer", fontWeight: 700 },
  input: { width: "100%", border: "1px solid #d7deea", borderRadius: 8, padding: "11px 12px", background: "#fff", color: "#172033", outlineColor: "#4568d8" },
  label: { display: "block", fontSize: 12, fontWeight: 700, color: "#566176", marginBottom: 7 },
  heading: { fontSize: 26, fontWeight: 800, letterSpacing: "-.7px", margin: 0 },
  small: { fontSize: 12, color: "#6d7789" },
  primary: { background: "#3459d5", color: "#fff" },
  secondary: { background: "#edf1fa", color: "#34415b" }
};

function getErrorMessage(value: unknown): string {
  if (value instanceof Error) return value.message;
  return "An unexpected error occurred.";
}

export default function WorkspacePage() {
  const [token, setToken] = useState("");
  const [refreshToken, setRefreshToken] = useState("");
  const [user, setUser] = useState<Record<string, unknown> | null>(null);

  const [organizationSlug, setOrganizationSlug] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [group, setGroup] = useState("Overview");
  const [selected, setSelected] = useState<Endpoint | null>(null);
  const [method, setMethod] = useState<Method>("GET");
  const [path, setPath] = useState("");
  const [body, setBody] = useState("{}");
  const [file, setFile] = useState<File | null>(null);

  const [loading, setLoading] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [response, setResponse] = useState<unknown>(null);
  const [statusCode, setStatusCode] = useState<number | null>(null);
  const [history, setHistory] = useState<string[]>([]);

  const loggedIn = Boolean(token);

  useEffect(() => {
    const savedToken = sessionStorage.getItem("peoplecore_workspace_access") || "";
    const savedRefresh = sessionStorage.getItem("peoplecore_workspace_refresh") || "";
    const savedUser = sessionStorage.getItem("peoplecore_workspace_user");

    if (savedToken) {
      // Restore the existing browser session on initial mount.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setToken(savedToken);
    }
    if (savedRefresh) setRefreshToken(savedRefresh);

    if (savedUser) {
      try {
        setUser(JSON.parse(savedUser) as Record<string, unknown>);
      } catch {
        sessionStorage.removeItem("peoplecore_workspace_user");
      }
    }
  }, []);

  const refreshAccess = useCallback(async (): Promise<string> => {
    const currentRefresh =
      sessionStorage.getItem("peoplecore_workspace_refresh") || refreshToken;

    if (!currentRefresh) throw new Error("Session expired. Please log in again.");

    const res = await fetch(`${API}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: currentRefresh })
    });

    const payload = await res.json();

    if (!res.ok || !payload?.data?.accessToken) {
      throw new Error(payload?.message || "Could not refresh session.");
    }

    const nextAccess = String(payload.data.accessToken);
    const nextRefresh = String(payload.data.refreshToken || currentRefresh);

    sessionStorage.setItem("peoplecore_workspace_access", nextAccess);
    sessionStorage.setItem("peoplecore_workspace_refresh", nextRefresh);

    setToken(nextAccess);
    setRefreshToken(nextRefresh);

    return nextAccess;
  }, [refreshToken]);

  const clearSession = useCallback(() => {
    sessionStorage.removeItem("peoplecore_workspace_access");
    sessionStorage.removeItem("peoplecore_workspace_refresh");
    sessionStorage.removeItem("peoplecore_workspace_user");
    setToken("");
    setRefreshToken("");
    setUser(null);
  }, []);

  const login = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoginLoading(true);
    setError("");
    setMessage("");

    try {
      const res = await fetch(`${API}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationSlug: organizationSlug.trim(),
          email: email.trim(),
          password
        })
      });

      const payload = await res.json();

      if (!res.ok || !payload?.data?.accessToken) {
        throw new Error(payload?.message || "Login failed.");
      }

      const data = payload.data;
      const access = String(data.accessToken);
      const refresh = String(data.refreshToken || "");

      sessionStorage.setItem("peoplecore_workspace_access", access);
      sessionStorage.setItem("peoplecore_workspace_refresh", refresh);
      sessionStorage.setItem("peoplecore_workspace_user", JSON.stringify(data.user || {}));

      setToken(access);
      setRefreshToken(refresh);
      setUser(data.user || null);
      setPassword("");
      setMessage("Login successful.");
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setLoginLoading(false);
    }
  };

  const logout = async () => {
    try {
      const currentToken =
        sessionStorage.getItem("peoplecore_workspace_access") || token;

      if (currentToken) {
        await fetch(`${API}/auth/logout`, {
          method: "POST",
          headers: { Authorization: `Bearer ${currentToken}` }
        });
      }
    } catch {
      // Local session is cleared even if the network is unavailable.
    } finally {
      clearSession();
      setResponse(null);
      setMessage("You have been logged out.");
    }
  };

  const apiRequest = async (
    requestMethod: Method,
    requestPath: string,
    requestBody: string,
    uploadFile: File | null,
    isDownload: boolean,
    retry = true
  ): Promise<void> => {
    setLoading(true);
    setError("");
    setMessage("");
    setResponse(null);
    setStatusCode(null);

    try {
      let activeToken =
        sessionStorage.getItem("peoplecore_workspace_access") || token;

      if (!activeToken) throw new Error("Please log in first.");

      const execute = async (bearer: string) => {
        const headers: Record<string, string> = {
          Authorization: `Bearer ${bearer}`
        };

        let bodyValue: BodyInit | undefined;

        if (uploadFile) {
          const form = new FormData();
          form.append("document", uploadFile);

          let metadata: Record<string, unknown> = {};
          try {
            metadata = JSON.parse(requestBody) as Record<string, unknown>;
          } catch {
            throw new Error("Upload metadata must be valid JSON.");
          }

          for (const [key, value] of Object.entries(metadata)) {
            form.append(key, String(value));
          }

          bodyValue = form;
        } else if (requestMethod !== "GET" && requestMethod !== "DELETE") {
          headers["Content-Type"] = "application/json";
          bodyValue = requestBody || "{}";
        }

        return fetch(`${API}${requestPath}`, {
          method: requestMethod,
          headers,
          body: bodyValue
        });
      };

      let res = await execute(activeToken);

      if (res.status === 401 && retry) {
        activeToken = await refreshAccess();
        res = await execute(activeToken);
      }

      setStatusCode(res.status);

      if (isDownload && res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = requestPath.toLowerCase().endsWith(".pdf")
          ? "peoplecore-payslip.pdf"
          : "peoplecore-document";
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        URL.revokeObjectURL(url);
        setMessage("File downloaded successfully.");
        setResponse({ status: res.status, contentType: res.headers.get("content-type") });
        return;
      }

      const text = await res.text();
      let parsed: unknown = text;

      try {
        parsed = text ? JSON.parse(text) : {};
      } catch {
        // Keep plain-text response.
      }

      setResponse(parsed);

      if (!res.ok) {
        const errorPayload = parsed as ApiResult;
        throw new Error(
          typeof errorPayload?.message === "string"
            ? errorPayload.message
            : `Request failed with HTTP ${res.status}`
        );
      }

      setMessage("Request completed successfully.");
      setHistory((old) => [
        `${new Date().toLocaleTimeString()} ${requestMethod} ${requestPath} - ${res.status}`,
        ...old
      ].slice(0, 12));
    } catch (e) {
      setError(getErrorMessage(e));

      if (getErrorMessage(e).toLowerCase().includes("session")) {
        clearSession();
      }
    } finally {
      setLoading(false);
    }
  };

  const filteredEndpoints = useMemo(
    () => ENDPOINTS.filter((item) => item.group === group),
    [group]
  );

  const chooseEndpoint = (item: Endpoint) => {
    setSelected(item);
    setMethod(item.method);
    setPath(item.path);
    setBody(item.body || "{}");
    setFile(null);
    setResponse(null);
    setError("");
    setMessage("");
  };

  const runSelected = async () => {
    if (!path.startsWith("/")) {
      setError("API path must start with /.");
      return;
    }

    if (path.includes("EMPLOYEE_ID") ||
        path.includes("REQUEST_ID") ||
        path.includes("RECORD_ID") ||
        path.includes("RUN_ID") ||
        path.includes("DOCUMENT_ID") ||
        path.includes("STRUCTURE_ID") ||
        path.includes("COMPONENT_ID") ||
        path.includes("ASSIGNMENT_ID") ||
        path.includes("TEMPLATE_ID") ||
        path.includes("DEPARTMENT_ID") ||
        path.includes("TEAM_ID") ||
        path.includes("AUDIT_LOG_ID") ||
        path.includes("ATTENDANCE_ID") ||
        path.includes("HOLIDAY_ID") ||
        path.includes("LEAVE_TYPE_UUID") ||
        path.includes("EMPLOYEE_UUID") ||
        path.includes("STRUCTURE_UUID") ||
        path.includes("COMPONENT_UUID") ||
        path.includes("TASK_ID")) {
      setError("Replace the placeholder ID in the API path or JSON body with a real database UUID.");
      return;
    }

    if (method !== "GET" && method !== "DELETE" && !file) {
      try {
        JSON.parse(body || "{}");
      } catch {
        setError("Request body is not valid JSON.");
        return;
      }
    }

    await apiRequest(method, path, body, file, Boolean(selected?.download));
  };

  const statCards = [
    { label: "API", value: "Connected", detail: API },
    { label: "Workspace modules", value: "10", detail: "Backend API groups" },
    { label: "Available operations", value: String(ENDPOINTS.length), detail: "Configured endpoints" },
    { label: "Session", value: loggedIn ? "Active" : "Signed out", detail: "Current browser session" }
  ];

  if (!loggedIn) {
    return (
      <main style={{ ...styles.app, minHeight: "100vh", display: "grid", placeItems: "center", padding: 20 }}>
        <section style={{ ...styles.card, width: "100%", maxWidth: 440, padding: 30 }}>
          <div style={{ fontSize: 26, fontWeight: 900, color: "#243d91" }}>PeopleCore</div>
          <p style={{ ...styles.small, marginTop: 5 }}>Human Resource Management Workspace</p>
          <h1 style={{ fontSize: 25, marginTop: 28 }}>Sign in to workspace</h1>
          <p style={styles.small}>Use your existing PeopleCore organization account.</p>

          <form onSubmit={login} style={{ display: "grid", gap: 16, marginTop: 24 }}>
            <div>
              <label style={styles.label}>Organization slug</label>
              <input style={styles.input} value={organizationSlug} onChange={(e) => setOrganizationSlug(e.target.value)} placeholder="your-organization" required />
            </div>
            <div>
              <label style={styles.label}>Email address</label>
              <input style={styles.input} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" required />
            </div>
            <div>
              <label style={styles.label}>Password</label>
              <input style={styles.input} type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>

            {error && <div style={{ color: "#b42318", background: "#fff0ee", padding: 12, borderRadius: 8, fontSize: 13 }}>{error}</div>}
            {message && <div style={{ color: "#087443", fontSize: 13 }}>{message}</div>}

            <button disabled={loginLoading} style={{ ...styles.button, ...styles.primary, padding: 13, opacity: loginLoading ? .6 : 1 }}>
              {loginLoading ? "Signing in..." : "Sign in"}
            </button>
          </form>

          <p style={{ ...styles.small, marginTop: 20 }}>
            API: {API}
          </p>
        </section>
      </main>
    );
  }

  return (
    <main style={styles.app}>
      <div style={styles.shell}>
        <aside style={styles.sidebar}>
          <div style={styles.logo}>PeopleCore</div>
          <div style={styles.muted}>HR MANAGEMENT SYSTEM</div>

          <div style={{ marginTop: 28, padding: 12, background: "#1d2a45", borderRadius: 10 }}>
            <div style={{ fontSize: 12, color: "#aab7ce" }}>SIGNED IN AS</div>
            <div style={{ fontWeight: 700, marginTop: 5, overflowWrap: "anywhere" }}>
              {String(user?.email || email || "User")}
            </div>
            <div style={{ color: "#aab7ce", fontSize: 11, marginTop: 4 }}>
              {String(user?.role || "Authenticated user")}
            </div>
          </div>

          <nav style={styles.nav}>
            {GROUPS.map((item) => (
              <button
                key={item}
                onClick={() => {
                  setGroup(item);
                  setSelected(null);
                  setResponse(null);
                  setError("");
                  setMessage("");
                }}
                style={{
                  ...styles.button,
                  textAlign: "left",
                  background: group === item ? "#3459d5" : "transparent",
                  color: group === item ? "#fff" : "#c5cee0",
                  padding: "11px 13px"
                }}
              >
                {item}
              </button>
            ))}
          </nav>

          <button onClick={logout} style={{ ...styles.button, width: "100%", marginTop: 30, background: "#3b2532", color: "#ffb8c3" }}>
            Sign out
          </button>

          <div style={{ ...styles.muted, marginTop: 25, lineHeight: 1.6 }}>
            PeopleCore HRMS<br />
            API Workspace<br />
            Version 1.0
          </div>
        </aside>

        <section style={styles.main}>
          <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 15, flexWrap: "wrap", marginBottom: 25 }}>
            <div>
              <p style={{ ...styles.small, margin: "0 0 6px" }}>PEOPLECORE / WORKSPACE</p>
              <h1 style={styles.heading}>{group}</h1>
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <span style={{ fontSize: 12, color: "#168354", fontWeight: 700 }}>● Session active</span>
              
            </div>
          </header>

          {group === "Overview" ? (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 14 }}>
                {statCards.map((item) => (
                  <div key={item.label} style={styles.card}>
                    <div style={styles.small}>{item.label}</div>
                    <div style={{ fontSize: 23, fontWeight: 800, marginTop: 10 }}>{item.value}</div>
                    <div style={{ ...styles.small, marginTop: 6, overflowWrap: "anywhere" }}>{item.detail}</div>
                  </div>
                ))}
              </div>

              <div style={{ ...styles.card, marginTop: 20 }}>
                <h2 style={{ fontSize: 18, marginTop: 0 }}>Workspace modules</h2>
                <p style={styles.small}>Choose a module to access its configured backend operations.</p>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 10, marginTop: 18 }}>
                  {GROUPS.filter((x) => x !== "Overview").map((item) => (
                    <button key={item} onClick={() => setGroup(item)} style={{ ...styles.button, ...styles.secondary, textAlign: "left", padding: 16 }}>
                      <div style={{ fontWeight: 800 }}>{item}</div>
                      <div style={{ fontSize: 11, marginTop: 5, opacity: .7 }}>
                        {ENDPOINTS.filter((e) => e.group === item).length} API operations
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ ...styles.card, marginTop: 20 }}>
                <h2 style={{ fontSize: 18, marginTop: 0 }}>Recent requests</h2>
                {history.length === 0 ? (
                  <p style={styles.small}>No requests executed in this session.</p>
                ) : history.map((item, index) => (
                  <div key={`${item}-${index}`} style={{ padding: "10px 0", borderBottom: "1px solid #edf0f5", fontSize: 12 }}>
                    {item}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "minmax(220px, .8fr) minmax(300px, 1.5fr)", gap: 18, alignItems: "start" }}>
              <div style={styles.card}>
                <h2 style={{ fontSize: 16, marginTop: 0 }}>Available operations</h2>
                <p style={styles.small}>Select an operation to load its method, path and sample request.</p>

                <div style={{ display: "grid", gap: 7, marginTop: 15 }}>
                  {filteredEndpoints.map((item, index) => (
                    <button
                      key={`${item.path}-${index}`}
                      onClick={() => chooseEndpoint(item)}
                      style={{
                        ...styles.button,
                        textAlign: "left",
                        background: selected === item ? "#e8edff" : "#f6f8fb",
                        color: "#263650",
                        border: selected === item ? "1px solid #9eb0ff" : "1px solid #edf0f5",
                        padding: 12
                      }}
                    >
                      <span style={{ display: "block", fontSize: 10, color: item.method === "GET" ? "#168354" : item.method === "DELETE" ? "#bd3d3d" : "#3459d5", marginBottom: 4 }}>
                        {item.method}
                      </span>
                      <span style={{ fontSize: 12 }}>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: "grid", gap: 16 }}>
                <div style={styles.card}>
                  <h2 style={{ fontSize: 17, marginTop: 0 }}>API request</h2>

                  {!selected ? (
                    <p style={styles.small}>Select an operation from the left panel.</p>
                  ) : (
                    <>
                      <div style={{ display: "grid", gridTemplateColumns: "115px minmax(0,1fr)", gap: 10, marginBottom: 13 }}>
                        <div>
                          <label style={styles.label}>Method</label>
                          <select style={styles.input} value={method} onChange={(e) => setMethod(e.target.value as Method)}>
                            {(["GET", "POST", "PUT", "PATCH", "DELETE"] as Method[]).map((m) => <option key={m}>{m}</option>)}
                          </select>
                        </div>
                        <div>
                          <label style={styles.label}>API path</label>
                          <input style={styles.input} value={path} onChange={(e) => setPath(e.target.value)} />
                        </div>
                      </div>

                      {selected.upload && (
                        <div style={{ marginBottom: 14 }}>
                          <label style={styles.label}>Document file (PDF, JPG or PNG; max 10 MB)</label>
                          <input
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                            onChange={(e) => setFile(e.target.files?.[0] || null)}
                          />
                        </div>
                      )}

                      {method !== "GET" && method !== "DELETE" && (
                        <div style={{ marginBottom: 14 }}>
                          <label style={styles.label}>JSON request body / upload metadata</label>
                          <textarea
                            value={body}
                            onChange={(e) => setBody(e.target.value)}
                            spellCheck={false}
                            style={{ ...styles.input, minHeight: 190, fontFamily: "Consolas, monospace", fontSize: 12, resize: "vertical" }}
                          />
                        </div>
                      )}

                      {selected.download && (
                        <p style={{ ...styles.small, marginBottom: 12 }}>This operation downloads a protected file instead of displaying JSON.</p>
                      )}

                      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                        <button
                          disabled={loading}
                          onClick={runSelected}
                          style={{ ...styles.button, ...styles.primary, opacity: loading ? .6 : 1 }}
                        >
                          {loading ? "Executing..." : "Execute request"}
                        </button>
                        <button
                          onClick={() => {
                            setPath(selected.path);
                            setMethod(selected.method);
                            setBody(selected.body || "{}");
                            setFile(null);
                            setError("");
                            setMessage("");
                            setResponse(null);
                          }}
                          style={{ ...styles.button, ...styles.secondary }}
                        >
                          Reset
                        </button>
                      </div>
                    </>
                  )}
                </div>

                <div style={styles.card}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
                    <h2 style={{ fontSize: 17, margin: 0 }}>Response</h2>
                    {statusCode !== null && <span style={{ fontSize: 12, fontWeight: 800, color: statusCode < 400 ? "#168354" : "#bd3d3d" }}>HTTP {statusCode}</span>}
                  </div>

                  {message && <div style={{ color: "#168354", fontSize: 13, marginTop: 12 }}>{message}</div>}
                  {error && <div style={{ color: "#b42318", background: "#fff0ee", padding: 12, borderRadius: 8, fontSize: 13, marginTop: 12 }}>{error}</div>}

                  <pre style={{
                    background: "#111c32",
                    color: "#dbe6ff",
                    borderRadius: 9,
                    padding: 15,
                    marginTop: 14,
                    minHeight: 100,
                    maxHeight: 520,
                    overflow: "auto",
                    whiteSpace: "pre-wrap",
                    overflowWrap: "anywhere",
                    fontSize: 11,
                    lineHeight: 1.6
                  }}>
                    {response === null ? "API response will appear here." : JSON.stringify(response, null, 2)}
                  </pre>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>

      <style jsx global>{`
        @media (max-width: 850px) {
          main > div { grid-template-columns: 1fr !important; }
          main > div > aside { padding: 14px !important; }
          main > div > aside nav { display: flex !important; flex-wrap: wrap; }
          main > div > aside nav button { flex: 1 1 110px; }
          main > div > section { padding: 16px !important; }
          main > div > section > div { grid-template-columns: 1fr !important; }
        }
        input, textarea, select, button { font: inherit; }
        button:disabled { cursor: not-allowed; }
      `}</style>
    </main>
  );
}
