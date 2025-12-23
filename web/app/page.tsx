import { buildReport } from "../lib/report";
import ClientDashboard from "./client-dashboard";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function Page() {
  const report = await buildReport();
  return <ClientDashboard report={report} />;
}
