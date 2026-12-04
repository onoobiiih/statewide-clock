// ONOOBI Timesheet — public company registration.
// Creates the owner account + company (Company ID like "SW-10482") + owner membership.
// New companies start as "pending" (manual approval) or "trial" (automatic approval), per platform settings.
// Deploy: supabase functions deploy register-company --no-verify-jwt
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const INDUSTRIES = ["hvac", "construction", "house_cleaning", "electrical", "plumbing", "landscaping", "painting",
  "roofing", "maintenance", "transportation", "warehouse", "general_services", "other"];

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  let b: Record<string, any>;
  try { b = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }

  const { data: ps } = await admin.from("platform_settings").select("maintenance_mode").eq("id", 1).single();
  if (ps?.maintenance_mode) return json({ error: "maintenance" }, 503);

  const trade = str(b.trade_name, 120);
  const ownerName = str(b.owner_name, 120);
  const email = str(b.email, 200).toLowerCase();
  const password = typeof b.password === "string" ? b.password : "";
  const industry = str(b.industry, 40);

  if (trade.length < 2) return json({ error: "trade_name_required" }, 400);
  if (ownerName.length < 2) return json({ error: "full_name_required" }, 400);
  if (!EMAIL_RE.test(email)) return json({ error: "invalid_email" }, 400);
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) return json({ error: "password_too_weak" }, 400);
  if (!INDUSTRIES.includes(industry)) return json({ error: "industry_required" }, 400);
  if (b.accept_terms !== true) return json({ error: "terms_required" }, 400);

  // simple abuse guard: at most 3 registrations per e-mail domain per hour
  const domain = email.split("@")[1];
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await admin.from("companies").select("id", { count: "exact", head: true })
    .ilike("email", `%@${domain}`).gte("created_at", since);
  if ((count ?? 0) >= 3 && !["gmail.com", "outlook.com", "hotmail.com", "yahoo.com", "icloud.com"].includes(domain)) {
    return json({ error: "too_many_requests" }, 429);
  }

  const { data: created, error: uErr } = await admin.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: ownerName },
  });
  if (uErr || !created.user) {
    const msg = (uErr?.message ?? "").toLowerCase();
    return json({ error: msg.includes("already") ? "email_taken" : (uErr?.message ?? "create_failed") }, 400);
  }
  const uid = created.user.id;
  const language = ["en", "pt", "es"].includes(b.language) ? b.language : "en";

  const { error: pErr } = await admin.from("profiles").insert({
    id: uid, full_name: ownerName, email, phone: str(b.phone, 40) || null, language, must_change_password: false,
  });
  if (pErr) { await admin.auth.admin.deleteUser(uid); return json({ error: pErr.message }, 400); }

  // usernames are unique on the whole platform (owners sign in with their e-mail anyway)
  const baseUsername = email.split("@")[0].toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, 34).padEnd(3, "0");
  let ownerUsername = baseUsername;
  for (let i = 2; i < 200; i++) {
    const { data: used } = await admin.from("memberships").select("id").eq("username", ownerUsername).limit(1);
    if (!used?.length) break;
    ownerUsername = `${baseUsername}${i}`;
  }
  const payload = {
    trade_name: trade, legal_name: str(b.legal_name), owner_name: ownerName, admin_contact_name: str(b.admin_contact_name),
    email, phone: str(b.phone, 40), address: str(b.address), city: str(b.city, 80), state: str(b.state, 40),
    zip_code: str(b.zip_code, 15), country: str(b.country, 2) || "US", website: str(b.website),
    industry, industry_other: industry === "other" ? str(b.industry_other, 80) : null,
    employee_estimate: Number.isFinite(Number(b.employee_estimate)) ? String(Math.max(0, Math.floor(Number(b.employee_estimate)))) : "",
    ein: str(b.ein, 20), license_number: str(b.license_number, 60), insurance_info: str(b.insurance_info, 300),
    language, timezone: str(b.timezone, 60) || "America/New_York", currency: str(b.currency, 3) || "USD",
    payment_preference: str(b.payment_preference, 40), billing_info: typeof b.billing_info === "object" && b.billing_info ? b.billing_info : {},
    plan_code: str(b.plan_code, 30), owner_username: ownerUsername,
  };
  const { data: company, error: cErr } = await admin.rpc("create_company", { p: payload, p_owner: uid });
  if (cErr || !company?.ok) {
    await admin.from("profiles").delete().eq("id", uid);
    await admin.auth.admin.deleteUser(uid);
    return json({ error: cErr?.message ?? "create_failed" }, 400);
  }
  return json({ ok: true, company_id: company.id, code: company.code, status: company.status });
});
