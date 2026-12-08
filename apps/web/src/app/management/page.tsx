"use client";


import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4202";

type ModuleItem = {
  name: string;
  description: string;
  endpoint: string;
  method?: string;
  body?: string;
};

const modules: Record<string, ModuleItem[]> = {
  Employees: [
    { name: "Employee directory", description: "Organization employee directory", endpoint: "/employees?page=1&limit=50" },
    { name: "Create employee", description: "Create an employee using the required employee schema", endpoint: "/employees", method: "POST", body: JSON.stringify({
      employeeNumber: "EMP-1002",
      firstName: "New",
      lastName: "Employee",
      dateOfJoining: new Date().toISOString().slice(0,10),
      employmentType: "FULL_TIME"
    }, null, 2) }
  ],
  Attendance: [
    { name: "My attendance", description: "Your last 90 attendance records", endpoint: "/attendance/me" },
    { name: "Organization attendance", description: "Attendance accessible to your role", endpoint: "/attendance?page=1&limit=50" },
    { name: "Clock in", description: "Record today's clock-in", endpoint: "/attendance/clock-in", method: "POST", body: "{}" },
    { name: "Clock out", description: "Record today's clock-out", endpoint: "/attendance/clock-out", method: "POST", body: "{}" },
    { name: "Start break", description: "Start an attendance break", endpoint: "/attendance/breaks/start", method: "POST", body: "{}" },
    { name: "End break", description: "End the active attendance break", endpoint: "/attendance/breaks/end", method: "POST", body: "{}" }
  ],
  Leave: [
    { name: "Leave types", description: "Available organization leave types", endpoint: "/leave/types" },
    { name: "My leave balances", description: "Your leave balances", endpoint: "/leave/balances/me" },
    { name: "My leave ledger", description: "Your leave balance transaction history", endpoint: "/leave/ledger/me" }
  ],
  Shifts: [
    { name: "Shift templates", description: "Active shift templates", endpoint: "/shifts/templates" },
    { name: "All shift templates", description: "Include inactive templates", endpoint: "/shifts/templates?active=false" }
  ],
  Documents: [
    { name: "Documents", description: "Organization documents accessible to your role", endpoint: "/documents" }
  ],
  Onboarding: [
    { name: "Onboarding records", description: "Onboarding records accessible to your role", endpoint: "/onboarding" }
  ],
  Organization: [
    { name: "Departments", description: "Organization departments", endpoint: "/organization/departments" },
    { name: "Teams", description: "Organization teams", endpoint: "/organization/teams" }
  ],
  Audit: [
    { name: "Audit logs", description: "Organization-scoped audit history", endpoint: "/audit?page=1&limit=50" }
  ],
  Analytics: [
    { name: "Workforce analytics", description: "Current-year workforce analytics", endpoint: "/analytics/workforce" }
  ]
};

function pretty(value: unknown) {
  return JSON.stringify(value, null, 2);
}

export default function ManagementPage() {
  const [token, setToken] = useState("");
  const [user, setUser] = useState<Record<string, string> | null>(null);
  const [section, setSection] = useState("Employees");
  const [selected, setSelected] = useState<ModuleItem>(modules.Employees[0]);
  const [method, setMethod] = useState("GET");
  const [endpoint, setEndpoint] = useState("/employees?page=1&limit=50");
  const [body, setBody] = useState("{}");
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<string[]>([]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
const saved = sessionStorage.getItem("peoplecore_access_token");
    const savedUser = sessionStorage.getItem("peoplecore_user");
    if (saved) setToken(saved);
    if (savedUser) {
      try { setUser(JSON.parse(savedUser)); } catch { setUser(null); }
    }
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  const execute = useCallback(async (
    path = endpoint,
    verb = method,
    payload = body
  ) => {
    if (!token) {
      setError("Session not found. Sign in from the main dashboard first.");
      return;
    }

    if (!path.startsWith("/") || path.startsWith("//")) {
      setError("Invalid API path.");
      return;
    }

    setBusy(true);
    setError("");
    setResult("");

    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
        Accept: "application/json"
      };

      const options: RequestInit = {
        method: verb,
        headers,
        cache: "no-store"
      };

      if (verb !== "GET" && verb !== "HEAD") {
        headers["Content-Type"] = "application/json";
        options.body = payload || "{}";
      }

      const response = await fetch(`${API}${path}`, options);
      const contentType = response.headers.get("content-type") || "";
      let data: unknown;

      if (contentType.includes("application/json")) {
        data = await response.json();
      } else {
        data = await response.text();
      }

      setResult(pretty({
        httpStatus: response.status,
        success: response.ok,
        response: data
      }));

      setHistory(old => [
        `${new Date().toLocaleTimeString()} ${verb} ${path} — ${response.status}`,
        ...old
      ].slice(0, 30));

      if (response.status === 401) {
        setError("Session expired. Sign out and sign in again.");
      } else if (!response.ok) {
        const message =
          typeof data === "object" && data !== null && "message" in data
            ? String(data.message)
            : `Request failed (${response.status})`;
        setError(message);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error");
    } finally {
      setBusy(false);
    }
  }, [token, endpoint, method, body]);

  function chooseSection(name: string) {
    setSection(name);
    const first = modules[name][0];
    setSelected(first);
    setEndpoint(first.endpoint);
    setMethod(first.method || "GET");
    setBody(first.body || "{}");
    setResult("");
    setError("");
  }

  function chooseItem(item: ModuleItem) {
    setSelected(item);
    setEndpoint(item.endpoint);
    setMethod(item.method || "GET");
    setBody(item.body || "{}");
    setResult("");
    setError("");
  }

  const nav = Object.keys(modules);

  return (
    <main className="pc-shell">
      <style jsx global>{`
        * { box-sizing: border-box; }
        body { margin: 0; background: #f4f6fb; color: #17243a; font-family: Arial, sans-serif; }
        .pc-shell { min-height: 100vh; }
        .pc-top { background: #14243c; color: white; padding: 20px 28px; display:flex; justify-content:space-between; gap:20px; align-items:center; }
        .pc-brand { font-size:22px; font-weight:800; }
        .pc-sub { font-size:12px; opacity:.7; margin-top:5px; }
        .pc-layout { display:grid; grid-template-columns:220px minmax(0,1fr); min-height:calc(100vh - 75px); }
        .pc-side { background:white; border-right:1px solid #e5eaf1; padding:18px 12px; }
        .pc-nav { width:100%; border:0; text-align:left; background:white; padding:12px; margin:3px 0; border-radius:9px; cursor:pointer; color:#40516a; font-weight:600; }
        .pc-nav.active { background:#eaf1ff; color:#2458bd; }
        .pc-main { padding:28px; max-width:1500px; width:100%; margin:auto; }
        .pc-title { font-size:27px; font-weight:800; margin:0 0 8px; }
        .pc-muted { color:#738096; font-size:13px; }
        .pc-card { background:white; border:1px solid #e5eaf1; border-radius:13px; padding:20px; margin-top:18px; }
        .pc-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(210px,1fr)); gap:12px; }
        .pc-item { border:1px solid #e5eaf1; background:white; padding:15px; border-radius:10px; cursor:pointer; text-align:left; }
        .pc-item.active { border:2px solid #3975db; background:#f5f8ff; }
        .pc-label { display:block; font-size:12px; font-weight:700; margin:14px 0 7px; color:#52627a; }
        .pc-input { width:100%; border:1px solid #dce3ed; border-radius:8px; padding:12px; font:14px Arial; background:white; color:#17243a; }
        .pc-textarea { min-height:170px; resize:vertical; font-family:Consolas,monospace; }
        .pc-button { background:#245ec4; color:white; border:0; padding:12px 19px; border-radius:8px; font-weight:700; cursor:pointer; }
        .pc-button:disabled { opacity:.55; cursor:wait; }
        .pc-output { white-space:pre-wrap; overflow:auto; max-height:650px; background:#111c2e; color:#d6e5ff; border-radius:9px; padding:17px; font:12px/1.6 Consolas,monospace; }
        .pc-error { color:#b42318; background:#fff1f0; padding:12px; border-radius:8px; margin:12px 0; }
        .pc-history { padding:9px 0; border-bottom:1px solid #edf0f5; font:12px Consolas,monospace; }
        @media(max-width:760px) {
          .pc-layout { grid-template-columns:1fr; }
          .pc-side { display:flex; overflow:auto; border-right:0; border-bottom:1px solid #e5eaf1; }
          .pc-nav { white-space:nowrap; width:auto; }
          .pc-main { padding:16px; }
          .pc-top { padding:16px; }
        }
      `}</style>

      <header className="pc-top">
        <div>
          <div className="pc-brand">PeopleCore HRMS</div>
          <div className="pc-sub">Management workspace · Live API connection</div>
        </div>
        <div style={{textAlign:"right",fontSize:13}}>
          <strong>{user ? `${user.firstName || ""} ${user.lastName || ""}` : "Not signed in"}</strong>
          <div className="pc-sub">{user?.role || "Open the main dashboard to sign in"}</div>
        </div>
      </header>

      <div className="pc-layout">
        <aside className="pc-side">
          {nav.map(name => (
            <button key={name} className={`pc-nav ${section === name ? "active" : ""}`} onClick={() => chooseSection(name)}>
              {name}
            </button>
          ))}
          <Link href="/" style={{display:"block",padding:12,color:"#245ec4",fontSize:13}}>← Main dashboard</Link>
        </aside>

        <section className="pc-main">
          <h1 className="pc-title">{section}</h1>
          <p className="pc-muted">Requests are sent to your authenticated PeopleCore API. Backend permissions remain enforced.</p>

          <div className="pc-grid" style={{marginTop:20}}>
            {modules[section].map(item => (
              <button key={item.name} className={`pc-item ${selected.name === item.name ? "active" : ""}`} onClick={() => chooseItem(item)}>
                <strong>{item.name}</strong>
                <p className="pc-muted">{item.description}</p>
                <small>{item.method || "GET"} {item.endpoint}</small>
              </button>
            ))}
          </div>

          <div className="pc-card">
            <h3 style={{marginTop:0}}>{selected.name}</h3>
            <p className="pc-muted">{selected.description}</p>

            <label className="pc-label">HTTP method</label>
            <select className="pc-input" value={method} onChange={e => setMethod(e.target.value)}>
              {["GET","POST","PATCH","PUT","DELETE"].map(m => <option key={m}>{m}</option>)}
            </select>

            <label className="pc-label">API endpoint</label>
            <input className="pc-input" value={endpoint} onChange={e => setEndpoint(e.target.value)} />

            {method !== "GET" && method !== "HEAD" && (
              <>
                <label className="pc-label">JSON request body</label>
                <textarea className="pc-input pc-textarea" value={body} onChange={e => setBody(e.target.value)} />
              </>
            )}

            {error && <div className="pc-error">{error}</div>}

            <button className="pc-button" disabled={busy || !token} onClick={() => execute()}>
              {busy ? "Sending request..." : "Execute API request"}
            </button>

            {!token && <p className="pc-error">No login session. Sign in from the main dashboard first.</p>}

            <h3 style={{marginTop:25}}>API response</h3>
            {result ? <pre className="pc-output">{result}</pre> : <p className="pc-muted">No request executed yet.</p>}
          </div>

          <div className="pc-card">
            <h3 style={{marginTop:0}}>Recent requests</h3>
            {history.length === 0 && <p className="pc-muted">Request history will appear here.</p>}
            {history.map((item,i) => <div className="pc-history" key={`${item}-${i}`}>{item}</div>)}
          </div>
        </section>
      </div>
    </main>
  );
}