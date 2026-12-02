import { Fragment, useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiBase } from "../../api/client";
import "./insights.css";
import type { Summary, Visitor, Count } from "./types";

class Locked extends Error {}

// Separate from the customer API client: dashboard errors must not touch the
// customer session.
async function call<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(apiBase + path, options);
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      response.status === 404
        ? "The dashboard is not configured on this server."
        : (result?.error?.message ?? "The dashboard is unavailable.");
    if (result?.error?.code === "INSIGHTS_LOCKED") throw new Locked(message);
    throw new Error(message);
  }
  return result.data as T;
}

const when = (value: string) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
const dayName = (value: string) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
  }).format(new Date(value + "T12:00:00+05:30"));
const number = (value: number) => value.toLocaleString("en-IN");

export default function InsightsPage() {
  const [token, setToken] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!token) return;
      setBusy(true);
      try {
        const next = await call<Summary>("/insights/summary?days=" + days, {
          headers: { Authorization: "Bearer " + token },
          signal,
        });
        setData(next);
        setError("");
      } catch (cause) {
        if (signal?.aborted) return;
        if (cause instanceof Locked) {
          setToken(null);
          setData(null);
        }
        setError((cause as Error).message);
      } finally {
        if (!signal?.aborted) setBusy(false);
      }
    },
    [token, days],
  );
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function unlock(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const session = await call<{ token: string }>("/insights/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      setCode("");
      setToken(session.token);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!token)
    return (
      <main className="insights insights-gate">
        <form className="panel" onSubmit={unlock}>
          <h1>Owner area</h1>
          <label htmlFor="insights-code">Access code</label>
          <input
            id="insights-code"
            type="password"
            autoComplete="off"
            autoFocus
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
          {error && (
            <p className="insights-error" role="alert">
              {error}
            </p>
          )}
          <button className="button full" disabled={busy || !code}>
            {busy ? "Checking…" : "Open dashboard"}
          </button>
          <Link className="text-link" to="/">
            Back to Loop
          </Link>
        </form>
      </main>
    );

  return (
    <main className="insights">
      <header className="insights-head">
        <h1>Visitors</h1>
        <div className="insights-controls">
          <label>
            Range{" "}
            <select
              value={days}
              onChange={(event) => setDays(Number(event.target.value))}
            >
              <option value={1}>Today</option>
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
            </select>
          </label>
          <button
            className="button secondary"
            disabled={busy}
            onClick={() => void load()}
          >
            Refresh
          </button>
          {data?.mixpanel && (
            <a
              className="button secondary"
              href="https://mixpanel.com/home"
              target="_blank"
              rel="noreferrer"
            >
              Open Mixpanel
            </a>
          )}
          <button
            className="text-button"
            onClick={() => {
              setToken(null);
              setData(null);
            }}
          >
            Lock
          </button>
          <Link className="text-link" to="/">
            Back to Loop
          </Link>
        </div>
      </header>
      {error && (
        <p className="insights-error" role="alert">
          {error}
        </p>
      )}
      {!data ? (
        <p role="status">Loading…</p>
      ) : (
        <div className={busy ? "insights-body stale" : "insights-body"}>
          <section className="tiles" aria-label="Totals">
            {(
              [
                ["Unique visitors", data.totals.visitors],
                ["Page views", data.totals.visits],
                ["Sessions", data.totals.sessions],
                ["Visitors today", data.totals.todayVisitors],
                ["Signed-in users", data.totals.signedInUsers],
                ["Visitors, all retained", data.totals.allVisitors],
                ["Accounts", data.totals.accounts],
                ["Paid bookings", data.totals.paidBookings],
              ] as const
            ).map(([label, value]) => (
              <div className="panel tile" key={label}>
                <span>{label}</span>
                <strong>{number(value)}</strong>
              </div>
            ))}
          </section>
          <p className="insights-note">
            Records are kept for {data.retentionDays} days. Days use India time.
            Accounts and paid bookings are all-time application totals.
            {data.truncated &&
              " This range is very busy: only the newest 20,000 page views are counted."}
          </p>
          <Daily daily={data.daily} />
          <section className="breakdowns" aria-label="Breakdowns">
            {(
              [
                ["Device type", data.breakdowns.deviceType],
                ["Phone / device model", data.breakdowns.deviceModel],
                ["Operating system", data.breakdowns.os],
                ["Browser", data.breakdowns.browser],
                ["Internet provider", data.breakdowns.isp],
                ["Network quality", data.breakdowns.network],
                ["Country", data.breakdowns.country],
                ["City", data.breakdowns.city],
                ["Pages (views)", data.breakdowns.page],
                ["Referrers (views)", data.breakdowns.referrer],
              ] as const
            ).map(([title, items]) => (
              <Ranked key={title} title={title} items={items} />
            ))}
          </section>
          <Visitors visitors={data.visitors} />
        </div>
      )}
    </main>
  );
}

function Daily({ daily }: { daily: Summary["daily"] }) {
  const [active, setActive] = useState<number | null>(null);
  const peak = Math.max(1, ...daily.map((item) => item.visitors));
  const shown = active === null ? null : daily[active];
  return (
    <section className="panel">
      <h2>Unique visitors per day</h2>
      <p className="chart-readout" aria-live="polite">
        {shown
          ? `${dayName(shown.day)}: ${number(shown.visitors)} visitors, ${number(shown.visits)} page views`
          : `Peak: ${number(Math.max(0, ...daily.map((item) => item.visitors)))} visitors in a day`}
      </p>
      <div className="columns" onMouseLeave={() => setActive(null)}>
        {daily.map((item, index) => (
          <button
            type="button"
            key={item.day}
            className="column"
            aria-label={`${dayName(item.day)}: ${item.visitors} visitors, ${item.visits} page views`}
            onMouseEnter={() => setActive(index)}
            onFocus={() => setActive(index)}
            onBlur={() => setActive(null)}
            onClick={() => setActive(index)}
          >
            <span style={{ height: `${(item.visitors / peak) * 100}%` }} />
          </button>
        ))}
      </div>
      <div className="axis">
        <span>{dayName(daily[0].day)}</span>
        {daily.length > 1 && (
          <span>{dayName(daily[daily.length - 1].day)}</span>
        )}
      </div>
      <details>
        <summary>View as table</summary>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Day</th>
                <th>Visitors</th>
                <th>Page views</th>
              </tr>
            </thead>
            <tbody>
              {[...daily].reverse().map((item) => (
                <tr key={item.day}>
                  <td>{dayName(item.day)}</td>
                  <td>{number(item.visitors)}</td>
                  <td>{number(item.visits)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

function Ranked({ title, items }: { title: string; items: Count[] }) {
  const peak = Math.max(1, ...items.map((item) => item.count));
  return (
    <div className="panel ranked">
      <h3>{title}</h3>
      {!items.length && <p className="insights-note">No data yet.</p>}
      <ul>
        {items.map((item) => (
          <li key={item.label} title={`${item.label}: ${item.count}`}>
            <div>
              <span>{item.label}</span>
              <strong>{number(item.count)}</strong>
            </div>
            <i style={{ width: `${(item.count / peak) * 100}%` }} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Visitors({ visitors }: { visitors: Visitor[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="panel">
      <h2>Recent visitors</h2>
      {!visitors.length ? (
        <p className="insights-note">No visits recorded in this range.</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Last seen</th>
                <th>User</th>
                <th>Device</th>
                <th>System / browser</th>
                <th>IP address</th>
                <th>Location / provider</th>
                <th>Views</th>
                <th>
                  <span className="sr-only">Details</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visitors.map((v) => (
                <Fragment key={v.visitorId}>
                  <tr>
                    <td>{when(v.lastSeen)}</td>
                    <td>{v.account?.phone ?? "Not signed in"}</td>
                    <td>
                      {v.deviceType}
                      <small>
                        {[v.deviceBrand, v.deviceModel]
                          .filter(Boolean)
                          .join(" ") || "Model not shared"}
                      </small>
                    </td>
                    <td>
                      {v.os}
                      <small>{v.browser}</small>
                    </td>
                    <td>{v.ip ?? "Unknown"}</td>
                    <td>
                      {[v.city, v.region, v.country]
                        .filter(Boolean)
                        .join(", ") || "Unknown"}
                      <small>{v.isp ?? "Provider unknown"}</small>
                    </td>
                    <td>{v.visits}</td>
                    <td>
                      <button
                        className="text-button"
                        aria-expanded={open === v.visitorId}
                        onClick={() =>
                          setOpen(open === v.visitorId ? null : v.visitorId)
                        }
                      >
                        {open === v.visitorId ? "Hide" : "Details"}
                      </button>
                    </td>
                  </tr>
                  {open === v.visitorId && (
                    <tr>
                      <td colSpan={8}>
                        <Details visitor={v} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Details({ visitor: v }: { visitor: Visitor }) {
  const d = v.details;
  const c = d.connection;
  const rows: [string, string | number | null | undefined][] = [
    ["Visitor ID", v.visitorId],
    ["Account ID", v.userId],
    ["Account created", v.account && when(v.account.joined)],
    ["Bookings", v.account?.bookings],
    ["Saved addresses", v.account?.addresses],
    ["First seen in range", when(v.firstSeen)],
    ["Pages visited", v.pages.join(", ")],
    ["Referrer", v.referrer],
    ["Connection type", c?.type],
    ["Effective speed class", c?.effectiveType],
    ["Estimated downlink", c?.downlinkMbps && `${c.downlinkMbps} Mbps`],
    ["Round-trip time", c?.rttMs !== undefined ? `${c.rttMs} ms` : null],
    [
      "Data saver",
      c?.saveData === undefined ? null : c.saveData ? "On" : "Off",
    ],
    [
      "Screen",
      d.screen &&
        `${d.screen.width}×${d.screen.height} @${d.screen.pixelRatio}x`,
    ],
    ["Window", d.viewport && `${d.viewport.width}×${d.viewport.height}`],
    ["CPU threads", d.cores],
    ["Memory (approx.)", d.memoryGb && `${d.memoryGb} GB`],
    ["Touch points", d.touchPoints],
    [
      "Platform",
      [d.platform, d.platformVersion, d.architecture].filter(Boolean).join(" "),
    ],
    ["Languages", d.languages?.join(", ")],
    ["Time zone", d.timezone],
    ["Colour scheme", d.colorScheme],
    ["User agent", v.userAgent],
  ];
  return (
    <dl className="details">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>
            {value === null || value === undefined || value === ""
              ? "Not shared"
              : value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
