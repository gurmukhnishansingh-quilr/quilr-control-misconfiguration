import { addInstance, listInstanceSummaries } from "../../../lib/instances";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  return Response.json({ instances: listInstanceSummaries() });
}

export async function POST(request: Request) {
  try {
    const data = await request.json();
    const name = typeof data.name === "string" ? data.name.trim() : "";
    const host = typeof data.host === "string" ? data.host.trim() : "";
    const user = typeof data.user === "string" ? data.user.trim() : "";
    const password = typeof data.password === "string" ? data.password : "";
    const port = Number(data.port || 5432);
    const sslmode = typeof data.sslmode === "string" ? data.sslmode : "require";
    const authDb = typeof data.authDb === "string" ? data.authDb : "quilr_auth";
    const quilrDb = typeof data.quilrDb === "string" ? data.quilrDb : "quilr";

    if (!name || !host || !user || !password) {
      return new Response(
        JSON.stringify({ error: "name, host, user, and password are required" }),
        { status: 400, headers: { "content-type": "application/json" } }
      );
    }

    const instance = addInstance({
      name,
      host,
      port: Number.isFinite(port) ? port : 5432,
      user,
      password,
      sslmode,
      authDb,
      quilrDb
    });

    return new Response(JSON.stringify(instance), {
      status: 201,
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
