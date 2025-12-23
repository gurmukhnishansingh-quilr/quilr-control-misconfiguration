import { query, getDbConfig } from "./db";
import { buildClassificationIndex, buildTemplateIndex, checkControl } from "./checks";
import { loadRules } from "./rules";
import { getInstance } from "./instances";

export type ControlSummary = {
  id: string | number | null;
  name: string | null;
  slug: string | null;
  version: string | null;
  mode: string | null;
  is_active: boolean | null;
  is_internal: boolean | null;
  failed_checks: number;
  total_checks: number;
  issues: { rule: string; message: string }[];
  checks: { rule: string; message: string; passed: boolean; detail?: string; detail_data?: string }[];
};

export type TenantReport = {
  id: string | null;
  name: string;
  shortcode: string | null;
  status: string | null;
  subscriberId: string | null;
  control_count: number;
  issue_count: number;
  controls: ControlSummary[];
};

export type Report = {
  generated_at: string;
  totals: {
    tenants: number;
    controls: number;
    issues: number;
  };
  tenants: TenantReport[];
  unknown_controls: {
    id: string | number | null;
    slug: string | null;
    version: string | null;
    tenant: string | null;
  }[];
};

function tenantDisplay(tenant: Record<string, any>): string {
  return (
    tenant.name ||
    tenant.shortcode ||
    (tenant.id ? String(tenant.id) : "(unknown)")
  );
}

function buildLookup(rows: Record<string, any>[], fields: string[]): Map<string, Record<string, any>> {
  const lookup = new Map<string, Record<string, any>>();
  rows.forEach((row) => {
    fields.forEach((field) => {
      const value = row[field];
      if (value === null || value === undefined) {
        return;
      }
      const key = String(value);
      if (!lookup.has(key)) {
        lookup.set(key, row);
      }
    });
  });
  return lookup;
}

function resolveConfig(instanceId?: string): { config: ReturnType<typeof getDbConfig>; poolKey?: string } {
  if (!instanceId || instanceId === "default") {
    return { config: getDbConfig() };
  }
  const instance = getInstance(instanceId);
  if (!instance) {
    throw new Error(`Unknown instance: ${instanceId}`);
  }
  return {
    config: {
      host: instance.host,
      port: instance.port,
      user: instance.user,
      password: instance.password,
      sslmode: instance.sslmode || "require",
      authDb: instance.authDb || "quilr_auth",
      quilrDb: instance.quilrDb || "quilr"
    },
    poolKey: instance.id
  };
}

export async function buildReport(instanceId?: string): Promise<Report> {
  const { config, poolKey } = resolveConfig(instanceId);
  const rules = loadRules();

  const [tenants, controls, templates, classifications] = await Promise.all([
    query<Record<string, any>>(config.authDb, "select * from public.tenant", config, poolKey),
    query<Record<string, any>>(config.quilrDb, "select * from public.execution_controls", config, poolKey),
    query<Record<string, any>>(config.quilrDb, "select slug, tenant, subscriber from public.templates", config, poolKey),
    query<Record<string, any>>(config.quilrDb, "select code, attributes from public.classificationrepository", config, poolKey)
  ]);

  const issuesByControl = new Map<string | number | null, { rule: string; message: string }[]>();
  const statsByControl = new Map<string | number | null, { failed: number; total: number }>();
  const checksByControl = new Map<
    string | number | null,
    { rule: string; message: string; passed: boolean; detail?: string; detail_data?: string }[]
  >();

  const templateIndex = buildTemplateIndex(templates);
  const classificationIndex = buildClassificationIndex(classifications);

  controls.forEach((control) => {
    const result = checkControl(
      control,
      tenants,
      rules,
      templates,
      templateIndex,
      classifications,
      classificationIndex
    );
    const key = control.id ?? null;
    const issueList = result.issues.map((issue) => ({ rule: issue.rule, message: issue.message }));
    issuesByControl.set(key, issueList);
    statsByControl.set(key, result.stats);
    checksByControl.set(key, result.checks);
  });

  const tenantLookup = buildLookup(tenants, rules.tenant_match_fields || []);
  const controlsByTenant = new Map<string, Record<string, any>[]>();
  const unknownControls: Record<string, any>[] = [];

  controls.forEach((control) => {
    const tenantValue = control.tenant;
    const key = tenantValue === null || tenantValue === undefined ? null : String(tenantValue);
    if (key && tenantLookup.has(key)) {
      if (!controlsByTenant.has(key)) {
        controlsByTenant.set(key, []);
      }
      controlsByTenant.get(key)?.push(control);
    } else {
      unknownControls.push(control);
    }
  });

  const tenantReports: TenantReport[] = tenants.map((tenant) => {
    const display = tenantDisplay(tenant);
    const keys = (rules.tenant_match_fields || [])
      .map((field) => tenant[field])
      .filter((value) => value !== null && value !== undefined)
      .map((value) => String(value));

    const controlMap = new Map<string | number | null, Record<string, any>>();
    keys.forEach((key) => {
      (controlsByTenant.get(key) || []).forEach((control) => {
        const id = control.id ?? null;
        if (!controlMap.has(id)) {
          controlMap.set(id, control);
        }
      });
    });

    const controlsForTenant: ControlSummary[] = Array.from(controlMap.values()).map((control) => {
      const cid = control.id ?? null;
      const controlIssues = issuesByControl.get(cid) || [];
      const stats = statsByControl.get(cid) || { failed: 0, total: 0 };
      const checks = checksByControl.get(cid) || [];
      return {
        id: cid,
        name: control.name ?? null,
        slug: control.slug ?? null,
        version: control.version ?? null,
        mode: control.mode ?? null,
        is_active: control.is_active ?? null,
        is_internal: control.is_internal ?? null,
        failed_checks: stats.failed,
        total_checks: stats.total,
        issues: controlIssues,
        checks
      };
    });

    const issueCount = controlsForTenant.reduce((total, control) => total + control.failed_checks, 0);

    return {
      id: tenant.id ?? null,
      name: display,
      shortcode: tenant.shortcode ?? null,
      status: tenant.status ?? null,
      subscriberId: tenant.subscriberId ?? null,
      control_count: controlsForTenant.length,
      issue_count: issueCount,
      controls: controlsForTenant
    };
  });

  const totalIssues = tenantReports.reduce((total, tenant) => total + tenant.issue_count, 0);
  const totalControls = tenantReports.reduce((total, tenant) => total + tenant.control_count, 0);

  return {
    generated_at: new Date().toISOString(),
    totals: {
      tenants: tenantReports.length,
      controls: totalControls,
      issues: totalIssues
    },
    tenants: tenantReports.sort((a, b) => {
      if (b.issue_count !== a.issue_count) {
        return b.issue_count - a.issue_count;
      }
      return a.name.localeCompare(b.name);
    }),
    unknown_controls: unknownControls.map((control) => ({
      id: control.id ?? null,
      slug: control.slug ?? null,
      version: control.version ?? null,
      tenant: control.tenant ?? null
    }))
  };
}
