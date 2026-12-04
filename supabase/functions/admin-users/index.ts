// StateWide Clock — admin-only account management (the only way accounts are created).
// Deploy: supabase functions deploy admin-users
// Requires the default secrets SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (set automatically).
import { createClient } from "npm:@supabase/supabase-js@2";

const LOGIN_DOMAIN = Deno.env.get("EMPLOYEE_LOGIN_DOMAIN") ?? "employees.statewideclock.app";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

const USERNAME_RE = /^[a-z0-9._-]{3,40}$/;

function validatePassword(pw: unknown): string | null {
  if (typeof pw !== "string" || pw.length < 8) return "password_too_short";
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return "password_too_weak";
  return null;
}

const PROFILE_FIELDS = [
  "full_name", "employee_number", "phone", "job_title", "team_id", "hourly_rate",
  "schedule", "avatar_path", "language",
] as const;

function pickProfile(input: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const k of PROFILE_FIELDS) if (k in input) out[k] = input[k];
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  // 1) Identify the caller from their JWT and require an active admin
  const authHeader = req.headers.get("Authorization") ?? "";
  const asCaller = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
  const { data: userData, error: userErr } = await asCaller.auth.getUser();
  if (userErr || !userData.user) return json({ error: "not_authenticated" }, 401);
  const { data: isAdmin } = await asCaller.rpc("is_admin");
  if (!isAdmin) return json({ error: "forbidden" }, 403);

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const callerId = userData.user.id;

  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const action = body.action as string;

  const audit = (act: string, entityId: string, after: unknown) =>
    admin.from("audit_log").insert({ actor_id: callerId, action: act, entity: "auth.users", entity_id: entityId, after });

  try {
    switch (action) {
      case "create": {
        const username = String(body.username ?? "").trim().toLowerCase();
        if (!USERNAME_RE.test(username)) return json({ error: "invalid_username" }, 400);
        const pwErr = validatePassword(body.password);
        if (pwErr) return json({ error: pwErr }, 400);
        if (!body.full_name || String(body.full_name).trim().length < 2) return json({ error: "full_name_required" }, 400);
        const role = body.role === "admin" ? "admin" : "employee";
        const email = body.email ? String(body.email).trim().toLowerCase() : `${username}@${LOGIN_DOMAIN}`;

        const { data: exists } = await admin.from("profiles").select("id").eq("username", username).maybeSingle();
        if (exists) return json({ error: "username_taken" }, 409);

        const { data: created, error } = await admin.auth.admin.createUser({
          email, password: body.password, email_confirm: true,
          user_metadata: { username, full_name: body.full_name, role },
        });
        if (error || !created.user) return json({ error: error?.message ?? "create_failed" }, 400);

        const profile = { id: created.user.id, role, username, ...pickProfile(body), must_change_password: true };
        const { error: pErr } = await admin.from("profiles").insert(profile);
        if (pErr) {
          await admin.auth.admin.deleteUser(created.user.id); // roll back
          return json({ error: pErr.message }, 400);
        }
        if (Array.isArray(body.site_ids) && body.site_ids.length) {
          await admin.from("site_assignments").insert(
            body.site_ids.map((site_id: string) => ({ site_id, employee_id: created.user!.id })));
        }
        await audit("create_account", created.user.id, { username, role });
        return json({ ok: true, id: created.user.id });
      }

      case "reset_password": {
        const pwErr = validatePassword(body.password);
        if (pwErr) return json({ error: pwErr }, 400);
        const { error } = await admin.auth.admin.updateUserById(body.user_id, { password: body.password });
        if (error) return json({ error: error.message }, 400);
        await admin.from("profiles").update({ must_change_password: true }).eq("id", body.user_id);
        await audit("reset_password", body.user_id, {});
        return json({ ok: true });
      }

      case "set_blocked": {
        if (body.user_id === callerId) return json({ error: "cannot_block_self" }, 400);
        const blocked = !!body.blocked;
        // ban at the auth level too, so existing refresh tokens stop working
        const { error } = await admin.auth.admin.updateUserById(body.user_id, { ban_duration: blocked ? "876000h" : "none" });
        if (error) return json({ error: error.message }, 400);
        await admin.from("profiles").update({ blocked }).eq("id", body.user_id);
        await audit(blocked ? "block_account" : "unblock_account", body.user_id, { blocked });
        return json({ ok: true });
      }

      case "set_active": {
        if (body.user_id === callerId) return json({ error: "cannot_deactivate_self" }, 400);
        const active = !!body.active;
        const { error } = await admin.auth.admin.updateUserById(body.user_id, { ban_duration: active ? "none" : "876000h" });
        if (error) return json({ error: error.message }, 400);
        await admin.from("profiles").update({ active }).eq("id", body.user_id);
        await audit(active ? "activate_account" : "deactivate_account", body.user_id, { active });
        return json({ ok: true });
      }

      case "change_username": {
        const username = String(body.username ?? "").trim().toLowerCase();
        if (!USERNAME_RE.test(username)) return json({ error: "invalid_username" }, 400);
        const { data: prof } = await admin.from("profiles").select("role").eq("id", body.user_id).single();
        const { error } = await admin.auth.admin.updateUserById(body.user_id,
          prof?.role === "employee" ? { email: `${username}@${LOGIN_DOMAIN}`, email_confirm: true } : {});
        if (error) return json({ error: error.message }, 400);
        const { error: e2 } = await admin.from("profiles").update({ username }).eq("id", body.user_id);
        if (e2) return json({ error: e2.message }, 400);
        await audit("change_username", body.user_id, { username });
        return json({ ok: true });
      }

      default:
        return json({ error: "unknown_action" }, 400);
    }
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
