import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type Analytics = {
  totalSessions: number;
  totalMessages: number;
  messagesPerDay: Array<{ date: string; count: number }>;
  answerShare: { dialogflow: number; llm: number; system: number };
  fallbackRate: number;
  latencyMs: { p50: number | null; p95: number | null };
  topIntents: Array<{ intent: string; count: number }>;
  positiveFeedbackRatio: number | null;
  safetyFlagCount: number;
};

const API_BASE = import.meta.env.VITE_API_URL ?? "";
const SOURCE_COLORS = ["#4c956c", "#e4ad55", "#a9b5ad"];

async function fetchAnalytics() {
  const response = await fetch(`${API_BASE}/api/admin/analytics`, {
    credentials: "include",
  });
  if (!response.ok) {
    throw new Error("Dashboard data could not be loaded.");
  }
  return (await response.json()) as Analytics;
}

function AdminDashboard() {
  const [authenticated, setAuthenticated] = useState(false);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void fetch(`${API_BASE}/api/admin/session`, { credentials: "include" })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("Admin sign-in is currently unavailable.");
        }
        return (await response.json()) as { authenticated: boolean };
      })
      .then(async (session) => {
        if (!active) {
          return;
        }
        setAuthenticated(session.authenticated);
        if (session.authenticated) {
          setAnalytics(await fetchAnalytics());
        }
      })
      .catch(() => {
        if (active) {
          setError("Admin sign-in is currently unavailable.");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      const response = await fetch(`${API_BASE}/api/admin/login`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!response.ok) {
        throw new Error("The password was not accepted.");
      }
      setAuthenticated(true);
      setPassword("");
      setAnalytics(await fetchAnalytics());
    } catch (loginError) {
      setAuthenticated(false);
      setError(
        loginError instanceof Error
          ? loginError.message
          : "Admin sign-in failed.",
      );
    }
  }

  async function handleLogout() {
    await fetch(`${API_BASE}/api/admin/logout`, {
      method: "POST",
      credentials: "include",
    });
    setAuthenticated(false);
    setAnalytics(null);
  }

  if (loading) {
    return <main className="admin-loading">Loading private dashboard…</main>;
  }

  if (!authenticated || !analytics) {
    return (
      <main className="admin-auth-shell">
        <a className="admin-back-link" href="/">
          ← GlowMinds
        </a>
        <form className="admin-login-card" onSubmit={handleLogin}>
          <span className="admin-eyebrow">PRIVATE VIEW</span>
          <h1>Admin sign in</h1>
          <p>Use the dashboard password configured for this deployment.</p>
          <label htmlFor="admin-password">Admin password</label>
          <input
            id="admin-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          {error && (
            <p className="admin-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" disabled={!password}>
            Continue
          </button>
        </form>
      </main>
    );
  }

  const sourceData = [
    { name: "Dialogflow", value: analytics.answerShare.dialogflow },
    { name: "LLM", value: analytics.answerShare.llm },
    { name: "System", value: analytics.answerShare.system },
  ];

  return (
    <main className="admin-shell">
      <header className="admin-topbar">
        <a className="brand" href="/">
          <span className="brand-mark" aria-hidden="true">
            g
          </span>
          <span>glowminds</span>
          <span className="admin-tag">ADMIN</span>
        </a>
        <button className="clear-button" type="button" onClick={handleLogout}>
          Sign out
        </button>
      </header>
      <section className="admin-heading">
        <div>
          <span className="admin-eyebrow">PRIVATE ANALYTICS</span>
          <h1>Product pulse</h1>
          <p>
            Aggregated usage and quality signals. Conversation text is not
            shown.
          </p>
        </div>
        <span className="admin-live-status">
          <i aria-hidden="true" /> Live database totals
        </span>
      </section>

      <section className="admin-stat-grid" aria-label="Key metrics">
        <article className="admin-stat-card">
          <span>Total sessions</span>
          <strong>{analytics.totalSessions.toLocaleString()}</strong>
        </article>
        <article className="admin-stat-card">
          <span>Total messages</span>
          <strong>{analytics.totalMessages.toLocaleString()}</strong>
        </article>
        <article className="admin-stat-card">
          <span>Fallback rate</span>
          <strong>{(analytics.fallbackRate * 100).toFixed(1)}%</strong>
        </article>
        <article className="admin-stat-card">
          <span>Positive feedback</span>
          <strong>
            {analytics.positiveFeedbackRatio === null
              ? "—"
              : `${(analytics.positiveFeedbackRatio * 100).toFixed(0)}%`}
          </strong>
        </article>
      </section>

      <section className="admin-chart-grid">
        <article className="admin-chart-card admin-chart-wide">
          <div className="admin-card-heading">
            <div>
              <h2>Messages over time</h2>
              <span>Last 14 days · UTC</span>
            </div>
          </div>
          <div className="admin-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.messagesPerDay}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={(value: string) => value.slice(5)}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip />
                <Bar
                  dataKey="count"
                  name="Messages"
                  fill="#4c956c"
                  radius={[5, 5, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </article>
        <article className="admin-chart-card">
          <div className="admin-card-heading">
            <div>
              <h2>Answer sources</h2>
              <span>Bot responses</span>
            </div>
          </div>
          <div className="admin-chart admin-donut">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={sourceData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={55}
                  outerRadius={78}
                  paddingAngle={3}
                >
                  {sourceData.map((item, index) => (
                    <Cell key={item.name} fill={SOURCE_COLORS[index]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="admin-legend">
            {sourceData.map((item, index) => (
              <li key={item.name}>
                <i style={{ backgroundColor: SOURCE_COLORS[index] }} />
                <span>{item.name}</span>
                <strong>{item.value.toLocaleString()}</strong>
              </li>
            ))}
          </ul>
        </article>
        <article className="admin-chart-card">
          <div className="admin-card-heading">
            <div>
              <h2>Response latency</h2>
              <span>Provider-backed replies</span>
            </div>
          </div>
          <div className="admin-latency">
            <div>
              <span>p50</span>
              <strong>
                {analytics.latencyMs.p50 === null
                  ? "—"
                  : `${Math.round(analytics.latencyMs.p50)} ms`}
              </strong>
            </div>
            <div>
              <span>p95</span>
              <strong>
                {analytics.latencyMs.p95 === null
                  ? "—"
                  : `${Math.round(analytics.latencyMs.p95)} ms`}
              </strong>
            </div>
          </div>
          <div className="admin-safety-count">
            <span>Flagged safety events</span>
            <strong>{analytics.safetyFlagCount.toLocaleString()}</strong>
            <small>
              Count only; no message text is retained for this metric.
            </small>
          </div>
        </article>
        <article className="admin-chart-card">
          <div className="admin-card-heading">
            <div>
              <h2>Top intents</h2>
              <span>Dialogflow labels · counts only</span>
            </div>
          </div>
          {analytics.topIntents.length ? (
            <ol className="admin-intent-list">
              {analytics.topIntents.map((item) => (
                <li key={item.intent}>
                  <span>{item.intent}</span>
                  <strong>{item.count}</strong>
                </li>
              ))}
            </ol>
          ) : (
            <p className="admin-empty">
              Intent data will appear after conversations.
            </p>
          )}
        </article>
      </section>
      <footer className="admin-footer">
        <span>
          Conversation content is intentionally excluded from this dashboard.
        </span>
        <a href="/">Return to chat</a>
      </footer>
    </main>
  );
}

export default AdminDashboard;
