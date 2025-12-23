import fs from "fs";
import path from "path";

export type MonitorRules = {
  allowed_modes: string[];
  expected_json_objects: string[];
  expected_json_arrays: string[];
  required_non_empty_fields: string[];
  tenant_match_fields: string[];
  subscriber_match_fields: string[];
};

const DEFAULT_RULES: MonitorRules = {
  allowed_modes: [],
  expected_json_objects: [],
  expected_json_arrays: [],
  required_non_empty_fields: [],
  tenant_match_fields: ["shortcode", "id", "name"],
  subscriber_match_fields: ["subscriberId"]
};

export function loadRules(): MonitorRules {
  const candidate = path.join(process.cwd(), "..", "config", "monitor_rules.json");
  if (!fs.existsSync(candidate)) {
    return DEFAULT_RULES;
  }
  const contents = fs.readFileSync(candidate, "utf8");
  const data = JSON.parse(contents);
  if (!data || typeof data !== "object") {
    return DEFAULT_RULES;
  }
  return {
    ...DEFAULT_RULES,
    ...data
  } as MonitorRules;
}
