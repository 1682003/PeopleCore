"use client";

import { useCallback, useEffect, useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4202";

type User = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: string;
  organizationId: string;
};

type Analytics = {
  period: { start: string; end: string };
  headcount: {
    total: number;
    active: number;
    inactive: number;
    byDepartment: { name: string; count: number }[];
  };
  attendance: {
    total: number;
    present: number;
    absent: number;
    late: number;
    attendanceRatePercent: number;
    byStatus: Record<string, number>;
  };
  leave: {
    total: number;
    approved: number;
    pending: number;
    rejected: number;
  };
  movement: {
    hires: number;
    exits: number;
    turnoverRatePercent: number;
  };
};

type Section =
  | "Overview"
  | "Employees"
  | "Attendance"
  | "Leave"
  | "Payroll"
  | "Analytics";

const sections: Section[] = [
  "Overview",
  "Employees",
  "Attendance",
  "Leave",
  "Payroll",
  "Analytics",
];

function number(value: number | undefined) {
  return (value ?? 0).toLocaleString("en-IN");
}

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState("");
  const [section, setSection] = useState<Section>("Overview");
  const [organizationSlug, setOrganizationSlug] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [analyticsError, setAnalyticsError] = useState("");
  const [lastUpdated, setLastUpdated] = useState("");

  const loadAnalytics = useCallback(async (accessToken: string) => {
    setAnalyticsError("");
    try {
      const end = new Date();
      const start = new Date(end.getFullYear(), 0, 1);
      const date = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

      const response = await fetch(
        `${API}/analytics/workforce?periodStart=${date(start)}&periodEnd=${date(end)}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: "no-store",
        }
      );

      const json = await response.json();

      if (!response.ok || !json.success) {
        throw new Error(json.message || "Unable to load workforce analytics.");
      }

      setAnalytics(json.data);
      setLastUpdated(new Date().toLocaleTimeString());
    } catch (e) {
      setAnalyticsError(e instanceof Error ? e.message : "Analytics unavailable.");
    }
  }, []);

  useEffect(() => {
    const saved = sessionStorage.getItem("peoplecore_access_token");
    const savedUser = sessionStorage.getItem("peoplecore_user");

    if (saved && savedUser) {
      try {
        // Session restoration reads browser storage; this state update is intentional.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setToken(saved);
        setUser(JSON.parse(savedUser));
        loadAnalytics(saved);
      } catch {
        sessionStorage.clear();
      }
    }
  }, [loadAnalytics]);

  async function login(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const response = await fetch(`${API}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationSlug,
          email,
          password,
        }),
      });

      const json = await response.json();

      if (!response.ok || !json.success) {
        throw new Error(json.message || "Login failed. Check your credentials.");
      }

      const data = json.data;

      if (!data.accessToken || !data.user) {
        throw new Error("Unexpected authentication response.");
      }

      sessionStorage.setItem("peoplecore_access_token", data.accessToken);
      sessionStorage.setItem("peoplecore_user", JSON.stringify(data.user));

      setToken(data.accessToken);
      setUser(data.user);
      setPassword("");
      await loadAnalytics(data.accessToken);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to connect to API.");
    } finally {
      setLoading(false);
    }
  }

  function logout() {
    sessionStorage.removeItem("peoplecore_access_token");
    sessionStorage.removeItem("peoplecore_user");
    setToken("");
    setUser(null);
    setAnalytics(null);
    setSection("Overview");
  }

  if (!user) {
    return (
      <main className="login-screen">
        <form className="login-card" onSubmit={login}>
          <div className="brand" style={{ color: "#17243a", padding: "0 0 25px" }}>
            People<span>Core</span>
          </div>
          <h1>Welcome back</h1>
          <p className="muted">Sign in to your HR management workspace.</p>

          <label className="form-label">Organization slug</label>
          <input
            className="form-input"
            value={organizationSlug}
            onChange={(e) => setOrganizationSlug(e.target.value)}
            placeholder="your-organization"
            required
          />

          <label className="form-label">Email address</label>
          <input
            className="form-input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="admin@company.com"
            required
          />

          <label className="form-label">Password</label>
          <input
            className="form-input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            required
          />

          {error && <div className="error-box">{error}</div>}

          <button
            className="primary-btn"
            style={{ width: "100%", marginTop: 24, padding: 14 }}
            disabled={loading}
          >
            {loading ? "Signing in..." : "Sign in"}
          </button>

          <p className="muted" style={{ textAlign: "center", marginTop: 25 }}>
            PeopleCore HRMS · Secure organization access
          </p>
        </form>
      </main>
    );
  }

  const a = analytics;

  const stats = [
    {
      title: "Total employees",
      value: number(a?.headcount.total),
      note: `${number(a?.headcount.active)} active employees`,
    },
    {
      title: "Attendance records",
      value: number(a?.attendance.total),
      note: `${number(a?.attendance.late)} late records`,
    },
    {
      title: "Leave requests",
      value: number(a?.leave.total),
      note: `${number(a?.leave.pending)} pending requests`,
    },
    {
      title: "New hires",
      value: number(a?.movement.hires),
      note: `${number(a?.movement.exits)} exits this period`,
    },
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">People<span>Core</span></div>
        <div className="nav-label">WORKSPACE</div>

        {sections.map((item, index) => (
          <button
            key={item}
            className={`nav-item ${section === item ? "active" : ""}`}
            onClick={() => setSection(item)}
          >
            <span style={{ width: 28 }}>
              {["▦", "♙", "◷", "▤", "₹", "▥"][index]}
            </span>
            {item}
          </button>
        ))}

        <div className="nav-label" style={{ marginTop: 25 }}>SYSTEM</div>
        <button className="nav-item" onClick={loadAnalytics.bind(null, token)}>
          <span style={{ width: 28 }}>↻</span>Refresh data
        </button>

        <div className="sidebar-bottom">
          <div style={{ fontWeight: 700, color: "white" }}>
            {user.firstName} {user.lastName}
          </div>
          <div style={{ marginTop: 6 }}>{user.role.replaceAll("_", " ")}</div>
          <button
            className="nav-item"
            style={{ marginTop: 15, paddingLeft: 0 }}
            onClick={logout}
          >
            ↪ Sign out
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <input
            className="search-box"
            placeholder="PeopleCore HR Management"
            readOnly
          />
          <div className="profile">
            <div className="avatar">
              {user.firstName.charAt(0)}{user.lastName.charAt(0)}
            </div>
            <div>
              <div style={{ fontWeight: 700 }}>
                {user.firstName} {user.lastName}
              </div>
              <div style={{ color: "#8a96a6", marginTop: 3 }}>{user.role.replaceAll("_", " ")}</div>
            </div>
          </div>
        </header>

        <div className="content">
          <div className="page-heading">
            <div>
              <h1>{section === "Overview" ? "Good day, " + user.firstName : section}</h1>
              <p className="muted">
                {section === "Overview"
                  ? "Here's your organization's workforce overview."
                  : `PeopleCore ${section.toLowerCase()} workspace`}
              </p>
            </div>
            <button
              className="primary-btn"
              onClick={() => loadAnalytics(token)}
            >
              ↻ Refresh analytics
            </button>
          </div>

          {analyticsError && (
            <div className="error-box">{analyticsError}</div>
          )}

          {section === "Overview" || section === "Analytics" ? (
            <>
              <div className="stats-grid">
                {stats.map((stat) => (
                  <div className="stat-card" key={stat.title}>
                    <div className="stat-title">{stat.title}</div>
                    <div className="stat-value">{a ? stat.value : "—"}</div>
                    <div className="stat-note">{a ? stat.note : "Loading workforce data..."}</div>
                  </div>
                ))}
              </div>

              <div className="dashboard-grid">
                <section className="panel">
                  <h2>Workforce distribution</h2>
                  {!a && <div className="loading">Loading workforce analytics...</div>}
                  {a && a.headcount.byDepartment.length === 0 && (
                    <p className="muted">No department data available.</p>
                  )}
                  {a?.headcount.byDepartment.map((department) => {
                    const percent = a.headcount.total
                      ? (department.count / a.headcount.total) * 100
                      : 0;
                    return (
                      <div key={department.name} style={{ marginBottom: 20 }}>
                        <div className="data-row" style={{ border: 0, padding: "4px 0" }}>
                          <span>{department.name}</span>
                          <strong>{department.count}</strong>
                        </div>
                        <div className="bar-bg">
                          <div className="bar-fill" style={{ width: `${percent}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </section>

                <section className="panel">
                  <h2>Workforce summary</h2>
                  {[
                    ["Active employees", a?.headcount.active],
                    ["Inactive employees", a?.headcount.inactive],
                    ["Attendance rate", `${a?.attendance.attendanceRatePercent ?? 0}%`],
                    ["Approved leave", a?.leave.approved],
                    ["Pending leave", a?.leave.pending],
                    ["Turnover rate", `${a?.movement.turnoverRatePercent ?? 0}%`],
                  ].map(([label, value]) => (
                    <div className="data-row" key={String(label)}>
                      <span style={{ color: "#748195" }}>{label}</span>
                      <strong>{value ?? "—"}</strong>
                    </div>
                  ))}
                </section>
              </div>

              <div className="dashboard-grid">
                <section className="panel">
                  <h2>Attendance breakdown</h2>
                  {a && Object.entries(a.attendance.byStatus).map(([status, count]) => (
                    <div className="data-row" key={status}>
                      <span>{status.replaceAll("_", " ")}</span>
                      <strong>{count}</strong>
                    </div>
                  ))}
                  {!a && <div className="loading">Waiting for analytics...</div>}
                </section>

                <section className="panel">
                  <h2>Leave overview</h2>
                  {a && [
                    ["Total requests", a.leave.total],
                    ["Approved", a.leave.approved],
                    ["Pending", a.leave.pending],
                    ["Rejected", a.leave.rejected],
                  ].map(([label, value]) => (
                    <div className="data-row" key={String(label)}>
                      <span>{label}</span>
                      <strong>{value}</strong>
                    </div>
                  ))}
                  {!a && <div className="loading">Waiting for analytics...</div>}
                </section>
              </div>
            </>
          ) : (
            <section className="panel" style={{ marginTop: 28 }}>
              <h2>{section} management</h2>
              <p className="muted">
                This module&apos;s backend service is part of PeopleCore. Its frontend
                screens and API workflows are not yet connected in this build.
              </p>
              <div className="data-row">
                <span>Authentication</span><span className="badge">Connected</span>
              </div>
              <div className="data-row">
                <span>Organization security</span><span className="badge">Backend enabled</span>
              </div>
              <div className="data-row">
                <span>Live module interface</span><span className="badge warning">Integration pending</span>
              </div>
              <p className="muted">
                No sample records are being displayed as if they were real data.
              </p>
            </section>
          )}

          <p className="muted" style={{ marginTop: 25 }}>
            {lastUpdated ? `Last analytics update: ${lastUpdated}` : "Waiting for analytics data"}
            {" · "}PeopleCore HRMS
          </p>
        </div>
      </main>
    </div>
  );
}
