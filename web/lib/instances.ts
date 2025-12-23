import fs from "fs";
import path from "path";
import crypto from "crypto";

export type InstanceConfig = {
  id: string;
  name: string;
  host: string;
  port: number;
  user: string;
  password: string;
  sslmode: string;
  authDb: string;
  quilrDb: string;
};

export type InstanceSummary = Omit<InstanceConfig, "password">;

const INSTANCES_PATH = path.join(process.cwd(), "..", "state", "instances.json");

function loadInstances(): InstanceConfig[] {
  if (!fs.existsSync(INSTANCES_PATH)) {
    return [];
  }
  const raw = fs.readFileSync(INSTANCES_PATH, "utf8");
  const data = JSON.parse(raw);
  if (!Array.isArray(data)) {
    return [];
  }
  return data as InstanceConfig[];
}

function saveInstances(instances: InstanceConfig[]): void {
  fs.mkdirSync(path.dirname(INSTANCES_PATH), { recursive: true });
  fs.writeFileSync(INSTANCES_PATH, JSON.stringify(instances, null, 2));
}

export function listInstances(): InstanceConfig[] {
  return loadInstances();
}

export function listInstanceSummaries(): InstanceSummary[] {
  return loadInstances().map(({ password, ...rest }) => rest);
}

export function getInstance(id: string): InstanceConfig | undefined {
  return loadInstances().find((instance) => instance.id === id);
}

export function addInstance(input: Omit<InstanceConfig, "id">): InstanceSummary {
  const instances = loadInstances();
  const instance: InstanceConfig = {
    id: crypto.randomUUID(),
    ...input
  };
  instances.push(instance);
  saveInstances(instances);
  const { password, ...summary } = instance;
  return summary;
}
