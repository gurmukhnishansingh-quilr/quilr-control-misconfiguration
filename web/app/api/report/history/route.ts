import fs from "fs";
import path from "path";
import { loadScheduleConfig } from "../../../../lib/schedule";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type ReportSummary = {
  name: string;
  generated_at: string | null;
  totals: { tenants: number; controls: number; issues: number } | null;
  size: number;
  modified_at: string;
  is_latest: boolean;
};

function resolveStateDir(): { stateDir: string; reportFilename: string } {
  const schedule = loadScheduleConfig();
  const repoRoot = path.join(process.cwd(), "..");
  const stateDir = path.isAbsolute(schedule.state_dir)
    ? schedule.state_dir
    : path.join(repoRoot, schedule.state_dir);
  return { stateDir, reportFilename: schedule.report_filename };
}

function parseReport(filePath: string): { generated_at: string | null; totals: ReportSummary["totals"] | null } {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") {
      return { generated_at: null, totals: null };
    }
    return {
      generated_at: typeof data.generated_at === "string" ? data.generated_at : null,
      totals:
        data.totals && typeof data.totals === "object"
          ? {
              tenants: Number(data.totals.tenants || 0),
              controls: Number(data.totals.controls || 0),
              issues: Number(data.totals.issues || 0)
            }
          : null
    };
  } catch {
    return { generated_at: null, totals: null };
  }
}

export async function GET() {
  try {
    const { stateDir, reportFilename } = resolveStateDir();
    if (!fs.existsSync(stateDir)) {
      return Response.json({ reports: [] });
    }

    const base = path.parse(reportFilename);
    const prefix = `${base.name}-`;
    const ext = base.ext || ".json";

    const entries = fs.readdirSync(stateDir, { withFileTypes: true });
    const files = entries
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .filter((name) => name.endsWith(ext) && name.startsWith(prefix));

    const latestPath = path.join(stateDir, reportFilename);
    if (fs.existsSync(latestPath)) {
      files.push(reportFilename);
    }

    const items = files
      .map((name) => {
        const filePath = path.join(stateDir, name);
        const stat = fs.statSync(filePath);
        return {
          name,
          size: stat.size,
          modified_at: stat.mtime.toISOString(),
          is_latest: name === reportFilename
        };
      })
      .sort((a, b) => b.modified_at.localeCompare(a.modified_at))
      .slice(0, 50);

    const reports: ReportSummary[] = items.map((item) => {
      const filePath = path.join(stateDir, item.name);
      const parsed = parseReport(filePath);
      return {
        name: item.name,
        generated_at: parsed.generated_at,
        totals: parsed.totals,
        size: item.size,
        modified_at: item.modified_at,
        is_latest: item.is_latest
      };
    });

    return Response.json({ reports });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { "content-type": "application/json" }
    });
  }
}
