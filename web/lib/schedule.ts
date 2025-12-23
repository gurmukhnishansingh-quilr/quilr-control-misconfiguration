import fs from "fs";
import path from "path";

export type ScheduleConfig = {
  enabled: boolean;
  interval_minutes: number;
  state_dir: string;
  report_filename: string;
  webhook: {
    enabled: boolean;
    type: string;
    url: string;
    attach_report: boolean;
    slack_token: string;
    slack_channel: string;
  };
};

const DEFAULT_SCHEDULE: ScheduleConfig = {
  enabled: false,
  interval_minutes: 60,
  state_dir: "state",
  report_filename: "report-latest.json",
  webhook: {
    enabled: false,
    type: "slack",
    url: "",
    attach_report: false,
    slack_token: "",
    slack_channel: ""
  }
};

const SCHEDULE_PATH = path.join(process.cwd(), "..", "config", "schedule.json");

export function loadScheduleConfig(): ScheduleConfig {
  if (!fs.existsSync(SCHEDULE_PATH)) {
    return { ...DEFAULT_SCHEDULE };
  }
  try {
    const raw = fs.readFileSync(SCHEDULE_PATH, "utf8");
    const data = JSON.parse(raw);
    const interval = Number(data.interval_minutes);
    const webhook = data.webhook || {};
    return {
      enabled: Boolean(data.enabled),
      interval_minutes: Number.isFinite(interval) && interval > 0 ? Math.floor(interval) : DEFAULT_SCHEDULE.interval_minutes,
      state_dir: typeof data.state_dir === "string" && data.state_dir.trim() ? data.state_dir.trim() : DEFAULT_SCHEDULE.state_dir,
      report_filename:
        typeof data.report_filename === "string" && data.report_filename.trim()
          ? data.report_filename.trim()
          : DEFAULT_SCHEDULE.report_filename,
      webhook: {
        enabled: Boolean(webhook.enabled),
        type:
          typeof webhook.type === "string" && webhook.type.trim()
            ? webhook.type.trim().toLowerCase()
            : "slack",
        url: typeof webhook.url === "string" ? webhook.url.trim() : "",
        attach_report: Boolean(webhook.attach_report),
        slack_token: typeof webhook.slack_token === "string" ? webhook.slack_token : "",
        slack_channel: typeof webhook.slack_channel === "string" ? webhook.slack_channel : ""
      }
    };
  } catch {
    return { ...DEFAULT_SCHEDULE };
  }
}

export function saveScheduleConfig(config: ScheduleConfig): void {
  fs.mkdirSync(path.dirname(SCHEDULE_PATH), { recursive: true });
  fs.writeFileSync(SCHEDULE_PATH, JSON.stringify(config, null, 2));
}
