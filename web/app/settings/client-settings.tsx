"use client";

import { useEffect, useState } from "react";
import type { ChangeEvent, FormEvent } from "react";

type InstanceSummary = {
  id: string;
  name: string;
  host?: string;
  port?: number;
  authDb?: string;
  quilrDb?: string;
  sslmode?: string;
  user?: string;
};

type FormState = {
  name: string;
  host: string;
  port: string;
  user: string;
  password: string;
  sslmode: string;
  authDb: string;
  quilrDb: string;
};

type ScheduleState = {
  enabled: boolean;
  interval_minutes: string;
  state_dir: string;
  report_filename: string;
  webhook_enabled: boolean;
  webhook_type: string;
  webhook_url: string;
  webhook_attach_report: boolean;
  webhook_slack_token: string;
  webhook_slack_channel: string;
};

type ReportSummary = {
  name: string;
  generated_at: string | null;
  totals: { tenants: number; controls: number; issues: number } | null;
  size: number;
  modified_at: string;
  is_latest: boolean;
};

const defaultForm: FormState = {
  name: "",
  host: "",
  port: "5432",
  user: "",
  password: "",
  sslmode: "require",
  authDb: "quilr_auth",
  quilrDb: "quilr"
};

const defaultSchedule: ScheduleState = {
  enabled: false,
  interval_minutes: "60",
  state_dir: "state",
  report_filename: "report-latest.json",
  webhook_enabled: false,
  webhook_type: "slack",
  webhook_url: "",
  webhook_attach_report: false,
  webhook_slack_token: "",
  webhook_slack_channel: ""
};

export default function ClientSettings() {
  const [instances, setInstances] = useState<InstanceSummary[]>([]);
  const [form, setForm] = useState<FormState>(defaultForm);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [schedule, setSchedule] = useState<ScheduleState>(defaultSchedule);
  const [scheduleMessage, setScheduleMessage] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduleRunMessage, setScheduleRunMessage] = useState<string | null>(null);
  const [scheduleRunError, setScheduleRunError] = useState<string | null>(null);
  const [scheduleRunning, setScheduleRunning] = useState(false);
  const [reportHistory, setReportHistory] = useState<ReportSummary[]>([]);
  const [reportHistoryError, setReportHistoryError] = useState<string | null>(null);
  const [reportHistoryLoading, setReportHistoryLoading] = useState(false);

  const loadInstances = () => {
    fetch("/api/instances")
      .then((res) => res.json())
      .then((data) => {
        const list = Array.isArray(data.instances) ? data.instances : [];
        setInstances(list);
      })
      .catch(() => setInstances([]));
  };

  const loadSchedule = () => {
    fetch("/api/schedule")
      .then((res) => res.json())
      .then((data) => {
        const config = data.schedule;
        if (!config) {
          setSchedule(defaultSchedule);
          return;
        }
        const webhook = config.webhook || {};
        const webhookType =
          typeof webhook.type === "string" && webhook.type.trim()
            ? webhook.type.trim().toLowerCase()
            : defaultSchedule.webhook_type;
        setSchedule({
          enabled: Boolean(config.enabled),
          interval_minutes: String(config.interval_minutes ?? defaultSchedule.interval_minutes),
          state_dir: config.state_dir ?? defaultSchedule.state_dir,
          report_filename: config.report_filename ?? defaultSchedule.report_filename,
          webhook_enabled: Boolean(webhook.enabled),
          webhook_type: webhookType,
          webhook_url: webhook.url ?? defaultSchedule.webhook_url,
          webhook_attach_report: Boolean(webhook.attach_report),
          webhook_slack_token: webhook.slack_token ?? defaultSchedule.webhook_slack_token,
          webhook_slack_channel: webhook.slack_channel ?? defaultSchedule.webhook_slack_channel
        });
      })
      .catch(() => setSchedule(defaultSchedule));
  };

  const loadReportHistory = () => {
    setReportHistoryLoading(true);
    setReportHistoryError(null);
    fetch("/api/report/history")
      .then((res) => res.json())
      .then((data) => {
        const list = Array.isArray(data.reports) ? data.reports : [];
        setReportHistory(list);
      })
      .catch((err) => {
        setReportHistoryError(err instanceof Error ? err.message : "Unable to load report history");
      })
      .finally(() => setReportHistoryLoading(false));
  };

  useEffect(() => {
    loadInstances();
    loadSchedule();
    loadReportHistory();
  }, []);

  const handleChange =
    (key: keyof FormState) =>
    (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      setForm((prev) => ({
        ...prev,
        [key]: event.target.value
      }));
    };

  const handleScheduleChange =
    (key: keyof ScheduleState) =>
    (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      if (key === "enabled" || key === "webhook_enabled" || key === "webhook_attach_report") {
        const target = event.target as HTMLInputElement;
        setSchedule((prev) => ({
          ...prev,
          [key]: target.checked
        }));
        return;
      }
      setSchedule((prev) => ({
        ...prev,
        [key]: event.target.value
      }));
    };

  useEffect(() => {
    if (schedule.webhook_type !== "slack" && schedule.webhook_attach_report) {
      setSchedule((prev) => ({
        ...prev,
        webhook_attach_report: false
      }));
    }
  }, [schedule.webhook_type, schedule.webhook_attach_report]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage(null);
    setError(null);

    try {
      const response = await fetch("/api/instances", {
        method: "POST",
        headers: {
          "content-type": "application/json"
        },
        body: JSON.stringify({
          name: form.name,
          host: form.host,
          port: Number(form.port),
          user: form.user,
          password: form.password,
          sslmode: form.sslmode,
          authDb: form.authDb,
          quilrDb: form.quilrDb
        })
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Unable to save instance");
      }
      setForm((prev) => ({ ...prev, name: "", host: "", user: "", password: "" }));
      setMessage("Instance saved.");
      loadInstances();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save instance");
    }
  };

  const handleScheduleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setScheduleMessage(null);
    setScheduleError(null);
    setScheduleRunMessage(null);
    setScheduleRunError(null);

    await saveScheduleConfig(false);
  };

  const saveScheduleConfig = async (silent: boolean): Promise<boolean> => {
    try {
      const response = await fetch("/api/schedule", {
        method: "POST",
        headers: {
          "content-type": "application/json"
        },
        body: JSON.stringify({
          enabled: schedule.enabled,
          interval_minutes: Number(schedule.interval_minutes),
          webhook: {
            enabled: schedule.webhook_enabled,
            type: schedule.webhook_type,
            url: schedule.webhook_url,
            attach_report: schedule.webhook_attach_report,
            slack_token: schedule.webhook_slack_token,
            slack_channel: schedule.webhook_slack_channel
          }
        })
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Unable to save schedule");
      }
      const config = data.schedule;
      if (config) {
        const savedWebhookType =
          typeof config.webhook?.type === "string" && config.webhook.type.trim()
            ? config.webhook.type.trim().toLowerCase()
            : schedule.webhook_type;
        setSchedule({
          enabled: Boolean(config.enabled),
          interval_minutes: String(config.interval_minutes ?? schedule.interval_minutes),
          state_dir: config.state_dir ?? schedule.state_dir,
          report_filename: config.report_filename ?? schedule.report_filename,
          webhook_enabled: Boolean(config.webhook?.enabled),
          webhook_type: savedWebhookType,
          webhook_url: config.webhook?.url ?? schedule.webhook_url,
          webhook_attach_report: Boolean(config.webhook?.attach_report),
          webhook_slack_token: config.webhook?.slack_token ?? schedule.webhook_slack_token,
          webhook_slack_channel: config.webhook?.slack_channel ?? schedule.webhook_slack_channel
        });
      }
      if (!silent) {
        setScheduleMessage("Schedule saved.");
      }
      return true;
    } catch (err) {
      setScheduleError(err instanceof Error ? err.message : "Unable to save schedule");
      return false;
    }
  };

  const handleScheduleRun = async () => {
    setScheduleRunMessage(null);
    setScheduleRunError(null);
    setScheduleMessage(null);
    setScheduleError(null);
    setScheduleRunning(true);
    try {
      const saved = await saveScheduleConfig(true);
      if (!saved) {
        return;
      }
      const response = await fetch("/api/schedule/run", { method: "POST" });
      const data = await response.json();
      if (!response.ok) {
        const details = [data.error, data.stderr, data.stdout].filter(Boolean).join(" ");
        throw new Error(details || "Unable to run scheduled scan");
      }
      const output = [data.stdout, data.stderr].filter(Boolean).join(" ").trim();
      setScheduleRunMessage(output ? `Run completed. ${output}` : "Run completed.");
      loadReportHistory();
    } catch (err) {
      setScheduleRunError(err instanceof Error ? err.message : "Unable to run scheduled scan");
    } finally {
      setScheduleRunning(false);
    }
  };

  const formatDateTime = (value: string | null): string => {
    if (!value) {
      return "-";
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      return value;
    }
    return parsed.toLocaleString();
  };

  return (
    <div className="settings-page">
      <header className="settings-header">
        <div>
          <p className="eyebrow">Settings</p>
          <h1>QUILR | Misconfiguration Settings</h1>
          <p className="lede">
            Add multiple Quilr environments and switch between them from the dashboard.
          </p>
        </div>
        <a className="settings-link" href="/">
          Back to dashboard
        </a>
      </header>

      <section className="settings-card">
        <h2>Add instance</h2>
        <form className="settings-form" onSubmit={handleSubmit}>
          <label className="field">
            <span>Name</span>
            <input value={form.name} onChange={handleChange("name")} placeholder="Quilr Preprod" />
          </label>
          <label className="field">
            <span>Host</span>
            <input value={form.host} onChange={handleChange("host")} placeholder="db.example.com" />
          </label>
          <label className="field">
            <span>Port</span>
            <input value={form.port} onChange={handleChange("port")} />
          </label>
          <label className="field">
            <span>User</span>
            <input value={form.user} onChange={handleChange("user")} placeholder="psqladmin" />
          </label>
          <label className="field">
            <span>Password</span>
            <input type="password" value={form.password} onChange={handleChange("password")} />
          </label>
          <label className="field">
            <span>SSL mode</span>
            <select value={form.sslmode} onChange={handleChange("sslmode")}>
              <option value="require">require</option>
              <option value="prefer">prefer</option>
              <option value="disable">disable</option>
            </select>
          </label>
          <label className="field">
            <span>Auth DB</span>
            <input value={form.authDb} onChange={handleChange("authDb")} />
          </label>
          <label className="field">
            <span>Quilr DB</span>
            <input value={form.quilrDb} onChange={handleChange("quilrDb")} />
          </label>
          <div className="form-actions">
            <button type="submit" className="button">Save instance</button>
          </div>
          {message ? <div className="notice ok">{message}</div> : null}
          {error ? <div className="notice error">{error}</div> : null}
        </form>
      </section>

      <section className="settings-card">
        <h2>Saved instances</h2>
        {instances.length === 0 ? (
          <p className="meta">No saved instances yet.</p>
        ) : (
          <ul className="instance-list">
            {instances.map((instance) => (
              <li key={instance.id}>
                <strong>{instance.name}</strong>
                <span className="meta">
                  {instance.host}:{instance.port} · {instance.authDb} / {instance.quilrDb}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="meta">
          Instances are stored locally in <span className="mono">state/instances.json</span> and are not committed to git.
        </p>
      </section>

      <section className="settings-card">
        <h2>Schedule scans</h2>
        <form className="settings-form" onSubmit={handleScheduleSubmit}>
          <label className="field field-toggle">
            <input
              type="checkbox"
              checked={schedule.enabled}
              onChange={handleScheduleChange("enabled")}
            />
            <span>Enable scheduled report</span>
          </label>
          <label className="field">
            <span>Interval (minutes)</span>
            <input
              type="number"
              min="1"
              value={schedule.interval_minutes}
              onChange={handleScheduleChange("interval_minutes")}
            />
          </label>
          <div className="settings-divider">Webhook notifications</div>
          <label className="field field-toggle">
            <input
              type="checkbox"
              checked={schedule.webhook_enabled}
              onChange={handleScheduleChange("webhook_enabled")}
            />
            <span>Send webhook summary</span>
          </label>
          <label className="field">
            <span>Webhook URL</span>
            <input
              value={schedule.webhook_url}
              onChange={handleScheduleChange("webhook_url")}
              placeholder="https://hooks.slack.com/services/..."
            />
          </label>
          <label className="field">
            <span>Webhook type</span>
            <select value={schedule.webhook_type} onChange={handleScheduleChange("webhook_type")}>
              <option value="slack">slack</option>
              <option value="generic">generic</option>
            </select>
          </label>
          <label className="field field-toggle">
            <input
              type="checkbox"
              checked={schedule.webhook_attach_report}
              onChange={handleScheduleChange("webhook_attach_report")}
              disabled={schedule.webhook_type !== "slack"}
            />
            <span>Attach report file (Slack only)</span>
          </label>
          <label className="field">
            <span>Slack bot token</span>
            <input
              type="password"
              value={schedule.webhook_slack_token}
              onChange={handleScheduleChange("webhook_slack_token")}
              placeholder="xoxb-..."
              disabled={schedule.webhook_type !== "slack"}
            />
          </label>
          <label className="field">
            <span>Slack channel</span>
            <input
              value={schedule.webhook_slack_channel}
              onChange={handleScheduleChange("webhook_slack_channel")}
              placeholder="#alerts or C123456"
              disabled={schedule.webhook_type !== "slack"}
            />
          </label>
          <div className="settings-actions">
            <button type="submit" className="button">Save schedule</button>
            <button
              type="button"
              className="button secondary"
              onClick={handleScheduleRun}
              disabled={scheduleRunning}
            >
              {scheduleRunning ? "Running..." : "Run scheduled scan now"}
            </button>
          </div>
          {scheduleMessage ? <div className="notice ok">{scheduleMessage}</div> : null}
          {scheduleError ? <div className="notice error">{scheduleError}</div> : null}
          {scheduleRunMessage ? (
            <div className="notice ok mono notice-block">{scheduleRunMessage}</div>
          ) : null}
          {scheduleRunError ? (
            <div className="notice error mono notice-block">{scheduleRunError}</div>
          ) : null}
        </form>
        <p className="meta">
          Reports are stored in <span className="mono">{schedule.state_dir}/{schedule.report_filename}</span> (auto-created).
          Run <span className="mono">python3 monitor.py schedule config/schedule.json</span> to start the loop.
        </p>
        <p className="meta">
          Webhook settings are saved in <span className="mono">config/schedule.json</span>; avoid committing secrets.
        </p>
      </section>

      <section className="settings-card">
        <div className="settings-header-row">
          <h2>Scheduled reports</h2>
          <button
            type="button"
            className="button secondary"
            onClick={loadReportHistory}
            disabled={reportHistoryLoading}
          >
            {reportHistoryLoading ? "Refreshing..." : "Refresh"}
          </button>
        </div>
        {reportHistoryError ? <div className="notice error">{reportHistoryError}</div> : null}
        {reportHistory.length === 0 ? (
          <p className="meta">No scheduled reports found yet.</p>
        ) : (
          <div className="reports-table-wrapper">
            <table className="reports-table">
              <thead>
                <tr>
                  <th>Generated</th>
                  <th>Totals</th>
                  <th>File</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {reportHistory.map((report) => (
                  <tr key={report.name}>
                    <td>
                      <div>{formatDateTime(report.generated_at || report.modified_at)}</div>
                      {report.is_latest ? <span className="badge badge--ok">Latest</span> : null}
                    </td>
                    <td>
                      {report.totals
                        ? `${report.totals.tenants} tenants · ${report.totals.controls} controls · ${report.totals.issues} issues`
                        : "Unknown"}
                    </td>
                    <td className="mono">{report.name}</td>
                    <td>
                      <a
                        className="ghost-button ghost-button--tiny"
                        href={`/?report=${encodeURIComponent(report.name)}&source=scheduled`}
                      >
                        Open in dashboard
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
