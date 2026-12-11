// Dealer Portal (VIEW-ONLY): a registered dealer logs in and sees the live
// status of their own files, smart cards and plate numbers. They cannot
// submit, change or download anything. Data comes from the sanitised
// `dealerView` copies (no costs / profit); the database rules only let a
// dealer read documents tagged with their own dealer id.
import { DEMO_MODE } from "./config.js";
import { esc, icon, toast, openDrawer } from "./ui.js";
import { fmtDate, fmtRs, FILE_STEPS } from "./logic.js";

const { backend } = DEMO_MODE ? await import("./backend-demo.js") : await import("./backend-supabase.js");
const root = document.getElementById("app");
// Keep ?demo=1 / ?app=1 when moving between the dealer and staff screens.
const keepQuery = () => { const q = new URLSearchParams(location.search); const out = new URLSearchParams(); ["demo", "app"].forEach((k) => q.has(k) && out.set(k, q.get(k) || "1")); const s = out.toString(); return s ? `?${s}` : ""; };
const staffUrl = () => `./index.html${keepQuery()}`;
let me = null, files = [], account = null, tab = "pending", q = "", unsub = null;

const CARD_STEPS = ["Not Yet Issued", "In Excise", "In Transit (Post)", "Received at Office", "Delivered to Client"];
const CARD_LABEL = { "Not Yet Issued": "Not issued", "In Excise": "At Excise", "In Transit (Post)": "In post", "Received at Office": "Ready", "Delivered to Client": "Collected" };
const FILE_LABEL = { "Pic Received": "Received", "Sent to Partner": "Processing", "Challan Received": "Challan", "In Excise": "At Excise", "Back from Partner": "Ready", Delivered: "Collected", Completed: "Completed" };

const stepper = (steps, cur, labels) => {
  const i = steps.indexOf(cur);
  return `<div class="stepper" style="--n:${steps.length}">${steps.map((s, k) => `<div class="s ${k <= i ? "done" : ""} ${k === i ? "cur" : ""}">${esc(labels[s] || s)}</div>`).join("")}</div>`;
};
const isDone = (f) => FILE_STEPS.indexOf(f.fileStatus) >= 5;
const isReady = (f) => f.fileStatus === "Back from Partner" || f.cardStatus === "Received at Office";
const cardMoving = (f) => ["In Transit (Post)", "Received at Office"].includes(f.cardStatus);

const TABS = [
  ["pending", "Pending", (f) => !isDone(f)],
  ["ready", "Ready to collect", isReady],
  ["cards", "Cards", (f) => f.cardStatus !== "Delivered to Client"],
  ["plates", "Plate assigned", (f) => f.plateAssigned],
  ["noplate", "Waiting for plate", (f) => !f.plateAssigned],
  ["done", "Completed", isDone],
  ["all", "All records", () => true],
  ["payments", "Payments & balance", null],
];

// ---------- Login ----------
function showLogin(msg = "") {
  root.innerHTML = `<div class="p-hero"><div class="p-wrap" style="padding-bottom:90px"><div class="brand" style="padding:0"><div class="brand-mark">DVR</div><div><div class="brand-name">Dealer Portal</div><div class="brand-sub">Excise DVR Services</div></div></div></div></div>
    <div class="p-wrap p-lift"><div class="card" style="max-width:400px;margin:0 auto"><div class="card-b">
      <h2 style="font-size:20px">Dealer sign in</h2><p class="muted" style="margin:6px 0 18px">Check the status of your files, smart cards and plate numbers. Use the login the office gave you.</p>
      ${msg ? `<div class="alert red" style="margin-bottom:12px">${esc(msg)}</div>` : ""}
      <form class="stack" data-f><label class="field"><span>Email</span><input class="input" type="email" name="email" required autocomplete="username"></label>
        <label class="field"><span>Password</span><input class="input" type="password" name="password" required autocomplete="current-password"></label>
        <button class="btn btn-primary" style="width:100%;height:40px">Sign in</button></form>
      <p style="font-size:13px;margin-bottom:0"><a href="#" data-forgot>Forgot password?</a></p></div></div>
      <div style="max-width:400px;margin:22px auto 0;text-align:center">
        <div class="faint" style="font-size:12.5px;margin-bottom:8px">Office staff?</div>
        <a class="btn" style="width:100%;height:40px;justify-content:center" href="${staffUrl()}">${icon("users")} Office staff / Admin login</a>
      </div></div>`;
  const f = root.querySelector("[data-f]");
  f.onsubmit = async (e) => {
    e.preventDefault();
    f.querySelector("button").disabled = true;
    try { await backend.signIn(f.email.value.trim(), f.password.value); }
    catch (err) { showLogin(/credential|password|not-found/.test(err.code || "") ? "Wrong email or password." : err.message); }
  };
  root.querySelector("[data-forgot]").onclick = async (e) => {
    e.preventDefault();
    if (!f.email.value) return toast("Type your email first", true);
    try { await backend.resetPassword(f.email.value.trim()); toast("Password reset email sent"); } catch (err) { toast(err.message, true); }
  };
}

// ---------- Portal ----------
function render() {
  const T = TABS.find((t) => t[0] === tab) || TABS[0];
  const s = q.trim().toLowerCase();
  const list = (T[2] ? files.filter(T[2]) : []).filter((f) => !s || [f.fileId, f.ownerName, f.makeModel, f.plateNo, f.engineNo, f.chassisNo].some((v) => String(v || "").toLowerCase().includes(s)))
    .sort((a, b) => String(b.receivingDate).localeCompare(String(a.receivingDate)));
  const count = (fn) => files.filter(fn).length;
  const filesDue = files.reduce((a, f) => a + (Number(f.due) || 0), 0);
  const credit = Number(account?.credit) || 0;
  const due = filesDue - credit;

  root.innerHTML = `<div class="p-hero"><div class="p-top-in">
      <div class="brand" style="padding:0"><div class="brand-mark">DVR</div><div><div class="brand-name">Dealer Portal</div><div class="brand-sub">Excise DVR Services</div></div></div>
      <span class="spacer"></span><button class="btn btn-sm" style="background:transparent;color:#fff;border-color:#33485d" data-out>${icon("logout")} Sign out</button></div>
    <div class="p-wrap" style="padding-top:10px"><h1>Assalam o Alaikum, ${esc(me.profile.name)}</h1><p>Live status of every file and smart card you have given us. Updated as soon as the office changes anything.</p></div></div>
    <div class="p-wrap p-lift">
      <div class="grid g4">
        <div class="stat"><div class="label">Total records</div><div class="value">${files.length}</div><div class="foot">${count(isDone)} completed</div></div>
        <div class="stat"><div class="label">Pending</div><div class="value" style="color:var(--amber)">${count((f) => !isDone(f))}</div><div class="foot">${count((f) => !f.plateAssigned)} waiting for plate no.</div></div>
        <div class="stat"><div class="label">Ready to collect</div><div class="value" style="color:var(--brand)">${count(isReady)}</div><div class="foot">${count((f) => f.cardStatus === "Received at Office")} smart card(s)</div></div>
        <div class="stat click" data-tab="payments"><div class="label">Balance due</div><div class="value" style="color:${due > 0 ? "var(--amber)" : "var(--green)"}">${fmtRs(Math.max(0, due))}</div><div class="foot">${credit > 0 ? `Advance credit ${fmtRs(credit)} · ` : ""}<span style="color:var(--brand);font-weight:600">See payments →</span></div></div>
      </div>
      ${count(isReady) ? `<div class="alert green" style="margin-top:14px">${icon("check")}<span><b>${count(isReady)}</b> item(s) are ready. Please come to the office to collect them.</span></div>` : ""}
      <div class="row wrap" style="margin:18px 0 12px">
        <div class="tabs">${TABS.map(([k, l, fn]) => `<button class="tab ${k === tab ? "active" : ""}" data-tab="${k}">${l}${fn ? `<span class="c">${count(fn)}</span>` : ""}</button>`).join("")}</div>
        <span class="spacer"></span>
        ${T[2] ? `<div class="search" style="width:260px">${icon("search")}<input class="input" data-q placeholder="Search name, file, engine, plate…" value="${esc(q)}"></div>` : ""}
      </div>
      ${!T[2] ? paymentsView(filesDue, credit) : list.length ? `<div class="p-cards">${list.map(card).join("")}</div>` : `<div class="card"><div class="empty"><b>Nothing here</b>${q ? "No match for your search." : ""}</div></div>`}
      <p class="hint" style="text-align:center;margin-top:24px">This portal is view-only. For any change, please contact the office.</p>
    </div>`;

  root.querySelector("[data-out]").onclick = () => backend.signOut();
  root.querySelectorAll("[data-tab]").forEach((b) => (b.onclick = () => { tab = b.dataset.tab; render(); }));
  const qi = root.querySelector("[data-q]");
  if (qi) qi.oninput = () => { q = qi.value; render(); const n = root.querySelector("[data-q]"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
  root.querySelectorAll("[data-open]").forEach((c) => (c.onclick = () => details(files.find((f) => f.id === c.dataset.open))));
}

function paymentsView(filesDue, credit) {
  const unpaid = files.filter((f) => Number(f.due) > 0).sort((a, b) => String(a.receivingDate).localeCompare(String(b.receivingDate)));
  const pays = account?.payments || [];
  return `<div class="grid g2" style="align-items:start">
    <div class="card"><div class="card-h"><h3>Files with balance due</h3></div><div class="card-b flush">
      ${unpaid.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>File</th><th>Owner</th><th class="num">Fee</th><th class="num">Paid</th><th class="num">Due</th></tr></thead><tbody>
      ${unpaid.map((f) => `<tr><td><div class="cell-main">${esc(f.fileId)}</div><div class="cell-sub">${fmtDate(f.receivingDate)}</div></td><td>${esc(f.ownerName)}</td><td class="num">${fmtRs(f.fee)}</td><td class="num">${fmtRs(f.paid)}</td><td class="num"><b>${fmtRs(f.due)}</b></td></tr>`).join("")}
      </tbody><tfoot><tr><th colspan="4">Total due on files</th><th class="num">${fmtRs(filesDue)}</th></tr>
      ${credit ? `<tr><th colspan="4">${credit > 0 ? "Less: advance credit" : "Add: extra owed"}</th><th class="num">${fmtRs(Math.abs(credit))}</th></tr><tr><th colspan="4">Balance due</th><th class="num">${fmtRs(Math.max(0, filesDue - credit))}</th></tr>` : ""}</tfoot></table></div>`
        : `<div class="empty"><b>Nothing due</b>${credit > 0 ? `You have ${fmtRs(credit)} advance credit.` : "All your files are paid."}</div>`}</div></div>
    <div class="card"><div class="card-h"><h3>Payments received from you</h3></div><div class="card-b flush">
      ${pays.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Date</th><th>Method</th><th>Paid for</th><th class="num">Amount</th></tr></thead><tbody>
      ${pays.map((p) => `<tr><td>${fmtDate(p.date)}</td><td>${esc(p.method)}</td><td>${p.reversal ? "Correction (reversed)" : (p.files || []).map((x) => `${esc(x.fileId)} ${fmtRs(x.amount)}`).join(" · ") || "Advance"}${p.reversed ? ' <span class="badge b-gray">reversed</span>' : ""}</td>
        <td class="num" style="color:${p.amount < 0 ? "var(--red)" : "inherit"}">${fmtRs(p.amount)}</td></tr>`).join("")}</tbody></table></div>`
        : `<div class="empty"><b>No payments recorded yet</b></div>`}</div></div></div>`;
}

function card(f) {
  return `<div class="p-file" data-open="${esc(f.id)}">
    <div class="top"><div><h4>${esc(f.ownerName)}</h4><div class="meta">${esc(f.fileId)} · ${esc(f.makeModel || "")}</div></div>
      ${isReady(f) ? '<span class="badge b-brand">Ready</span>' : isDone(f) ? '<span class="badge b-green">Done</span>' : '<span class="badge b-blue">In progress</span>'}</div>
    ${stepper(FILE_STEPS.slice(0, 6), f.fileStatus === "Completed" ? "Delivered" : f.fileStatus, FILE_LABEL)}
    <div class="p-row"><span class="faint">Plate number</span>${f.plateAssigned ? `<b style="letter-spacing:.03em">${esc(f.plateNo)}</b>` : '<span class="badge b-amber">Waiting</span>'}</div>
    <div class="p-row"><span class="faint">Smart card</span><b>${esc(CARD_LABEL[f.cardStatus] || f.cardStatus)}</b></div>
    ${f.platesStatus && f.platesStatus !== "N/A" ? `<div class="p-row"><span class="faint">Number plates</span><b>${esc(CARD_LABEL[f.platesStatus] || f.platesStatus)}</b></div>` : ""}
    <div class="p-row"><span class="faint">Received</span><b>${fmtDate(f.receivingDate)}</b></div>
    ${f.due > 0 ? `<div class="p-row"><span class="faint">Balance due</span><b style="color:var(--amber)">${fmtRs(f.due)}</b></div>` : ""}
  </div>`;
}

function details(f) {
  openDrawer({
    title: `${esc(f.fileId)} · ${esc(f.ownerName)}`,
    body: `<div class="section"><div class="section-t">File</div>${stepper(FILE_STEPS.slice(0, 6), f.fileStatus === "Completed" ? "Delivered" : f.fileStatus, FILE_LABEL)}
        ${f.fileCollectedOn ? `<p class="hint">Collected on ${fmtDate(f.fileCollectedOn)}</p>` : ""}</div>
      <div class="section"><div class="section-t">Smart card</div>${stepper(CARD_STEPS, f.cardStatus, CARD_LABEL)}
        ${f.cardCollectedOn ? `<p class="hint">Collected on ${fmtDate(f.cardCollectedOn)}</p>` : ""}</div>
      <div class="section"><div class="section-t">Details</div><dl class="kv">
        <dt>Owner</dt><dd>${esc(f.ownerName)} ${f.fatherName ? `<span class="faint">s/o ${esc(f.fatherName)}</span>` : ""}</dd>
        <dt>Vehicle</dt><dd>${esc(f.makeModel || "—")}</dd>
        <dt>Plate number</dt><dd>${f.plateAssigned ? `<b>${esc(f.plateNo)}</b>${f.plateAssignedOn ? ` <span class="faint">(assigned ${fmtDate(f.plateAssignedOn)})</span>` : ""}` : "Not assigned yet"}</dd>
        <dt>Engine</dt><dd>${esc(f.engineNo || "—")}</dd><dt>Chassis</dt><dd>${esc(f.chassisNo || "—")}</dd>
        <dt>Received</dt><dd>${fmtDate(f.receivingDate)} · ${f.docsMode === "physical" ? "Physical file at office" : "Photos only — physical file pending"}</dd>
        <dt>Fee</dt><dd>${fmtRs(f.fee)} · paid ${fmtRs(f.paid)} · <b>due ${fmtRs(f.due)}</b></dd></dl></div>
      ${(f.history || []).length ? `<div class="section"><div class="section-t">Updates</div><ul class="timeline">${f.history.map((h) => `<li><div>${esc(h.text)}</div><div class="at">${esc(h.at)}</div></li>`).join("")}</ul></div>` : ""}`,
  });
}

// ---------- Boot ----------
root.innerHTML = `<div class="center-screen"><div class="spinner"></div></div>`;
backend.onAuth((user) => {
  unsub?.(); unsub = null;
  if (!user) return showLogin();
  if (!user.profile || user.profile.active === false) return showLogin("This account does not have dealer portal access.");
  if (user.profile.role !== "dealer") {
    location.replace(staffUrl()); // staff → straight to the office system
    return;
  }
  me = user;
  unsub = backend.listenWhere("dealerView", "dealerKey", user.profile.dealerId, (list) => {
    account = list.find((x) => x.kind === "account") || null;
    files = list.filter((x) => x.kind !== "account");
    render();
  }, (e) => console.warn(e));
  render();
});
