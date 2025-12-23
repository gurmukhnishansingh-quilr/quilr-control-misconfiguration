"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Report, TenantReport } from "../lib/report";

const statusLabels: Record<string, string> = {
  active: "Active",
  inactive: "Inactive"
};

function tenantKey(tenant: TenantReport, index: number): string {
  return String(tenant.id ?? tenant.shortcode ?? tenant.name ?? index);
}

function badgeClass(issueCount: number): string {
  if (issueCount === 0) {
    return "badge badge--ok";
  }
  if (issueCount < 3) {
    return "badge badge--warn";
  }
  return "badge badge--critical";
}

function healthStatus(issueCount: number): { label: string; tone: "ok" | "warn" | "critical" } {
  if (issueCount === 0) {
    return { label: "Healthy", tone: "ok" };
  }
  if (issueCount < 3) {
    return { label: "Watch", tone: "warn" };
  }
  return { label: "Critical", tone: "critical" };
}

type InstanceSummary = {
  id: string;
  name: string;
  host?: string;
  port?: number;
  authDb?: string;
  quilrDb?: string;
};

const DEFAULT_INSTANCE_ID = "default";

export default function ClientDashboard({ report }: { report: Report }) {
  const [activeInstance, setActiveInstance] = useState(DEFAULT_INSTANCE_ID);
  const [instances, setInstances] = useState<InstanceSummary[]>([]);
  const [selectedTenantKey, setSelectedTenantKey] = useState<string | null>(null);
  const [selectedControlId, setSelectedControlId] = useState<string | number | null>(null);
  const [filterEnabled, setFilterEnabled] = useState(true);
  const [issueThreshold, setIssueThreshold] = useState(0);
  const [currentReport, setCurrentReport] = useState(report);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [useScheduledReport, setUseScheduledReport] = useState(false);
  const [scheduledFile, setScheduledFile] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"home" | "tenant">("home");
  const [openChecks, setOpenChecks] = useState<Record<string, boolean>>({});
  const [scanStatus, setScanStatus] = useState({ active: false, done: 0, total: 0 });
  const scanRequestRef = useRef(false);
  const scanTimerRef = useRef<number | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const tenants = useMemo(() => {
    const tenantList = Array.isArray(currentReport.tenants) ? currentReport.tenants : [];
    return [...tenantList].sort((a, b) => {
      if (b.issue_count !== a.issue_count) {
        return b.issue_count - a.issue_count;
      }
      return a.name.localeCompare(b.name);
    });
  }, [currentReport.tenants]);
  const totals = currentReport.totals || { tenants: 0, controls: 0, issues: 0 };
  const unknownControls = Array.isArray(currentReport.unknown_controls)
    ? currentReport.unknown_controls
    : [];

  useEffect(() => {
    let isMounted = true;
    fetch("/api/instances")
      .then((res) => res.json())
      .then((data) => {
        if (!isMounted) {
          return;
        }
        const list = Array.isArray(data.instances) ? data.instances : [];
        setInstances(list);
        const stored = window.localStorage.getItem("quilr-monitor-instance");
        const storedSource = window.localStorage.getItem("quilr-monitor-source");
        const storedFile = window.localStorage.getItem("quilr-monitor-scheduled-file");
        if (
          stored &&
          (stored === DEFAULT_INSTANCE_ID || list.some((item: InstanceSummary) => item.id === stored))
        ) {
          setActiveInstance(stored);
        }
        if (storedSource === "scheduled") {
          setUseScheduledReport(true);
        }
        if (storedFile) {
          setScheduledFile(storedFile);
        }
      })
      .catch(() => {
        if (isMounted) {
          setInstances([]);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (activeInstance !== DEFAULT_INSTANCE_ID && useScheduledReport) {
      setUseScheduledReport(false);
      setScheduledFile(null);
    }
  }, [activeInstance, useScheduledReport]);

  useEffect(() => {
    window.localStorage.setItem(
      "quilr-monitor-source",
      useScheduledReport ? "scheduled" : "live"
    );
  }, [useScheduledReport]);

  useEffect(() => {
    if (scheduledFile) {
      window.localStorage.setItem("quilr-monitor-scheduled-file", scheduledFile);
    } else {
      window.localStorage.removeItem("quilr-monitor-scheduled-file");
    }
  }, [scheduledFile]);

  useEffect(() => {
    if (useScheduledReport) {
      scanRequestRef.current = false;
      setScanStatus({ active: false, done: 0, total: 0 });
    }
  }, [useScheduledReport]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const file = params.get("report");
      const source = params.get("source");
      if (source === "scheduled") {
        setUseScheduledReport(true);
        setScheduledFile(file || null);
      } else if (source === "live") {
        setUseScheduledReport(false);
        setScheduledFile(null);
      }
      if (params.has("report") || params.has("source")) {
        window.history.replaceState({}, "", window.location.pathname);
      }
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    setLoading(true);
    setError(null);
    const url =
      useScheduledReport
        ? scheduledFile
          ? `/api/report/scheduled?file=${encodeURIComponent(scheduledFile)}`
          : "/api/report/scheduled"
        : activeInstance === DEFAULT_INSTANCE_ID
          ? "/api/report"
          : `/api/report?instance=${encodeURIComponent(activeInstance)}`;
    fetch(url, { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (!isMounted) {
          return;
        }
        if (data.error) {
          throw new Error(data.error);
        }
        setCurrentReport(data);
        setSelectedControlId(null);
        if (scanRequestRef.current) {
          const updatedTenants: TenantReport[] = data.tenants || [];
          const match =
            updatedTenants.find((tenant, index) => tenantKey(tenant, index) === selectedTenantKey) ||
            updatedTenants[0];
          const totalChecks = match
            ? match.controls.reduce((sum, control) => sum + (control.total_checks || 0), 0)
            : 0;
          setScanStatus({ active: false, done: totalChecks, total: totalChecks });
          scanRequestRef.current = false;
        }
      })
      .catch((err: Error) => {
        if (isMounted) {
          setError(err.message);
        }
      })
      .finally(() => {
        if (isMounted) {
          setLoading(false);
        }
      });

    window.localStorage.setItem("quilr-monitor-instance", activeInstance);

    return () => {
      isMounted = false;
    };
  }, [activeInstance, refreshTick, useScheduledReport]);

  const selectedTenant = useMemo(() => {
    if (tenants.length === 0) {
      return null;
    }
    const match = tenants.find((tenant, index) => tenantKey(tenant, index) === selectedTenantKey);
    return match || tenants[0];
  }, [tenants, selectedTenantKey]);

  const selectedTenantTotalChecks = useMemo(() => {
    if (!selectedTenant) {
      return 0;
    }
    return selectedTenant.controls.reduce((sum, control) => sum + (control.total_checks || 0), 0);
  }, [selectedTenant]);

  useEffect(() => {
    if (tenants.length === 0) {
      setSelectedTenantKey(null);
      return;
    }
    const exists = tenants.some((tenant, index) => tenantKey(tenant, index) === selectedTenantKey);
    if (!exists) {
      setSelectedTenantKey(tenantKey(tenants[0], 0));
    }
  }, [tenants, selectedTenantKey]);

  useEffect(() => {
    setSelectedControlId(null);
    setOpenChecks({});
  }, [selectedTenantKey]);

  useEffect(() => {
    if (!scanStatus.active || scanStatus.total <= 0) {
      if (scanTimerRef.current) {
        window.clearInterval(scanTimerRef.current);
        scanTimerRef.current = null;
      }
      return;
    }
    if (scanTimerRef.current) {
      window.clearInterval(scanTimerRef.current);
    }
    scanTimerRef.current = window.setInterval(() => {
      setScanStatus((prev) => {
        if (!prev.active || prev.total <= 0) {
          return prev;
        }
        const step = Math.max(1, Math.ceil(prev.total / 24));
        const nextDone = Math.min(prev.done + step, Math.max(prev.total - 1, 0));
        return { ...prev, done: nextDone };
      });
    }, 250);
    return () => {
      if (scanTimerRef.current) {
        window.clearInterval(scanTimerRef.current);
        scanTimerRef.current = null;
      }
    };
  }, [scanStatus.active, scanStatus.total]);

  useEffect(() => {
    setOpenChecks({});
  }, [selectedControlId]);

  const selectedControl = useMemo(() => {
    if (!selectedTenant) {
      return null;
    }
    return selectedTenant.controls.find((control) => control.id === selectedControlId) || null;
  }, [selectedTenant, selectedControlId]);

  const sortedChecks = useMemo(() => {
    if (!selectedControl) {
      return [];
    }
    return [...selectedControl.checks].sort((a, b) => Number(a.passed) - Number(b.passed));
  }, [selectedControl]);

  const toggleCheck = (key: string) => {
    setOpenChecks((prev) => ({
      ...prev,
      [key]: !prev[key]
    }));
  };

  const handleScan = () => {
    if (useScheduledReport) {
      setRefreshTick((tick) => tick + 1);
      return;
    }
    scanRequestRef.current = true;
    setScanStatus({ active: true, done: 0, total: selectedTenantTotalChecks });
    setRefreshTick((tick) => tick + 1);
  };

  const handleSourceToggle = (checked: boolean) => {
    setUseScheduledReport(checked);
    if (!checked) {
      setScheduledFile(null);
    }
  };

  const scheduleDisabled = activeInstance !== DEFAULT_INSTANCE_ID;
  const scanLabel = useScheduledReport ? "Reload report" : "Scan customer";
  const reportSourceLabel = useScheduledReport
    ? scheduledFile
      ? `Scheduled file · ${scheduledFile}`
      : "Scheduled file"
    : "Live DB";

  const filteredControls = useMemo(() => {
    if (!selectedTenant) {
      return [];
    }
    if (!filterEnabled) {
      return selectedTenant.controls;
    }
    return selectedTenant.controls.filter((control) => (control.failed_checks || 0) > issueThreshold);
  }, [selectedTenant, filterEnabled, issueThreshold]);

  useEffect(() => {
    if (!filterEnabled || !selectedTenant || selectedControlId === null) {
      return;
    }
    const control = selectedTenant.controls.find((item) => item.id === selectedControlId);
    if (!control || (control.failed_checks || 0) <= issueThreshold) {
      setSelectedControlId(null);
    }
  }, [filterEnabled, selectedTenant, selectedControlId, issueThreshold]);

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar-header">
          <div className="brand">
            <img src="/brand-icon.png" alt="QUILR logo" className="brand-icon" />
            <div>
              <h1>QUILR | Misconfiguration</h1>
            </div>
          </div>
          <p className="lede">
            Read-only visibility into execution control drift and policy violations.
          </p>
        </div>
        <div className="settings">
          <label className="field">
            <span>Instance</span>
            <select
              value={activeInstance}
              onChange={(event) => setActiveInstance(event.target.value)}
            >
              <option value={DEFAULT_INSTANCE_ID}>Default (.env)</option>
              {instances.map((instance) => (
                <option key={instance.id} value={instance.id}>
                  {instance.name}
                </option>
              ))}
            </select>
          </label>
          <label className={`toggle ${scheduleDisabled ? "is-disabled" : ""}`}>
            <input
              type="checkbox"
              checked={useScheduledReport}
              onChange={(event) => handleSourceToggle(event.target.checked)}
              disabled={scheduleDisabled}
            />
            <span>Use scheduled report</span>
          </label>
          <a className="settings-link" href="/settings">
            <i className="fa-solid fa-gear" />
            Settings
          </a>
          <span className="settings-hint">Source: {reportSourceLabel}</span>
          {scheduleDisabled ? (
            <span className="settings-hint">Scheduled reports use the default instance.</span>
          ) : null}
          <span className="settings-hint">Manage instances and schedules</span>
        </div>
        <div className="summary">
          <div className="summary-card">
            <span>Tenants</span>
            <strong>{totals.tenants}</strong>
          </div>
          <div className="summary-card">
            <span>Controls</span>
            <strong>{totals.controls}</strong>
          </div>
          <div className="summary-card">
            <span>Issues</span>
            <strong>{totals.issues}</strong>
          </div>
        </div>
        <div className="nav">
          <button
            type="button"
            className={`nav-button ${viewMode === "home" ? "is-active" : ""}`}
            onClick={() => {
              setViewMode("home");
              setSelectedControlId(null);
            }}
          >
            <i className="fa-solid fa-house" />
            Home
          </button>
        </div>
        <div className="tenant-list">
          {tenants.map((tenant, index) => {
            const key = tenantKey(tenant, index);
            return (
              <button
                key={key}
                type="button"
                className={`tenant-button ${viewMode === "tenant" && key === selectedTenantKey ? "is-active" : ""}`}
                onClick={() => {
                  setSelectedTenantKey(key);
                  setSelectedControlId(null);
                  setViewMode("tenant");
                }}
              >
                <div className="tenant-info" title={tenant.name}>
                  <div className="tenant-title">{tenant.name}</div>
                  <div className="tenant-meta">
                    {tenant.shortcode || "-"} · {tenant.control_count} controls
                  </div>
                </div>
                <span className={badgeClass(tenant.issue_count)}>{tenant.issue_count}</span>
              </button>
            );
          })}
        </div>
        <div className="timestamp">Last refresh: {currentReport.generated_at}</div>
      </aside>

      <main className="main">
        {loading ? (
          <div className="loading-bar" role="status" aria-live="polite">
            <span className="loading-bar-fill" />
          </div>
        ) : null}
        {error ? <section className="empty">Error: {error}</section> : null}
        {unknownControls.length > 0 ? (
          <section className="panel fade-up">
            <h2>Controls with unknown tenant mapping</h2>
            <ul className="unknown">
              {unknownControls.map((control) => (
                <li key={`${control.id}-${control.slug}`}>
                  <span className="mono">{control.id}</span> · {control.slug || "-"} · tenant {control.tenant || "-"}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {viewMode === "home" ? (
          <section className="home fade-up">
            <header className="detail-header">
              <div>
                <h2>Customer health</h2>
                <p className="meta">Overview of misconfiguration status across all customers.</p>
              </div>
            </header>
            {tenants.length === 0 ? (
              <div className="empty">No tenants found.</div>
            ) : (
              <div className="home-grid">
                {tenants.map((tenant, index) => {
                  const key = tenantKey(tenant, index);
                  const status = healthStatus(tenant.issue_count);
                  return (
                    <button
                      key={key}
                      type="button"
                      className="home-card"
                      onClick={() => {
                        setSelectedTenantKey(key);
                        setSelectedControlId(null);
                        setViewMode("tenant");
                      }}
                    >
                      <div className="home-card-header">
                        <div>
                          <div className="home-title">{tenant.name}</div>
                          <div className="home-meta">
                            {tenant.shortcode || "-"} · {tenant.control_count} controls
                          </div>
                        </div>
                        <span className={badgeClass(tenant.issue_count)}>
                          {tenant.issue_count}
                        </span>
                      </div>
                      <div className="home-status">
                        <span className={`status-pill ${status.tone}`}>{status.label}</span>
                        <span className="home-sub" title={tenant.subscriberId || "-"}>
                          Subscriber {tenant.subscriberId || "-"}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        ) : !selectedTenant ? (
          <section className="empty">No tenants found.</section>
        ) : (
          <section className="detail fade-up">
            <header className="detail-header">
              <div>
                <h2>{selectedTenant.name}</h2>
                <p className="meta">
                  Shortcode {selectedTenant.shortcode || "-"} · Status {statusLabels[selectedTenant.status ?? ""] || selectedTenant.status || "-"} · Tenant {selectedTenant.id || "-"} · Subscriber {selectedTenant.subscriberId || "-"}
                </p>
              </div>
              <div className="detail-actions">
                <div className={badgeClass(selectedTenant.issue_count)}>
                  {selectedTenant.issue_count} issue(s)
                </div>
                <button
                  type="button"
                  className="action-button"
                  onClick={handleScan}
                  disabled={loading}
                >
                  {loading ? "Loading..." : scanLabel}
                </button>
                <a className="action-link" href="/settings">
                  <i className="fa-solid fa-gear" />
                  Settings
                </a>
              </div>
              {scanStatus.active ? (
                <div className="scan-progress">
                  <div className="scan-bar">
                    <span
                      className="scan-bar-fill"
                      style={{
                        width: scanStatus.total
                          ? `${Math.min((scanStatus.done / scanStatus.total) * 100, 100)}%`
                          : "0%"
                      }}
                    />
                  </div>
                  <div className="scan-meta">
                    Checks: {scanStatus.done} / {scanStatus.total} · {Math.max(scanStatus.total - scanStatus.done, 0)} left
                  </div>
                </div>
              ) : null}
            </header>

            <div className="controls">
              {selectedTenant.controls.length === 0 ? (
                <div className="control">No execution controls for this tenant.</div>
              ) : (
                <div className={`detail-grid ${selectedControl ? "has-issues" : ""}`}>
                  <div className="table-card">
                    <div className="table-toolbar">
                      <label className="toggle">
                        <input
                          type="checkbox"
                          checked={filterEnabled}
                          onChange={(event) => setFilterEnabled(event.target.checked)}
                        />
                        <span>Filter: issues &gt;</span>
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={issueThreshold}
                        onChange={(event) => {
                          const next = Number(event.target.value);
                          setIssueThreshold(Number.isNaN(next) ? 0 : next);
                        }}
                        disabled={!filterEnabled}
                      />
                      <span className="meta">
                        Showing {filteredControls.length} of {selectedTenant.controls.length}
                      </span>
                    </div>
                    <table className="controls-table">
                      <thead>
                        <tr>
                          <th>Control name</th>
                          <th>Current version</th>
                          <th>Mode</th>
                          <th>Misconfigurations (failed/total)</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredControls.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="empty-cell">
                              No controls match the filter.
                            </td>
                          </tr>
                        ) : (
                          filteredControls.map((control) => (
                            <tr
                              key={`${control.id}-${control.slug}`}
                              className={control.id === selectedControlId ? "is-selected" : ""}
                            >
                              <td>{control.name || control.slug || "-"}</td>
                              <td>{control.version || "-"}</td>
                              <td>{control.mode || "-"}</td>
                              <td>
                                <span className={badgeClass(control.failed_checks)}>
                                  {control.failed_checks} / {control.total_checks}
                                </span>
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="ghost-button"
                                  onClick={() => setSelectedControlId(control.id ?? null)}
                                >
                                  View issues
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  {selectedControl ? (
                    <aside className="issues-panel">
                      <div className="issues-header">
                        <h3>Checks</h3>
                        <button
                          type="button"
                          className="icon-button"
                          onClick={() => setSelectedControlId(null)}
                          aria-label="Close issues panel"
                        >
                          ×
                        </button>
                      </div>
                      <div className="meta">
                        {selectedControl.name || selectedControl.slug || "-"} · v{selectedControl.version || "-"} · {selectedControl.mode || "-"}
                      </div>
                      <div className="meta">
                        Checks: {selectedControl.failed_checks} failed / {selectedControl.total_checks} total
                      </div>
                      {sortedChecks.length === 0 ? (
                        <div className="meta">No checks configured for this control.</div>
                      ) : (
                        <ul className="check-list">
                          {sortedChecks.map((check, index) => {
                            const checkKey = `${selectedControl.id ?? "control"}-${check.rule}-${index}`;
                            const hasDetails = !check.passed && (check.detail || check.detail_data);
                            return (
                              <li
                                key={checkKey}
                                className={`check-row ${check.passed ? "is-pass" : "is-fail"}`}
                              >
                                <span
                                  className={`status-icon${check.passed ? " status-icon--ok" : " status-icon--fail"}`}
                                  aria-hidden="true"
                                >
                                  <i className={`fa-solid ${check.passed ? "fa-check" : "fa-xmark"}`} />
                                </span>
                                <div>
                                  <div className="check-meta">
                                    <span className="rule-tag">{check.rule}</span>
                                  </div>
                                  <div className="check-title">{check.message}</div>
                                  {hasDetails ? (
                                    <button
                                      type="button"
                                      className="ghost-button ghost-button--tiny"
                                      onClick={() => toggleCheck(checkKey)}
                                    >
                                      {openChecks[checkKey] ? "Hide details" : "Details"}
                                    </button>
                                  ) : null}
                                  {hasDetails && openChecks[checkKey] ? (
                                    <div className="check-detail-block">
                                      {check.detail ? <div>{check.detail}</div> : null}
                                      {check.detail_data ? <pre>{check.detail_data}</pre> : null}
                                    </div>
                                  ) : null}
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </aside>
                  ) : null}
                </div>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
