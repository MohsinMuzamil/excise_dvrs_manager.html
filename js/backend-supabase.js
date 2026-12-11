// Supabase backend: Authentication (email/password) + Postgres + Realtime.
// Same interface as the old Firebase backend, so the rest of the app is unchanged.
// Access is enforced by the Row Level Security policies in supabase/schema.sql.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm";
import { supabaseConfig } from "./config.js";

const sb = createClient(supabaseConfig.url, supabaseConfig.key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
});

// App collection name -> Postgres table
const TABLE = {
  records: "records", dealers: "dealers", dealerPayments: "dealer_payments",
  partnerPayments: "partner_payments", dealerBills: "dealer_bills",
  messageHistory: "message_history", movements: "movements", config: "config",
  dealerView: "dealer_view", tracking: "tracking", users: "profiles",
};
const FIELD_COLUMN = { dealerKey: "dealer_key" };
const PAGE = 1000; // Supabase returns at most 1000 rows per request

const clean = (obj) => JSON.parse(JSON.stringify(obj)); // strips undefined

// ---------- row <-> app object ----------
function fromRow(col, row) {
  if (col === "users") {
    return {
      id: row.id, name: row.name, email: row.email, role: row.role, active: row.active,
      createdAt: row.created_at, ...(row.dealer_id ? { dealerId: row.dealer_id } : {}),
    };
  }
  return { ...row.data, id: row.id };
}
function toRow(col, obj) {
  if (col === "users") {
    return {
      id: obj.id, name: obj.name || "", email: obj.email || null, role: obj.role,
      active: obj.active !== false, dealer_id: obj.dealerId || null,
      created_at: obj.createdAt || Date.now(),
    };
  }
  if (col === "dealerView") return { id: obj.id, dealer_key: obj.dealerKey, data: obj };
  return { id: obj.id, data: obj };
}

// ---------- errors (mapped to the codes app.js already understands) ----------
function wrap(error, code) {
  const msg = String(error?.message || error || "");
  const low = msg.toLowerCase();
  const e = new Error(msg || "Something went wrong.");
  e.code = code
    || (low.includes("invalid login credentials") ? "invalid-credential"
      : low.includes("already registered") || low.includes("already been registered") ? "email-already-in-use"
      : low.includes("password should be") || error?.code === "weak_password" ? "weak-password"
      : error?.code === "over_request_rate_limit" || error?.code === "over_email_send_rate_limit" ? "too-many-requests"
      : error?.code === "signup_disabled" ? "operation-not-allowed"
      : low.includes("failed to fetch") || low.includes("networkerror") || error?.name === "AuthRetryableFetchError" ? "network"
      : "");
  return e;
}

// ---------- auth ----------
let authCb = null;
let lastUid = null;
let settingUp = false;
let profileChannel = null;

async function loadProfile(uid) {
  const { data, error } = await sb.from("profiles").select("*").eq("id", uid).maybeSingle();
  if (error) { console.warn("Profile load failed:", error.message); return null; }
  return data ? fromRow("users", data) : null;
}

function watchProfile(uid) {
  if (profileChannel) { sb.removeChannel(profileChannel); profileChannel = null; }
  if (!uid) return;
  // Role changes / deactivation apply instantly.
  profileChannel = sb.channel(`me-${uid}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "profiles", filter: `id=eq.${uid}` }, async () => {
      const user = (await sb.auth.getSession()).data.session?.user;
      if (user && authCb) authCb({ uid: user.id, email: user.email, profile: await loadProfile(user.id) });
    })
    .subscribe();
}

async function publish(session) {
  if (!authCb) return;
  if (!session) { lastUid = null; watchProfile(null); return authCb(null); }
  const u = session.user;
  lastUid = u.id;
  const profile = await loadProfile(u.id);
  watchProfile(u.id);
  authCb({ uid: u.id, email: u.email, profile });
}

async function askNewPassword() {
  const pw = window.prompt("Type your NEW password (at least 8 characters):");
  if (!pw) return;
  const { error } = await sb.auth.updateUser({ password: pw });
  window.alert(error ? `Could not change password: ${error.message}` : "Password changed. You are signed in.");
}

// ---------- live collections ----------
let chanSeq = 0;

async function fetchAll(table, filter) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    let q = sb.from(table).select("*").order("id").range(from, from + PAGE - 1);
    if (filter) q = q.eq(filter.column, filter.value);
    const { data, error } = await q;
    if (error) throw wrap(error);
    out.push(...data);
    if (data.length < PAGE) break;
  }
  return out;
}

// Keeps a local copy of one table in sync (initial load + realtime changes).
function watch(col, filter, onList, onError) {
  const table = TABLE[col];
  let rows = new Map();
  const touched = new Map(); // changes that arrived while a load was running
  let stopped = false;
  let subscribedOnce = false;

  const accept = (raw) => !filter || raw[filter.column] === filter.value;
  const emit = () => { if (!stopped) onList([...rows.values()]); };

  const load = async () => {
    try {
      touched.clear();
      const list = await fetchAll(table, filter);
      if (stopped) return;
      const next = new Map();
      list.forEach((r) => next.set(r.id, fromRow(col, r)));
      touched.forEach((state, id) => (state === "del" ? next.delete(id) : rows.has(id) && next.set(id, rows.get(id))));
      rows = next;
      emit();
    } catch (e) { if (!stopped) onError?.(e); }
  };

  const channel = sb.channel(`${table}-${++chanSeq}`)
    .on("postgres_changes", { event: "*", schema: "public", table }, (p) => {
      if (p.eventType === "DELETE") {
        rows.delete(p.old.id); touched.set(p.old.id, "del");
      } else if (accept(p.new)) {
        rows.set(p.new.id, fromRow(col, p.new)); touched.set(p.new.id, "set");
      } else {
        rows.delete(p.new.id); touched.set(p.new.id, "del");
      }
      emit();
    })
    .subscribe((status, err) => {
      if (status === "SUBSCRIBED") { if (subscribedOnce) load(); subscribedOnce = true; } // re-sync after a reconnect
      else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") onError?.(err || new Error(status));
    });

  load();
  return () => { stopped = true; sb.removeChannel(channel); };
}

const asConfig = (list) => Object.fromEntries(list.map((o) => [o.id, o]));

// ---------- the backend object ----------
export const backend = {
  kind: "supabase",

  onAuth(cb) {
    authCb = cb;
    const { data } = sb.auth.onAuthStateChange((event, session) => {
      if (event === "TOKEN_REFRESHED") return;
      if (event === "PASSWORD_RECOVERY") setTimeout(askNewPassword, 0);
      if (settingUp) return;
      if (event === "SIGNED_IN" && session?.user?.id === lastUid) return; // tab refocus, nothing changed
      setTimeout(() => publish(session), 0); // never await Supabase calls inside this callback
    });
    return () => data.subscription.unsubscribe();
  },

  async signIn(email, password) {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw wrap(error);
  },
  async signOut() { await sb.auth.signOut(); },
  async resetPassword(email) {
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    if (error) throw wrap(error);
  },

  async bootstrapNeeded() {
    const { data, error } = await sb.rpc("bootstrap_needed");
    if (error) { console.warn("bootstrap_needed failed (is supabase/schema.sql installed?):", error.message); return false; }
    return data === true;
  },

  // First person to open a brand-new install becomes the Admin.
  async createFirstAdmin({ name, email, password }) {
    settingUp = true;
    try {
      const { data, error } = await sb.auth.signUp({ email, password, options: { data: { name } } });
      if (error) throw wrap(error);
      if (!data.session) {
        throw wrap(new Error("Supabase is asking for email confirmation. Turn OFF “Confirm email” (Authentication → Sign In / Providers → Email) and try again."), "confirm-email");
      }
      const { error: e2 } = await sb.rpc("claim_first_admin", { p_name: name });
      if (e2) throw wrap(e2);
    } finally { settingUp = false; }
    await publish((await sb.auth.getSession()).data.session);
    return true;
  },

  // Admin creates a login without being signed out (separate, non-persistent client).
  async createStaff({ name, email, password, role, dealerId = "" }) {
    const tmp = createClient(supabaseConfig.url, supabaseConfig.key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: `tmp-${Date.now()}` },
    });
    const { data, error } = await tmp.auth.signUp({ email, password, options: { data: { name } } });
    if (error) throw wrap(error);
    const uid = data.user?.id;
    if (!uid || data.user.identities?.length === 0) throw wrap(new Error("That email already has an account."), "email-already-in-use");
    const { error: e2 } = await sb.from("profiles").insert({
      id: uid, name, email, role, active: true, dealer_id: dealerId || null,
    });
    if (e2) throw wrap(e2);
    return uid;
  },

  // Admin changes a login's email (and optionally password). Needs
  // supabase/update-change-login.sql to have been run once.
  async updateLogin({ uid, email, password = "" }) {
    const { error } = await sb.rpc("admin_update_login", { p_user: uid, p_email: email, p_password: password || null });
    if (error) {
      if (error.code === "PGRST202" || /could not find the function/i.test(error.message || "")) {
        throw wrap(new Error("The database needs a one-time update: run supabase/update-change-login.sql in the Supabase SQL Editor, then try again."), "needs-update");
      }
      throw wrap(error);
    }
  },

  listen(collections, onData, onError) {
    const stops = collections.map((name) => watch(
      name, null,
      (list) => onData(name, name === "config" ? asConfig(list) : list),
      (e) => onError?.(name, e),
    ));
    return () => stops.forEach((s) => s());
  },

  async get(col, id) {
    if (col === "tracking") {
      const { data, error } = await sb.rpc("get_tracking", { p_token: id });
      if (error) throw wrap(error);
      return data ? { ...data, id } : null;
    }
    const { data, error } = await sb.from(TABLE[col]).select("*").eq("id", id).maybeSingle();
    if (error) throw wrap(error);
    return data ? fromRow(col, data) : null;
  },

  // Live list of rows where field == value (used by the Dealer Portal).
  listenWhere(col, field, value, onData, onError) {
    return watch(col, { column: FIELD_COLUMN[field] || field, value }, onData, onError);
  },

  async put(col, obj) {
    const { error } = await sb.from(TABLE[col]).upsert(toRow(col, clean(obj)));
    if (error) throw wrap(error);
  },
  async remove(col, id) {
    const { error } = await sb.from(TABLE[col]).delete().eq("id", id);
    if (error) throw wrap(error);
  },

  // Writes many rows in chunks of 400 (later duplicates of the same id win).
  async putMany(items, onProgress) {
    const byTable = new Map();
    for (const [col, obj] of items) {
      const t = TABLE[col];
      if (!byTable.has(t)) byTable.set(t, new Map());
      const row = toRow(col, clean(obj));
      byTable.get(t).set(row.id, row);
    }
    let done = 0;
    for (const [table, map] of byTable) {
      const rows = [...map.values()];
      for (let i = 0; i < rows.length; i += 400) {
        const { error } = await sb.from(table).upsert(rows.slice(i, i + 400));
        if (error) throw wrap(error);
        done += Math.min(400, rows.length - i);
        onProgress?.(Math.min(done, items.length), items.length);
      }
    }
    onProgress?.(items.length, items.length);
  },
};
