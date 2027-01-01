import type { Env } from "./index";
import { getContext, saveContext } from "./context";
import { track } from "./analytics";
import { addGrant, isAdmin, listGrants, removeGrant } from "./admin";
import { billingAction, billingUsage } from "./billing";
import { deleteImage, getImage, getImageDate, saveImage } from "./images";
import { getChecks } from "./checks";
import { getTests, deleteTest } from "./tests";
import { consent, validateRequest } from "./oauth";
import { previewImport, importSkills, exportSkills } from "./import";
import { openDownload, readFile, saveFiles } from "./files";
import { MAX_FILE } from "./import-limits";
import { dropUploadLinks, saveUpload } from "./upload";
import { createShare, listShares, readShare, readSharedFile, revokeShare } from "./shares";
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
  missing,
  restoreSkill,
  saveSkill,
  updateSettings,
} from "./skills";

export async function handleApi(
  request: Request,
  env: Env,
  user: { id: string; email: string; name: string; emailVerified: boolean } | null,
) {
  try {
    const url = new URL(request.url),
      path = url.pathname,
      method = request.method;
    const sharedFile = path.match(/^\/api\/shared\/([^/]+)\/files$/);
    if (sharedFile && method === "GET") {
      const file = url.searchParams.get("path");
      return attachment(
        await readSharedFile(env.DB, sharedFile[1], url.searchParams.get("skill"), file),
        file as string,
      );
    }
    if (path.startsWith("/api/download/") && method === "GET") {
      const { name, zip } = await openDownload(env, path.slice("/api/download/".length));
      return attachment(zip, `${name}.zip`);
    }
    // Public: the link stands for the account, and nothing else of the request is trusted.
    if (path.startsWith("/api/upload/") && method === "PUT") {
      const { userId, ...saved } = await saveUpload(
        env,
        path.slice("/api/upload/".length),
        request,
      );
      if (saved.changed) await track(env, "skill_updated", userId, { detail: "mcp" });
      return Response.json(saved);
    }
    if (path.startsWith("/api/shared/") && method === "GET")
      return Response.json(await readShare(env.DB, path.slice("/api/shared/".length)));
    if (!user) throw new DomainError(401, "unauthorized", "Please sign in.");
    if (
      !["GET", "HEAD", "OPTIONS"].includes(request.method) &&
      request.headers.get("origin") !== env.APP_ORIGIN
    )
      throw new DomainError(403, "forbidden", "Requests must come from this application.");
    if (path === "/api/shares" && method === "GET")
      return Response.json({ shares: await listShares(env.DB, user.id) });
    if (path === "/api/shares" && method === "POST")
      return Response.json({
        share: await createShare(env.DB, user.id, (await objectBody(request)).skills),
      });
    const share = path.match(/^\/api\/shares\/([^/]+)$/);
    if (share && method === "DELETE") {
      await revokeShare(env.DB, user.id, share[1]);
      return Response.json({ ok: true });
    }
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
    if (path.startsWith("/api/import") && method === "POST") {
      if (Number(request.headers.get("content-length")) > 12 * 1024 * 1024)
        throw new DomainError(413, "too_large", "Request body is too large.");
      if (path === "/api/import/preview")
        return Response.json(
          await previewImport(env.DB, user.id, (await objectBody(request)).skills),
        );
      if (path === "/api/import") {
        const body = await objectBody(request),
          result = await importSkills(env, user.id, body.skills, body.note);
        if (result.created) await track(env, "skill_created", user.id, { detail: "import" });
        if (result.updated) await track(env, "skill_updated", user.id, { detail: "import" });
        return Response.json(result);
      }
    }
    if (path === "/api/files" && method === "PUT") {
      if (Number(request.headers.get("content-length")) > MAX_FILE)
        throw new DomainError(413, "too_large", "A file must be 10 MB or smaller.");
      const [saved] = await saveFiles(
        env,
        user.id,
        [new Uint8Array(await request.arrayBuffer())],
        "web",
      );
      return Response.json(saved);
    }
    if (path === "/api/export" && method === "GET")
      return new Response(await exportSkills(env.DB, user.id), {
        headers: {
          "content-type": "application/zip",
          "content-disposition": `attachment; filename="bagaj-skills-${new Date().toISOString().slice(0, 10)}.zip"`,
        },
      });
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
        // A link does not say which app asked for it.
        dropUploadLinks(env.DB, user.id),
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
    const checksMatch = path.match(/^\/api\/skills\/([^/]+)\/checks$/);
    if (checksMatch && method === "GET") {
      const name = decodeURIComponent(checksMatch[1]);
      return Response.json({
        ...(await getChecks(env.DB, user.id, name)),
        tests: await getTests(env.DB, user.id, name),
      });
    }
    const testMatch = path.match(/^\/api\/skills\/([^/]+)\/tests\/(\d+)$/);
    if (testMatch && method === "DELETE") {
      await deleteTest(env.DB, user.id, decodeURIComponent(testMatch[1]), Number(testMatch[2]));
      return Response.json({ ok: true });
    }
    const contextMatch = path.match(/^\/api\/skills\/([^/]+)\/context$/);
    if (contextMatch) {
      const name = decodeURIComponent(contextMatch[1]);
      if (method === "GET")
        return Response.json({ context: await getContext(env.DB, user.id, name) });
      if (method === "PUT") {
        const data = await objectBody(request);
        return Response.json({
          context: await saveContext(env.DB, user.id, name, data.projects, data.ais),
        });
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
    const filesMatch = path.match(/^\/api\/skills\/([^/]+)\/files$/);
    if (filesMatch && method === "GET") {
      const version = url.searchParams.get("version"),
        { files } = await getSkill(
          env.DB,
          user.id,
          decodeURIComponent(filesMatch[1]),
          version === null ? undefined : Number(version),
        ),
        file = files.find((f) => f.path === url.searchParams.get("path"));
      if (!file) return missing();
      return attachment(await readFile(env.DB, user.id, file), file.path);
    }
    const restoreMatch = path.match(/^\/api\/skills\/([^/]+)\/restore$/);
    if (restoreMatch && method === "POST") {
      const saved = await restoreSkill(
        env,
        user.id,
        decodeURIComponent(restoreMatch[1]),
        (await objectBody(request)).version,
      );
      if (saved.changed) await track(env, "skill_updated", user.id, { detail: "web" });
      return Response.json(saved);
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
        const saved = await saveSkill(env, user.id, name, data.content, "web", data.note);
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
      return Response.json(
        { error: e.code, message: e.message, ...(e.names ? { names: e.names } : {}) },
        { status: e.status },
      );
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
/** Never shown as a page: the bytes come from anyone. index.ts adds `nosniff` and `no-store`. */
function attachment(body: Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array>, path: string) {
  const name = encodeURIComponent(path.slice(path.lastIndexOf("/") + 1)).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16)}`,
  );
  return new Response(body, {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename*=UTF-8''${name}`,
    },
  });
}
async function objectBody(request: Request): Promise<Record<string, unknown>> {
  const v = await request.json();
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new DomainError(400, "invalid_request", "Expected a JSON object.");
  return v as Record<string, unknown>;
}
