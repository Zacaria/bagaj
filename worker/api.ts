import type { Env } from "./index";
import { track } from "./analytics";
import { addGrant, isAdmin, listGrants, removeGrant } from "./admin";
import { billingAction, billingUsage } from "./billing";
import { deleteImage, getImage, getImageDate, saveImage } from "./images";
import { consent, validateRequest } from "./oauth";
import {
  DomainError,
  deleteSkill,
  getSettings,
  getState,
  saveState,
  getSkill,
  getVersion,
  listSkills,
  listVersions,
  saveSkill,
  updateSettings,
} from "./skills";

export async function handleApi(
  request: Request,
  env: Env,
  user: { id: string; email: string; name: string; emailVerified: boolean } | null,
) {
  try {
    if (!user) throw new DomainError(401, "unauthorized", "Please sign in.");
    if (
      !["GET", "HEAD", "OPTIONS"].includes(request.method) &&
      request.headers.get("origin") !== env.APP_ORIGIN
    )
      throw new DomainError(403, "forbidden", "Requests must come from this application.");
    const url = new URL(request.url),
      path = url.pathname,
      method = request.method;
    if (path === "/api/me" && method === "GET")
      return Response.json({
        user: { id: user.id, email: user.email, name: user.name, admin: isAdmin(env, user) },
      });
    const grant = path.match(/^\/api\/admin\/grants\/([^/]+)$/);
    if (
      (path === "/api/admin/grants" && (method === "GET" || method === "POST")) ||
      (grant && method === "DELETE")
    ) {
      if (!isAdmin(env, user)) throw new DomainError(403, "forbidden", "Forbidden.");
      if (grant) return Response.json(await removeGrant(env.DB, decodeURIComponent(grant[1])));
      if (method === "GET") return Response.json(await listGrants(env.DB));
      return Response.json(await addGrant(env.DB, (await objectBody(request)).email));
    }
    if (path === "/api/usage" && method === "GET")
      return Response.json(await billingUsage(env, user));
    if (path.startsWith("/api/billing/") && method === "POST")
      return Response.json(
        await billingAction(
          env,
          user,
          path.slice("/api/billing/".length),
          await objectBody(request),
        ),
      );
    if (path === "/api/skills" && method === "GET")
      return Response.json({ skills: await listSkills(env.DB, user.id) });
    if (path === "/api/settings" && method === "GET")
      return Response.json(await getSettings(env.DB, user.id));
    if (path === "/api/settings" && method === "PUT")
      return Response.json(await updateSettings(env.DB, user.id, await objectBody(request)));
    if (path === "/api/oauth/request" && method === "GET") {
      const p = Object.fromEntries(url.searchParams),
        client = await validateRequest(env, p);
      if (!client) throw new DomainError(400, "invalid_request", "Invalid authorization request.");
      return Response.json({ clientName: client.clientName, redirectUri: p.redirect_uri });
    }
    if ((path === "/api/oauth/approve" || path === "/api/oauth/deny") && method === "POST") {
      const { expectedUserId, ...params } = await objectBody(request);
      if (typeof expectedUserId !== "string" || !expectedUserId || expectedUserId !== user.id)
        throw new DomainError(
          409,
          "account_changed",
          "Your signed-in account may have changed. Reload this page and review the connection request before continuing.",
        );
      const redirect = await consent(env, user.id, params, path.endsWith("/approve"));
      if (!redirect)
        throw new DomainError(400, "invalid_request", "Invalid authorization request.");
      return Response.json({ redirect });
    }
    if (path === "/api/connections" && method === "GET") {
      const rows = await env.DB.prepare(
        "SELECT c.clientId,c.clientName,MIN(t.createdAt) connectedAt,MAX(t.lastUsedAt) lastUsedAt FROM oauth_tokens t JOIN oauth_clients c ON c.clientId=t.clientId WHERE t.userId=? AND t.refreshExpiresAt>? GROUP BY c.clientId,c.clientName ORDER BY connectedAt DESC",
      )
        .bind(user.id, Date.now())
        .all();
      return Response.json({ connections: rows.results });
    }
    const conn = path.match(/^\/api\/connections\/([^/]+)$/);
    if (conn && method === "DELETE") {
      const clientId = decodeURIComponent(conn[1]);
      await env.DB.batch([
        env.DB.prepare("DELETE FROM oauth_codes WHERE userId=? AND clientId=?").bind(
          user.id,
          clientId,
        ),
        env.DB.prepare("DELETE FROM oauth_tokens WHERE userId=? AND clientId=?").bind(
          user.id,
          clientId,
        ),
      ]);
      return Response.json({ ok: true });
    }
    const imageMatch = path.match(/^\/api\/skills\/([^/]+)\/image$/);
    if (imageMatch) {
      const name = decodeURIComponent(imageMatch[1]);
      if (method === "GET") {
        const image = await getImage(env.DB, user.id, name);
        return new Response(image.data, { headers: { "content-type": image.type } });
      }
      if (method === "PUT") {
        if (Number(request.headers.get("content-length")) > 102400)
          throw new DomainError(413, "too_large", "The image must be 100 KB or smaller.");
        return Response.json({
          image: await saveImage(
            env.DB,
            user.id,
            name,
            new Uint8Array(await request.arrayBuffer()),
          ),
        });
      }
      if (method === "DELETE") {
        await deleteImage(env.DB, user.id, name);
        return Response.json({ ok: true });
      }
    }
    const stateMatch = path.match(/^\/api\/skills\/([^/]+)\/state$/);
    if (stateMatch) {
      const name = decodeURIComponent(stateMatch[1]);
      if (method === "GET") return Response.json({ state: await getState(env.DB, user.id, name) });
      if (method === "PUT") {
        const data = await objectBody(request);
        return Response.json(await saveState(env.DB, user.id, name, data.content, data.revision));
      }
    }
    const match = path.match(/^\/api\/skills\/([^/]+)(?:\/versions(?:\/(\d+))?)?$/);
    if (match) {
      const name = decodeURIComponent(match[1]);
      if (path.includes("/versions")) {
        if (method === "GET")
          return Response.json(
            match[2]
              ? { version: await getVersion(env.DB, user.id, name, Number(match[2])) }
              : { versions: await listVersions(env.DB, user.id, name) },
          );
      } else if (method === "GET")
        return Response.json({
          skill: {
            ...(await getSkill(env.DB, user.id, name)),
            image: await getImageDate(env.DB, user.id, name),
          },
        });
      else if (method === "PUT") {
        const data = await objectBody(request);
        const saved = await saveSkill(env.DB, user.id, name, data.content, "web", data.note);
        if (saved.changed)
          await track(env, saved.version === 1 ? "skill_created" : "skill_updated", user.id, {
            detail: "web",
          });
        return Response.json(saved);
      } else if (method === "DELETE") {
        await deleteSkill(env.DB, user.id, name);
        return Response.json({ ok: true });
      }
    }
    throw new DomainError(404, "not_found", "Endpoint not found.");
  } catch (e) {
    if (e instanceof DomainError)
      return Response.json({ error: e.code, message: e.message }, { status: e.status });
    if (e instanceof SyntaxError || e instanceof URIError)
      return Response.json(
        { error: "invalid_request", message: "Invalid request." },
        { status: 400 },
      );
    console.error("API error");
    return Response.json(
      { error: "server_error", message: "The request could not be completed." },
      { status: 500 },
    );
  }
}
async function objectBody(request: Request): Promise<Record<string, unknown>> {
  const v = await request.json();
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new DomainError(400, "invalid_request", "Expected a JSON object.");
  return v as Record<string, unknown>;
}
