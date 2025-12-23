import { loadScheduleConfig, saveScheduleConfig } from "../../../lib/schedule";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  return Response.json({ schedule: loadScheduleConfig() });
}

export async function POST(request: Request) {
  try {
    const data = await request.json();
    const enabled = Boolean(data.enabled);
    const interval = Number(data.interval_minutes ?? data.intervalMinutes);
    const webhookInput = data.webhook && typeof data.webhook === "object" ? data.webhook : {};
    const webhookEnabled = Boolean(webhookInput.enabled);
    const webhookTypeRaw =
      typeof webhookInput.type === "string" && webhookInput.type.trim()
        ? webhookInput.type.trim()
        : "slack";
    const webhookType = webhookTypeRaw.toLowerCase();
    const webhookUrl = typeof webhookInput.url === "string" ? webhookInput.url.trim() : "";
    const webhookAttach = Boolean(webhookInput.attach_report);
    const slackToken = typeof webhookInput.slack_token === "string" ? webhookInput.slack_token.trim() : "";
    const slackChannel = typeof webhookInput.slack_channel === "string" ? webhookInput.slack_channel.trim() : "";
    if (!Number.isFinite(interval) || interval < 1) {
      return new Response(JSON.stringify({ error: "interval_minutes must be a number >= 1" }), {
        status: 400,
        headers: { "content-type": "application/json" }
      });
    }

    if (webhookEnabled && !webhookUrl && !(webhookType === "slack" && webhookAttach && slackToken && slackChannel)) {
      return new Response(JSON.stringify({ error: "webhook.url is required when webhook is enabled" }), {
        status: 400,
        headers: { "content-type": "application/json" }
      });
    }

    if (webhookAttach && webhookType !== "slack") {
      return new Response(JSON.stringify({ error: "attach_report is only supported for Slack webhooks" }), {
        status: 400,
        headers: { "content-type": "application/json" }
      });
    }

    if (webhookAttach && webhookType === "slack" && (!slackToken || !slackChannel)) {
      return new Response(
        JSON.stringify({ error: "slack_token and slack_channel are required to attach a report" }),
        { status: 400, headers: { "content-type": "application/json" } }
      );
    }

    const current = loadScheduleConfig();

    const schedule = {
      enabled,
      interval_minutes: Math.floor(interval),
      state_dir: current.state_dir,
      report_filename: current.report_filename,
      webhook: {
        enabled: webhookEnabled,
        type: webhookType,
        url: webhookUrl,
        attach_report: webhookAttach,
        slack_token: slackToken,
        slack_channel: slackChannel
      }
    };

    saveScheduleConfig(schedule);
    return new Response(JSON.stringify({ schedule }), {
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
