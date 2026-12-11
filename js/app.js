// App entry: picks the backend, handles login / first-time setup, renders the
// shell and routes between pages (#/dashboard, #/files, ...).
import { DEMO_MODE, APP_VERSION } from "./config.js";
import { store, start, stop, subscribe, can, role, ROLES } from "./store.js";
import { esc, icon, toast, openModal, setRevealed, isRevealed } from "./ui.js";
import * as L from "./logic.js";

const { backend } = DEMO_MODE ? await import("./backend-demo.js") : await import("./backend-supabase.js");
window.__backend = backend;

const ROUTES = [
  { group: "Work" },
  { path: "dashboard", label: "Dashboard", icon: "dashboard", mod: "./views/dashboard.js" },
  { path: "files", label: "Files", icon: "files", mod: "./views/files.js", count: () => store.state.records.filter((r) => r.tracking?.fileStatus !== "Delivered" && r.tracking?.fileStatus !== "Completed").length },
  { path: "collection", label: "Collection & receiving", icon: "download", mod: "./views/collection.js", count: () => store.state.records.filter((r) => r.tracking?.fileStatus === "In Excise").length },
  { path: "movements", label: "Movement log", icon: "arrow", mod: "./views/movements.js" },
  { path: "plates", label: "Plate numbers", icon: "prices", mod: "./views/plates.js", count: () => store.state.records.filter((r) => !String(r.plateNo || "").trim() || String(r.plateNo).toUpperCase() === "PENDING ALLOTMENT").length },
  { path: "whatsapp", label: "WhatsApp", icon: "whatsapp", mod: "./views/whatsapp.js" },
  { path: "sheets", label: "Print sheets", icon: "print", mod: "./views/sheets.js" },
  { group: "Money", perm: "money" },
  { path: "dealers", label: "Dealers", icon: "dealers", mod: "./views/dealers.js" },
  { path: "partner", label: "Partner khata", icon: "partner", mod: "./views/partner.js", perm: "money" },
  { path: "cashbook", label: "Cash book", icon: "clock", mod: "./views/cashbook.js", perm: "money" },
  { path: "reports", label: "Earnings", icon: "reports", mod: "./views/reports.js", perm: "money" },
  { path: "checks", label: "Check totals", icon: "check", mod: "./views/checks.js", perm: "money", warn: true, count: () => L.fileChecks(store.state.records, store.state.settings).filter((x) => x.probs.some((p) => p.level === "error")).length },
  { group: "Setup" },
  { path: "prices", label: "Price list", icon: "prices", mod: "./views/prices.js", perm: "money" },
  { path: "settings", label: "Settings", icon: "settings", mod: "./views/settings.js", perm: "admin" },
  { path: "users", label: "Users & access", icon: "users", mod: "./views/users.js", perm: "admin" },
  { path: "data", label: "Data & backup", icon: "data", mod: "./views/data.js", perm: "money" },
];

const root = document.getElementById("app");
const allowed = (r) => !r.perm || can(r.perm);

// ---------- Auth screens ----------
function authLayout(inner) {
  root.innerHTML = `<div class="auth">
    <div class="auth-art"><div class="brand" style="padding:0"><div class="brand-mark">DVR</div><div><div class="brand-name">Excise DVR Services</div><div class="brand-sub">Vehicle registration management</div></div></div>
      <div><h2>Every file, card and rupee — in one place.</h2><p>Track files from intake to delivery, keep dealer and partner accounts straight, and keep customers and dealers updated automatically.</p></div>
      <div class="brand-sub">v${APP_VERSION}</div></div>
    <div class="auth-form"><div class="auth-card">${inner}</div></div></div>`;
}

function showLogin(msg = "") {
  authLayout(`<div class="brand" style="padding:0 0 18px"><div class="brand-mark">DVR</div><div><div class="brand-name" style="color:inherit">Excise DVR Services</div><div class="brand-sub">Office system</div></div></div>
    <h1>Office staff / Admin sign in</h1><p class="muted" style="margin:0 0 20px">Admin, Officer and Data entry accounts.</p>
    ${msg ? `<div class="alert red" style="margin-bottom:14px">${esc(msg)}</div>` : ""}
    <form class="stack" data-login>
      <label class="field"><span>Email</span><input class="input" type="email" name="email" required autocomplete="username"></label>
      <label class="field"><span>Password</span><input class="input" type="password" name="password" required autocomplete="current-password"></label>
      <button class="btn btn-primary" style="width:100%;height:40px">Sign in</button>
    </form>
    <p style="margin-top:14px;font-size:13px"><a href="#" data-forgot>Forgot password?</a></p>
    <a class="btn" style="width:100%;height:40px;justify-content:center;margin-top:8px" href="dealer.html${location.search}">← Back to dealer login</a>`);
  const f = root.querySelector("[data-login]");
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector("button");
    btn.disabled = true; btn.textContent = "Signing in…";
    try { await backend.signIn(f.email.value.trim(), f.password.value); }
    catch (err) { showLogin(friendlyAuthError(err)); }
  };
  root.querySelector("[data-forgot]").onclick = async (e) => {
    e.preventDefault();
    const email = f.email.value.trim();
    if (!email) return toast("Type your email first", true);
    try { await backend.resetPassword(email); toast("Password reset email sent"); } catch (err) { toast(friendlyAuthError(err), true); }
  };
}

function showSetup() {
  authLayout(`<h1>First-time setup</h1><p class="muted" style="margin:0 0 20px">No admin exists yet. Create the owner's admin account — you can add staff after.</p>
    <form class="stack" data-setup>
      <label class="field"><span>Your name</span><input class="input" name="name" required></label>
      <label class="field"><span>Email</span><input class="input" type="email" name="email" required></label>
      <label class="field"><span>Password (min 8 characters)</span><input class="input" type="password" name="password" minlength="8" required></label>
      <button class="btn btn-primary" style="width:100%;height:40px">Create admin account</button>
    </form>`);
  const f = root.querySelector("[data-setup]");
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector("button"); btn.disabled = true; btn.textContent = "Creating…";
    try { await backend.createFirstAdmin({ name: f.name.value.trim(), email: f.email.value.trim(), password: f.password.value }); }
    catch (err) { toast(friendlyAuthError(err), true); btn.disabled = false; btn.textContent = "Create admin account"; }
  };
}

function showMessage(title, text) {
  authLayout(`<h1>${esc(title)}</h1><p class="muted">${text}</p><button class="btn" data-out>${icon("logout")} Sign out</button>`);
  root.querySelector("[data-out]").onclick = () => backend.signOut();
}

function friendlyAuthError(err) {
  const c = err?.code || "";
  if (c.includes("invalid-credential") || c.includes("wrong-password") || c.includes("user-not-found")) return "Wrong email or password.";
  if (c.includes("too-many-requests")) return "Too many attempts. Wait a few minutes and try again.";
  if (c.includes("email-already-in-use")) return "That email already has an account.";
  if (c.includes("weak-password")) return "Password is too weak (use at least 8 characters).";
  if (c.includes("confirm-email")) return err.message;
  if (c.includes("network")) return "No internet connection.";
  if (c.includes("operation-not-allowed")) return "Email sign-up/sign-in is switched off in Supabase (Authentication → Sign In / Providers → Email).";
  return err?.message || "Something went wrong.";
}

// ---------- Shell ----------
let current = { path: null, mod: null };
function renderShell() {
  const p = store.user.profile;
  const initials = (p.name || store.user.email || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  root.innerHTML = `<div class="shell">
    <aside class="sidebar">
      <div class="brand"><div class="brand-mark">DVR</div><div><div class="brand-name" data-agency>${esc(store.state.settings.agencyTitle)}</div><div class="brand-sub">${esc(store.state.settings.region || "")}</div></div></div>
      <nav class="nav" data-nav></nav>
      <div class="side-foot">
        <div class="side-user"><div class="avatar">${esc(initials)}</div><div style="min-width:0;flex:1"><div class="name">${esc(p.name || store.user.email)}</div><div class="brand-sub">${esc(ROLES[p.role]?.label || p.role)}</div></div>
          <button class="btn btn-ghost btn-icon" style="color:#8fa1b3" data-out title="Sign out">${icon("logout")}</button></div>
        <div class="sync"><span class="dot" data-dot></span><span data-sync></span></div>
      </div>
    </aside>
    <div class="main">
      <header class="topbar"><button class="btn btn-ghost btn-icon menu-btn" data-menu>${icon("menu")}</button>
        <div><h1 data-title></h1></div><span class="spacer"></span>
        ${can("money") ? `<button class="btn" data-privacy></button>` : ""}
        <button class="btn btn-primary" data-new>${icon("plus")} <span>New file</span></button></header>
      <main class="content" data-view></main>
    </div></div>`;
  root.querySelector("[data-out]").onclick = () => { stop(); backend.signOut(); };
  root.querySelector("[data-menu]").onclick = () => root.querySelector(".shell").classList.toggle("nav-open");
  root.querySelector("[data-new]").onclick = async () => (await import("./views/record-form.js")).openRecordForm();
  root.querySelector("[data-privacy]")?.addEventListener("click", togglePrivacy);
  root.querySelector(".sidebar").addEventListener("click", (e) => { if (e.target.closest("a")) root.querySelector(".shell").classList.remove("nav-open"); });
  updateChrome();
}

function updateChrome() {
  const nav = root.querySelector("[data-nav]");
  if (!nav) return;
  const path = (location.hash.slice(2).split("?")[0] || "dashboard").split("/")[0];
  const visible = ROUTES.filter(allowed);
  nav.innerHTML = visible.map((r, i) => {
    if (r.group) return visible[i + 1] && !visible[i + 1].group ? `<div class="nav-group">${r.group}</div>` : "";
    const c = r.count ? r.count() : 0;
    return `<a href="#/${r.path}" class="${r.path === path ? "active" : ""}">${icon(r.icon)}<span>${r.label}</span>${c ? `<span class="count ${r.warn ? "warn" : ""}">${c}</span>` : ""}</a>`;
  }).join("");
  root.querySelector("[data-agency]").textContent = store.state.settings.agencyTitle;
  const online = navigator.onLine;
  root.querySelector("[data-dot]").className = `dot ${online ? "" : "off"}`;
  root.querySelector("[data-sync]").textContent = backend.kind === "demo" ? "Demo mode — data stays in this browser" : online ? "Synced with cloud" : "Offline — reconnect to save changes";
  const pb = root.querySelector("[data-privacy]");
  if (pb) pb.innerHTML = `${icon(isRevealed() ? "eye" : "eyeOff")} <span>${isRevealed() ? "Money shown" : "Money hidden"}</span>`;
}

function togglePrivacy() {
  if (isRevealed()) return setRevealed(false);
  const pin = String(store.state.settings.privacyPin || "");
  if (!pin) return setRevealed(true);
  const m = openModal({
    title: "Show money figures",
    body: `<label class="field"><span>Enter PIN</span><input class="input" type="password" inputmode="numeric" data-pin autofocus></label><p class="hint">Figures hide again automatically after 2 minutes.</p>`,
    footer: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-ok>Show</button>`,
  });
  const input = m.el.querySelector("[data-pin]");
  const ok = () => { if (input.value === pin) { m.close(); setRevealed(true); } else { toast("Wrong PIN", true); input.select(); } };
  m.el.querySelector("[data-ok]").onclick = ok;
  input.onkeydown = (e) => e.key === "Enter" && ok();
  setTimeout(() => input.focus(), 30);
}

async function route() {
  if (!store.user) return;
  const [pathPart, qs] = location.hash.slice(2).split("?");
  const parts = (pathPart || "dashboard").split("/");
  let r = ROUTES.find((x) => x.path === parts[0] && allowed(x));
  if (!r) { r = ROUTES.find((x) => x.path === "dashboard"); }
  const params = new URLSearchParams(qs || "");
  if (parts[1]) params.set("id", decodeURIComponent(parts[1]));
  const view = root.querySelector("[data-view]");
  if (!view) return;
  if (!store.ready) { view.innerHTML = `<div class="center-screen" style="min-height:300px"><div class="spinner"></div></div>`; return; }
  const mod = await import(r.mod);
  current = { path: r.path, mod, params };
  root.querySelector("[data-title]").textContent = typeof mod.title === "function" ? mod.title(params) : mod.title;
  try { mod.render(view, params); } catch (e) { console.error(e); view.innerHTML = `<div class="alert red">This page failed to load: ${esc(e.message)}</div>`; }
  updateChrome();
}

let raf = 0;
const rerender = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => {
  // Don't redraw a page while the user is typing in it.
  const a = document.activeElement;
  if (a && root.querySelector("[data-view]")?.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) { updateChrome(); return; }
  route();
}); };

subscribe(rerender);
window.addEventListener("hashchange", () => { window.scrollTo(0, 0); route(); });
window.addEventListener("online", updateChrome);
window.addEventListener("offline", updateChrome);
document.addEventListener("privacy", rerender);
document.addEventListener("toggle-privacy", togglePrivacy);

// ---------- Boot ----------
root.innerHTML = `<div class="center-screen"><div class="spinner"></div></div>`;
backend.onAuth(async (user) => {
  if (!user) {
    stop(); store.user = null;
    return (await backend.bootstrapNeeded()) ? showSetup() : showLogin();
  }
  const p = user.profile;
  if (!p) return showMessage("No access yet", "Your login works, but the admin has not given this account access. Ask the admin to add you under <b>Users & access</b>.");
  if (p.active === false) return showMessage("Account disabled", "This account has been disabled by the admin.");
  if (p.role === "dealer") { location.href = "dealer.html" + location.search; return; }
  const firstStart = !store.user || store.user.uid !== user.uid || role() !== p.role;
  store.user = user;
  if (firstStart) { start(backend, user); renderShell(); }
  route();
});
