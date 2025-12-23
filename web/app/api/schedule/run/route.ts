import path from "path";
import { spawn } from "child_process";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function trimOutput(value: string, maxLength = 6000): string {
  if (value.length <= maxLength) {
    return value;
  }
  return value.slice(-maxLength);
}

export async function POST() {
  try {
    const cwd = path.join(process.cwd(), "..");
    const args = ["monitor.py", "schedule", "--config", "config/schedule.json", "--once", "--force"];
    const child = spawn("python3", args, { cwd });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (data) => {
      stdout = trimOutput(stdout + data.toString());
    });
    child.stderr.on("data", (data) => {
      stderr = trimOutput(stderr + data.toString());
    });

    const exitCode = await new Promise<number>((resolve, reject) => {
      child.on("error", reject);
      child.on("close", resolve);
    });

    if (exitCode !== 0) {
      return new Response(JSON.stringify({ error: "Schedule run failed", stdout, stderr }), {
        status: 500,
        headers: { "content-type": "application/json" }
      });
    }

    return new Response(JSON.stringify({ ok: true, stdout, stderr }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { "content-type": "application/json" }
    });
  }
}
