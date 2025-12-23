import fs from "fs";
import path from "path";

const ENV_KEYS = [
  "PG_HOST",
  "PG_PORT",
  "PG_USER",
  "PG_PASSWORD",
  "PG_SSLMODE",
  "PG_AUTH_DB",
  "PG_QUILR_DB"
];

export function loadEnvFile(): void {
  const candidates = [
    path.join(process.cwd(), ".env"),
    path.join(process.cwd(), "..", ".env")
  ];

  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) {
      continue;
    }
    const contents = fs.readFileSync(candidate, "utf8");
    for (const line of contents.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
        continue;
      }
      const [key, ...rest] = trimmed.split("=");
      const value = rest.join("=");
      if (ENV_KEYS.includes(key) && process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
    break;
  }
}
