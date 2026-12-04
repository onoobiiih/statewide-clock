// ONOOBI Timesheet — company-scoped account management. The ONLY way employee accounts are created.
// Every action requires company_id and the caller's "employees.manage" permission IN THAT company.
// Deploy: supabase functions deploy admin-users
import { createClient } from "npm:@supabase/supabase-js@2";

const LOGIN_DOMAIN = Deno.env.get("EMPLOYEE_LOGIN_DOMAIN") ?? "employees.onoobi.app";
const EMPLOYEE_APP_URL = Deno.env.get("EMPLOYEE_APP_URL") ?? "https://onoobi-timesheet.onrender.com";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const USERNAME_RE = /^[a-z0-9._-]{3,40}$/;
const ROLES = ["owner", "admin", "manager", "supervisor", "employee"] as const;
const STAFF_ROLES = ["admin", "manager", "supervisor"];

function validatePassword(pw: unknown): string | null {
  if (typeof pw !== "string" || pw.length < 8) return "password_too_short";
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return "password_too_weak";
  return null;
}
// Employee logins are global: "MarceloSW" signs in as marcelosw@employees.onoobi.app (no Company ID needed).
const syntheticEmail = (username: string, _code?: string) => `${username}@${LOGIN_DOMAIN}`;
const companyPrefix = (code: string) => code.split("-")[0].toUpperCase();
const asciiWord = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z]/g, "");
/** "Marcelo Silva" + SW-10482 → "MarceloSW" (display); login is case-insensitive */
function baseHandle(fullName: string, code: string) {
  const first = asciiWord(fullName.trim().split(/\s+/)[0] ?? "") || "User";
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase().slice(0, 30) + companyPrefix(code);
}
/** "marcelosw2" → "MarceloSW2" */
function prettyHandle(username: string, code: string) {
  const pre = companyPrefix(code).toLowerCase();
  const m = username.match(new RegExp(`^([a-z]+)${pre}(\\d*)$`));
  return m ? m[1].charAt(0).toUpperCase() + m[1].slice(1) + pre.toUpperCase() + m[2] : username;
}
/** Initial password = login name + the random Employee ID, e.g. Marcelosw + 8039.87 → Marcelosw8039.87 (changed on first sign-in) */
const handlePassword = (username: string, employeeId: string) =>
  `${username.charAt(0).toUpperCase() + username.slice(1)}${employeeId}`;

const MEMBER_FIELDS = ["job_title", "department", "specialty", "hire_date", "employment_type",
  "hourly_rate", "supervisor_id", "team_id", "schedule", "custom_fields"] as const;
const pick = (src: Record<string, unknown>, keys: readonly string[]) =>
  Object.fromEntries(keys.filter((k) => k in src).map((k) => [k, src[k] === "" ? null : src[k]]));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  const asCaller = createClient(url, anon, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: who, error: whoErr } = await asCaller.auth.getUser();
  if (whoErr || !who.user) return json({ error: "not_authenticated" }, 401);
  const callerId = who.user.id;

  let b: Record<string, any>;
  try { b = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const companyId = String(b.company_id ?? "");
  if (!/^[0-9a-f-]{36}$/.test(companyId)) return json({ error: "company_required" }, 400);

  // Authorization is decided by the database with the caller's own identity
  const { data: canManage } = await asCaller.rpc("can", { p_company: companyId, p_perm: "employees.manage" });
  if (!canManage) return json({ error: "forbidden" }, 403);
  const { data: callerRole } = await asCaller.rpc("my_role", { p_company: companyId });

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: company } = await admin.from("companies").select("id, code, trade_name, status, plan_id").eq("id", companyId).single();
  if (!company) return json({ error: "not_found" }, 404);

  const audit = (action: string, entityId: string, after: unknown) =>
    admin.from("audit_log").insert({ company_id: companyId, actor_id: callerId, action, entity: "accounts", entity_id: entityId, after });

  // target membership must belong to THIS company
  async function target(userId: string) {
    const { data } = await admin.from("memberships").select("*").eq("company_id", companyId).eq("user_id", userId).single();
    return data as Record<string, any> | null;
  }
  async function activationLink(email: string) {
    const { data, error } = await admin.auth.admin.generateLink({
      type: "magiclink", email, options: { redirectTo: `${EMPLOYEE_APP_URL}/activate` },
    });
    return error ? null : data.properties?.action_link ?? null;
  }
  function accessPayload(username: string, email: string, password: string | null, link: string | null, full_name: string, employee_id?: string | null) {
    return {
      full_name, employee_id: employee_id ?? null, company_name: company!.trade_name, company_code: company!.code, username: prettyHandle(username, company!.code),
      login_email: email, temporary_password: password, activation_link: link, app_url: EMPLOYEE_APP_URL,
    };
  }

  try {
    switch (b.action) {
      case "create": {
        if (!["trial", "active"].includes(company.status)) return json({ error: "company_inactive" }, 400);
        const fullName = String(b.full_name ?? "").trim();
        if (fullName.length < 2) return json({ error: "full_name_required" }, 400);
        let username = String(b.username ?? "").trim().toLowerCase();
        if (username) {
          if (!USERNAME_RE.test(username)) return json({ error: "invalid_username" }, 400);
        } else {
          // automatic: MarceloSW, MarceloSW2, MarceloSW3…
          const base = baseHandle(fullName, company.code).toLowerCase();
          for (let i = 1; i < 500; i++) {
            const candidate = i === 1 ? base : `${base}${i}`;
            const { data: used } = await admin.from("memberships").select("id").eq("username", candidate).limit(1);
            if (!used?.length) { username = candidate; break; }
          }
        }
        const role = ROLES.includes(b.role) ? b.role : "employee";
        if (role === "owner") return json({ error: "forbidden" }, 403);
        if (STAFF_ROLES.includes(role) && !["owner", "admin"].includes(callerRole)) return json({ error: "forbidden" }, 403);
        // random Employee ID chosen by the system (never by hand), stored in memberships.employee_number
        const { data: employeeId, error: idErr } = await admin.rpc("generate_employee_number");
        if (idErr || !employeeId) return json({ error: idErr?.message ?? "id_failed" }, 500);
        const password = handlePassword(username, employeeId as string);

        // plan limits
        if (company.plan_id) {
          const { data: plan } = await admin.from("plans").select("max_employees, max_admins").eq("id", company.plan_id).single();
          const { count } = await admin.from("memberships").select("id", { count: "exact", head: true }).eq("company_id", companyId);
          if (plan?.max_employees != null && (count ?? 0) >= plan.max_employees) return json({ error: "plan_limit_employees" }, 400);
          if (STAFF_ROLES.includes(role) && plan?.max_admins != null) {
            const { count: admins } = await admin.from("memberships").select("id", { count: "exact", head: true })
              .eq("company_id", companyId).in("role", ["owner", "admin", "manager", "supervisor"]);
            if ((admins ?? 0) >= plan.max_admins) return json({ error: "plan_limit_admins" }, 400);
          }
        }
        // logins are global, so a username can exist only once on the whole platform
        const { data: taken } = await admin.from("memberships").select("id").eq("username", username).limit(1);
        if (taken?.length) return json({ error: "username_taken" }, 409);

        const realEmail = b.email ? String(b.email).trim().toLowerCase() : "";
        const loginEmail = realEmail || syntheticEmail(username, company.code);
        let userId: string | null = null;
        let isNewUser = true;

        // A person who already has an ONOOBI account (real e-mail) is linked instead of duplicated
        if (realEmail) {
          const { data: existing } = await admin.from("profiles").select("id").eq("email", realEmail).maybeSingle();
          if (existing) { userId = existing.id; isNewUser = false; }
        }
        if (!userId) {
          const { data: created, error } = await admin.auth.admin.createUser({
            email: loginEmail, password, email_confirm: true, user_metadata: { full_name: fullName },
          });
          if (error || !created.user) return json({ error: error?.message ?? "create_failed" }, 400);
          userId = created.user.id;
          const { error: pErr } = await admin.from("profiles").insert({
            id: userId, full_name: fullName, email: realEmail || null, phone: b.phone || null,
            avatar_path: b.avatar_path || null, language: ["en", "pt", "es"].includes(b.language) ? b.language : "en",
            must_change_password: true,
          });
          if (pErr) { await admin.auth.admin.deleteUser(userId); return json({ error: pErr.message }, 400); }
        }
        const { data: mem, error: mErr } = await admin.from("memberships").insert({
          company_id: companyId, user_id: userId, role, username, employee_number: employeeId, created_by: callerId,
          permissions: typeof b.permissions === "object" && b.permissions ? b.permissions : {},
          ...pick(b, MEMBER_FIELDS),
        }).select("id").single();
        if (mErr) {
          if (isNewUser) { await admin.from("profiles").delete().eq("id", userId); await admin.auth.admin.deleteUser(userId); }
          return json({ error: mErr.message }, 400);
        }
        if (Array.isArray(b.site_ids) && b.site_ids.length) {
          const { data: sites } = await admin.from("work_sites").select("id").eq("company_id", companyId).in("id", b.site_ids);
          if (sites?.length) await admin.from("site_assignments").insert(sites.map((s: { id: string }) => ({ site_id: s.id, employee_id: userId, company_id: companyId })));
        }
        await audit("create_account", userId!, { username, role, linked_existing_user: !isNewUser });
        return json({
          ok: true, user_id: userId, membership_id: mem.id, linked_existing_user: !isNewUser,
          access: accessPayload(username, loginEmail, isNewUser ? password : null, isNewUser ? await activationLink(loginEmail) : null, fullName, employeeId as string),
        });
      }

      case "reissue_access": {
        const m = await target(b.user_id); if (!m) return json({ error: "not_found" }, 404);
        if (m.role === "owner" && callerRole !== "owner") return json({ error: "forbidden" }, 403);
        const { data: u } = await admin.auth.admin.getUserById(b.user_id);
        const password = handlePassword(m.username, m.employee_number ?? "");
        const { error } = await admin.auth.admin.updateUserById(b.user_id, { password });
        if (error) return json({ error: error.message }, 400);
        await admin.from("profiles").update({ must_change_password: true }).eq("id", b.user_id);
        await admin.rpc("revoke_user_sessions", { p_user: b.user_id });
        const { data: p } = await admin.from("profiles").select("full_name").eq("id", b.user_id).single();
        await audit("reissue_access", b.user_id, {});
        const email = u.user?.email ?? syntheticEmail(m.username, company.code);
        return json({ ok: true, access: accessPayload(m.username, email, password, await activationLink(email), p?.full_name ?? "", m.employee_number) });
      }

      case "set_status": {
        const m = await target(b.user_id); if (!m) return json({ error: "not_found" }, 404);
        if (b.user_id === callerId) return json({ error: "cannot_block_self" }, 400);
        if (m.role === "owner") return json({ error: "forbidden" }, 403);
        const status = ["active", "suspended", "inactive"].includes(b.status) ? b.status : null;
        if (!status) return json({ error: "invalid_status" }, 400);
        await admin.from("memberships").update({ status }).eq("id", m.id);
        if (status !== "active") await admin.rpc("revoke_user_sessions", { p_user: b.user_id });
        await audit("set_status", b.user_id, { status });
        return json({ ok: true });
      }

      case "revoke_sessions": {
        const m = await target(b.user_id); if (!m) return json({ error: "not_found" }, 404);
        const { data: n } = await admin.rpc("revoke_user_sessions", { p_user: b.user_id });
        await audit("revoke_sessions", b.user_id, { sessions: n });
        return json({ ok: true, sessions: n });
      }

      case "change_username": {
        const m = await target(b.user_id); if (!m) return json({ error: "not_found" }, 404);
        const username = String(b.username ?? "").trim().toLowerCase();
        if (!USERNAME_RE.test(username)) return json({ error: "invalid_username" }, 400);
        { const { data: used } = await admin.from("memberships").select("id").eq("username", username).neq("user_id", b.user_id).limit(1);
          if (used?.length) return json({ error: "username_taken" }, 409); }
        const { data: u } = await admin.auth.admin.getUserById(b.user_id);
        if (u.user?.email?.endsWith(LOGIN_DOMAIN)) {
          const { error } = await admin.auth.admin.updateUserById(b.user_id, { email: syntheticEmail(username, company.code), email_confirm: true });
          if (error) return json({ error: error.message }, 400);
        }
        const { error } = await admin.from("memberships").update({ username }).eq("id", m.id);
        if (error) return json({ error: error.message.includes("duplicate") ? "username_taken" : error.message }, 400);
        await audit("change_username", b.user_id, { username });
        return json({ ok: true });
      }

      case "transfer_team": {
        const m = await target(b.user_id); if (!m) return json({ error: "not_found" }, 404);
        if (b.team_id) {
          const { data: t } = await admin.from("teams").select("id").eq("id", b.team_id).eq("company_id", companyId).maybeSingle();
          if (!t) return json({ error: "not_found" }, 404);
        }
        await admin.from("memberships").update({ team_id: b.team_id || null }).eq("id", m.id);
        await audit("transfer_team", b.user_id, { team_id: b.team_id || null });
        return json({ ok: true });
      }

      default:
        return json({ error: "unknown_action" }, 400);
    }
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
