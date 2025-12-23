import { Pool } from "pg";
import { loadEnvFile } from "./env";

export type DbConfig = {
  host: string;
  port: number;
  user: string;
  password: string;
  sslmode: string;
  authDb: string;
  quilrDb: string;
};

let cachedConfig: DbConfig | null = null;

export function getDbConfig(): DbConfig {
  if (cachedConfig) {
    return cachedConfig;
  }
  loadEnvFile();
  const host = process.env.PG_HOST;
  const port = Number(process.env.PG_PORT || 5432);
  const user = process.env.PG_USER;
  const password = process.env.PG_PASSWORD;
  const sslmode = process.env.PG_SSLMODE || "require";
  const authDb = process.env.PG_AUTH_DB || "quilr_auth";
  const quilrDb = process.env.PG_QUILR_DB || "quilr";

  const missing = [
    ["PG_HOST", host],
    ["PG_USER", user],
    ["PG_PASSWORD", password]
  ]
    .filter(([, value]) => !value)
    .map(([key]) => key);

  if (missing.length) {
    throw new Error(`Missing required env vars: ${missing.join(", ")}`);
  }

  cachedConfig = {
    host: host as string,
    port,
    user: user as string,
    password: password as string,
    sslmode,
    authDb,
    quilrDb
  };

  return cachedConfig;
}

const pools: Record<string, Pool> = {};

function poolKeyFor(config: DbConfig, dbname: string, poolKey?: string): string {
  if (poolKey) {
    return `${poolKey}:${dbname}`;
  }
  return `${config.host}:${config.port}:${config.user}:${config.password}:${dbname}`;
}

export function getPool(dbname: string, configOverride?: DbConfig, poolKey?: string): Pool {
  const config = configOverride ?? getDbConfig();
  const key = poolKeyFor(config, dbname, poolKey);
  if (pools[key]) {
    return pools[key];
  }
  const pool = new Pool({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: dbname,
    ssl: config.sslmode === "disable" ? false : { rejectUnauthorized: false },
    max: 4,
    options: "-c default_transaction_read_only=on"
  });
  pools[key] = pool;
  return pool;
}

export async function query<T>(
  dbname: string,
  sql: string,
  configOverride?: DbConfig,
  poolKey?: string
): Promise<T[]> {
  const pool = getPool(dbname, configOverride, poolKey);
  const result = await pool.query<T>(sql);
  return result.rows;
}
