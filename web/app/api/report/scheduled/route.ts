import fs from "fs";
import path from "path";
import { loadScheduleConfig } from "../../../../lib/schedule";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function resolveReportPath(filename?: string | null): string {
  const schedule = loadScheduleConfig();
  const repoRoot = path.join(process.cwd(), "..");
  const stateDir = path.isAbsolute(schedule.state_dir)
    ? schedule.state_dir
    : path.join(repoRoot, schedule.state_dir);
  if (filename) {
    if (filename.includes("..") || path.isAbsolute(filename)) {
      throw new Error("Invalid report filename");
    }
    const resolved = path.resolve(stateDir, filename);
    if (!resolved.startsWith(path.resolve(stateDir))) {
      throw new Error("Invalid report filename");
    }
    return resolved;
  }
  if (path.isAbsolute(schedule.report_filename)) {
    return schedule.report_filename;
  }
  return path.join(stateDir, schedule.report_filename);
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const fileParam = url.searchParams.get("file");
    const reportPath = resolveReportPath(fileParam);
    if (!fs.existsSync(reportPath)) {
      return new Response(
        JSON.stringify({ error: `Scheduled report not found at ${reportPath}` }),
        { status: 404, headers: { "content-type": "application/json" } }
      );
    }
    const raw = fs.readFileSync(reportPath, "utf8");
    const data = JSON.parse(raw);
    if (!data || !Array.isArray(data.tenants) || !data.totals) {
      return new Response(
        JSON.stringify({
          error: "Scheduled report format is outdated. Re-run the scheduler to regenerate the report."
        }),
        { status: 400, headers: { "content-type": "application/json" } }
      );
    }
    return Response.json(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { "content-type": "application/json" }
    });
  }
}
