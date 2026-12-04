// ONOOBI Timesheet — one-time creation of the first ONOOBI Super Admin.
// Works only while no platform admin exists AND with the setup code whose SHA-256 is in public.platform_setup.
// The person types their own name, e-mail and password; the code is destroyed after use.
// Deploy: supabase functions deploy platform-setup --no-verify-jwt
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function sha256(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  let b: Record<string, any>;
  try { b = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }

  const { count } = await admin.from("platform_admins").select("user_id", { count: "exact", head: true });
  const { data: setup } = await admin.from("platform_setup").select("token_hash").eq("id", 1).maybeSingle();
  if ((count ?? 0) > 0 || !setup) return json({ error: "setup_closed" }, 403);

  if (b.check === true) return json({ ok: true, open: true });

  const code = typeof b.code === "string" ? b.code.trim().toUpperCase() : "";
  if (!code || (await sha256(code)) !== setup.token_hash) {
    await new Promise((r) => setTimeout(r, 1500));
    return json({ error: "invalid_setup_code" }, 403);
  }
  const name = typeof b.full_name === "string" ? b.full_name.trim().slice(0, 120) : "";
  const email = typeof b.email === "string" ? b.email.trim().toLowerCase().slice(0, 200) : "";
  const password = typeof b.password === "string" ? b.password : "";
  if (name.length < 2) return json({ error: "full_name_required" }, 400);
  if (!EMAIL_RE.test(email)) return json({ error: "invalid_email" }, 400);
  if (password.length < 10 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) return json({ error: "password_too_weak" }, 400);

  const { data: created, error: uErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name } });
  if (uErr || !created.user) {
    const msg = (uErr?.message ?? "").toLowerCase();
    return json({ error: msg.includes("already") ? "email_taken" : (uErr?.message ?? "create_failed") }, 400);
  }
  const uid = created.user.id;
  const lang = ["en", "pt", "es"].includes(b.language) ? b.language : "en";
  const { error: pErr } = await admin.from("profiles").insert({ id: uid, full_name: name, email, language: lang, must_change_password: false });
  const { error: aErr } = pErr ? { error: pErr } : await admin.from("platform_admins").insert({ user_id: uid });
  if (pErr || aErr) {
    await admin.from("profiles").delete().eq("id", uid);
    await admin.auth.admin.deleteUser(uid);
    return json({ error: (pErr ?? aErr)!.message }, 400);
  }
  await admin.from("platform_setup").delete().eq("id", 1);
  return json({ ok: true });
});
