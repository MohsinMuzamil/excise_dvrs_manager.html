// Demo backend: same interface as backend-supabase.js, but data stays in this
// browser's localStorage. Open the site with ?demo=1 to use it.
const KEY = "dvrs_demo_v5";
const COLS = ["records", "dealers", "dealerPayments", "partnerPayments", "dealerBills", "messageHistory", "users", "tracking", "dealerView", "movements"];

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (s) { COLS.forEach((c) => (s[c] = s[c] || {})); s.config = s.config || {}; return s; }
  } catch { /* ignore */ }
  const s = { config: {} };
  COLS.forEach((c) => (s[c] = {}));
  s.users["demo-admin"] = { id: "demo-admin", name: "Demo Admin", email: "demo@example.com", role: "admin", active: true };
  return s;
}

let state = load();
const listeners = [];
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* full */ } };
const emit = (col) => listeners.forEach(({ cols, cb }) => {
  if (!cols.includes(col)) return;
  cb(col, col === "config" ? { ...state.config } : Object.values(state[col] || {}).map((o) => ({ ...o })));
});

export const backend = {
  kind: "demo",
  onAuth(cb) {
    const role = new URLSearchParams(location.search).get("role") || "admin";
    const q = new URLSearchParams(location.search);
    const dealerId = q.get("dealer") || Object.keys(state.dealers)[0] || "";
    const profile = location.pathname.endsWith("dealer.html")
      ? { name: state.dealers[dealerId]?.name || "Demo dealer", role: "dealer", dealerId, active: true }
      : { ...state.users["demo-admin"], role };
    setTimeout(() => cb({ uid: "demo-admin", email: "demo@example.com", profile }), 0);
    return () => {};
  },
  signIn: async () => {},
  signOut: async () => { location.href = location.pathname; },
  resetPassword: async () => {},
  bootstrapNeeded: async () => false,
  createFirstAdmin: async () => {},
  async createStaff({ name, email, role, dealerId = "" }) {
    const id = `demo-${Date.now()}`;
    state.users[id] = { id, name, email, role, active: true, createdAt: Date.now(), ...(dealerId ? { dealerId } : {}) };
    save(); emit("users");
    return id;
  },
  async updateLogin({ uid, email }) {
    const em = String(email || "").trim().toLowerCase();
    if (Object.values(state.users).some((u) => u.id !== uid && String(u.email || "").toLowerCase() === em)) throw new Error("That email already has an account");
    if (state.users[uid]) state.users[uid].email = em;
    save(); emit("users");
  },
  listen(cols, cb) {
    const entry = { cols, cb };
    listeners.push(entry);
    setTimeout(() => cols.forEach(emit), 0);
    return () => listeners.splice(listeners.indexOf(entry), 1);
  },
  listenWhere(col, field, value, cb) {
    const entry = { cols: [col], cb: (c, list) => cb(list.filter((o) => o[field] === value)) };
    listeners.push(entry);
    setTimeout(() => emit(col), 0);
    return () => listeners.splice(listeners.indexOf(entry), 1);
  },
  async put(col, obj) {
    const copy = JSON.parse(JSON.stringify(obj));
    if (col === "config") state.config[obj.id] = copy;
    else state[col][obj.id] = copy;
    save(); emit(col);
  },
  async remove(col, id) {
    if (col === "config") delete state.config[id];
    else delete state[col][id];
    save(); emit(col);
  },
  async putMany(items, onProgress) {
    const touched = new Set();
    items.forEach(([col, obj]) => {
      const copy = JSON.parse(JSON.stringify(obj));
      if (col === "config") state.config[obj.id] = copy;
      else state[col][obj.id] = copy;
      touched.add(col);
    });
    save();
    touched.forEach(emit);
    onProgress?.(items.length, items.length);
  },
  async get(col, id) { return state[col]?.[id] ? { ...state[col][id] } : null; },
  resetDemo() { localStorage.removeItem(KEY); state = load(); COLS.concat("config").forEach(emit); },
};
