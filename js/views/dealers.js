import * as L from "../logic.js";
import { store, can, saveDealer, deleteDealer, receiveDealerPayment, reverseDealerPayment, editDealerPayment, deleteDealerPayment, createDealerLogin, changeDealerLogin, dealerByName, syncDealerAccount } from "../store.js";
import { esc, icon, openModal, toast, confirmBox, printHtml, busy } from "../ui.js";
import { recordTable, bindRowOpen, S, sendDealerMessage, docHead, composeWhatsApp, dealerMobile } from "./common.js";

export const title = (p) => (p.get("id") ? p.get("id") : "Dealers");

export function render(el, params) {
  const id = params.get("id");
  if (id) return renderLedger(el, id, params);
  const { dealers, records } = S();
  const rows = dealers.map((d) => {
    const recs = L.dealerRecords(records, d.name);
    const s = L.summarize(recs);
    s.credit = L.dealerCredit(S().dealerPayments, d.name);
    s.totalDue = s.totalDue - s.credit; // net of unused credit
    return { d, recs, s, active: recs.filter((r) => !L.isCompleted(r)).length, ready: recs.filter(L.isReadyForPickup).length };
  }).sort((a, b) => b.s.totalDue - a.s.totalDue);
  const totalDue = rows.reduce((s, x) => s + x.s.totalDue, 0);

  el.innerHTML = `
    <div class="row wrap" style="margin-bottom:12px"><div class="muted">${dealers.length} dealer(s) · ${can("money") ? `total balance due <b>${L.fmtRs(totalDue)}</b>` : ""}</div><span class="spacer"></span>
      <button class="btn btn-primary" data-add>${icon("plus")} Add dealer</button></div>
    <div class="card"><div class="card-b flush">${rows.length ? `<div class="table-wrap"><table class="t"><thead><tr>
      <th>Dealer</th><th>Mobile</th><th class="num">Active</th><th class="num">Ready</th>${can("money") ? '<th class="num">Billed</th><th class="num">Balance due</th>' : ""}<th>Portal</th></tr></thead><tbody>
      ${rows.map(({ d, s, active, ready }) => `<tr class="click" data-go="${esc(d.name)}">
        <td><div class="cell-main">${esc(d.name)}</div><div class="cell-sub">${esc(d.city || "")}</div></td>
        <td>${esc(d.mobile || "—")}</td><td class="num">${active}</td><td class="num">${ready ? `<span class="badge b-brand">${ready}</span>` : "0"}</td>
        ${can("money") ? `<td class="num">${L.fmtRs(s.totalFee)}</td><td class="num" style="color:${s.totalDue ? "var(--amber)" : "inherit"};font-weight:600">${L.fmtRs(s.totalDue)}</td>` : ""}
        <td>${d.portalEmail ? '<span class="badge b-green">Active</span>' : '<span class="badge b-gray">No login</span>'}</td></tr>`).join("")}
      </tbody></table></div>` : `<div class="empty"><b>No dealers yet</b>Dealers are added automatically when you save a dealer file.</div>`}</div></div>`;

  el.querySelectorAll("[data-go]").forEach((tr) => (tr.onclick = () => (location.hash = `#/dealers/${encodeURIComponent(tr.dataset.go)}`)));
  el.querySelector("[data-add]").onclick = () => editDealer();
}

export function editDealer(d = null) {
  const m = openModal({
    title: d ? `Edit ${esc(d.name)}` : "Add dealer",
    body: `<form class="grid g2" data-f>
      <label class="field"><span>Name / showroom *</span><input class="input" name="name" value="${esc(d?.name || "")}" required ${d ? "readonly title='Name is linked to files'" : ""}></label>
      <label class="field"><span>Mobile (WhatsApp)</span><input class="input" name="mobile" value="${esc(d?.mobile || "")}" placeholder="03xxxxxxxxx"></label>
      <label class="field"><span>City</span><input class="input" name="city" value="${esc(d?.city || "")}"></label>
      <label class="field"><span>Default discount (Rs.)</span><input class="input" type="number" min="0" name="defaultDiscount" value="${esc(d?.defaultDiscount || "")}"></label>
      <label class="field" style="grid-column:1/-1"><span>Notes</span><input class="input" name="notes" value="${esc(d?.notes || "")}"></label></form>`,
    footer: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-save>Save</button>`,
  });
  m.el.querySelector("[data-save]").onclick = async (e) => {
    const f = m.el.querySelector("[data-f]");
    const name = f.name.value.trim();
    if (!name) return toast("Enter a name", true);
    if (!d && dealerByName(name)) return toast("A dealer with this name already exists", true);
    await busy(e.currentTarget, () => saveDealer({ ...(d || { id: L.uid("dlr") }), name, mobile: f.mobile.value.trim(), city: f.city.value.trim(), defaultDiscount: L.num(f.defaultDiscount.value), notes: f.notes.value.trim() }));
    m.close(); toast("Dealer saved");
  };
}

function portalAccess(d) {
  const m = openModal({
    title: `Dealer portal login — ${esc(d.name)}`,
    body: d.portalEmail
      ? `<div class="alert green">This dealer can log in at <b>dealer.html</b> with <b>${esc(d.portalEmail)}</b>.</div><p class="hint">To block access, disable the login under Users & access.</p>
      <div class="hidden" data-edit-box><form class="stack" data-ef>
        <label class="field"><span>New login email</span><input class="input" type="email" name="email" required value="${esc(d.portalEmail)}"></label>
        <label class="field"><span>New password (optional — leave blank to keep the current one)</span><input class="input" name="password" minlength="8" placeholder="Leave blank to keep"></label>
      </form><p class="hint">The dealer will log in with the new email from now on. The old email stops working immediately.</p></div>`
      : `<p class="muted" style="margin-top:0">Create a login so ${esc(d.name)} can <b>view</b> the status of their own files, cards and plate numbers. The portal is view-only — they can't change, submit or download anything, and never see other dealers or your costs.</p>
      <form class="stack" data-f><label class="field"><span>Dealer email</span><input class="input" type="email" name="email" required></label>
      <label class="field"><span>Temporary password (min 8)</span><input class="input" name="password" minlength="8" value="${Math.random().toString(36).slice(2, 10)}"></label></form>`,
    footer: d.portalEmail ? `<button class="btn" data-close>Close</button><button class="btn btn-primary" data-edit-login>Change email / password</button><button class="btn btn-primary hidden" data-update>Save changes</button>` : `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-save>Create login</button>`,
  });
  m.el.querySelector("[data-edit-login]")?.addEventListener("click", (e) => {
    m.el.querySelector("[data-edit-box]").classList.remove("hidden");
    m.el.querySelector("[data-update]").classList.remove("hidden");
    e.currentTarget.classList.add("hidden");
    m.el.querySelector("[data-ef]").email.select();
  });
  m.el.querySelector("[data-update]")?.addEventListener("click", async (e) => {
    const f = m.el.querySelector("[data-ef]");
    const email = f.email.value.trim().toLowerCase(), password = f.password.value;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast("Enter a valid email address", true);
    if (password && password.length < 8) return toast("New password must be 8+ characters (or leave it blank)", true);
    if (email === String(d.portalEmail).toLowerCase() && !password) return toast("Nothing to change", true);
    try {
      await busy(e.currentTarget, () => changeDealerLogin({ dealer: d, email, password }));
      m.close();
      const link = new URL("dealer.html", location.href).href.split("?")[0];
      openModal({ title: "Login updated", body: `<p>Send the new details to <b>${esc(d.name)}</b>:</p><pre class="section" style="white-space:pre-wrap;font-size:13px">Dealer portal: ${esc(link)}\nEmail: ${esc(email)}\nPassword: ${password ? esc(password) : "(unchanged)"}</pre>`, footer: `<button class="btn" data-close>Done</button>` });
    } catch (err) { toast(err.message || String(err), true); }
  });
  m.el.querySelector("[data-save]")?.addEventListener("click", async (e) => {
    const f = m.el.querySelector("[data-f]");
    if (!f.email.value || f.password.value.length < 8) return toast("Enter an email and an 8+ character password", true);
    try {
      await busy(e.currentTarget, () => createDealerLogin({ dealer: d, email: f.email.value.trim(), password: f.password.value }));
      m.close();
      const link = new URL("dealer.html", location.href).href.split("?")[0];
      openModal({ title: "Login created", body: `<p>Send these details to <b>${esc(d.name)}</b>:</p><pre class="section" style="white-space:pre-wrap;font-size:13px">Dealer portal: ${esc(link)}\nEmail: ${esc(f.email.value)}\nPassword: ${esc(f.password.value)}</pre>`, footer: `<button class="btn" data-close>Done</button>` });
    } catch (err) { toast(err.message || String(err), true); }
  });
}

function renderLedger(el, name, params) {
  const d = dealerByName(name) || { name, mobile: "", id: "" };
  const from = params.get("from") || "", to = params.get("to") || "";
  const all = L.dealerRecords(S().records, name);
  const inRange = L.dealerRecords(S().records, name, from, to);
  const s = L.summarize(all);
  const credit = L.dealerCredit(S().dealerPayments, name);
  const ready = all.filter(L.isReadyForPickup);
  const pays = S().dealerPayments.filter((p) => String(p.dealerName).toLowerCase() === name.toLowerCase());
  const money = can("money");

  el.innerHTML = `
    <div class="row wrap" style="margin-bottom:14px"><a class="btn btn-ghost btn-sm" href="#/dealers">← All dealers</a><span class="spacer"></span>
      ${dealerByName(name) ? `<button class="btn btn-sm" data-edit>${icon("edit")} Edit</button>` : ""}
      ${can("admin") && d.id ? `<button class="btn btn-sm" data-portal>${icon("users")} Portal login</button>` : ""}
      ${can("delete") && d.id && !all.length ? `<button class="btn btn-sm btn-danger" data-del>${icon("trash")}</button>` : ""}</div>
    <div class="grid g4">
      <div class="stat"><div class="label">Files</div><div class="value">${all.length}</div><div class="foot">${all.filter((r) => !L.isCompleted(r)).length} active · ${esc(d.mobile || "no mobile")}</div></div>
      <div class="stat"><div class="label">Ready for pickup</div><div class="value" style="color:var(--brand)">${ready.length}</div><div class="foot">${ready.length ? `<a href="#" data-pickup>Send pickup list on WhatsApp</a>` : "—"}</div></div>
      ${money ? `<div class="stat"><div class="label">Billed / received</div><div class="value">${L.fmtRs(s.totalFee)}</div><div class="foot">${L.fmtRs(s.totalPaid)} received</div></div>
      <div class="stat"><div class="label">Balance due</div><div class="value" style="color:var(--amber)">${L.fmtRs(s.totalDue - credit)}</div><div class="foot">${s.unpaid} unpaid · ${s.partial} partial${credit ? ` · ${credit > 0 ? "credit" : "owes extra"} ${L.fmtRs(Math.abs(credit))}` : ""}</div></div>` : ""}
    </div>
    ${summaryPanel(name, all, params)}
    <div class="card" style="margin-top:16px"><div class="card-h"><h3>Files</h3><span class="spacer"></span>
      <input class="input" type="date" data-from value="${from}" style="width:150px"><span class="faint">to</span><input class="input" type="date" data-to value="${to}" style="width:150px">
      ${money ? `<button class="btn btn-sm" data-statement>${icon("print")} Statement</button><button class="btn btn-sm btn-primary" data-pay>Receive payment</button>` : ""}</div>
      <div class="card-b flush" data-rows>${recordTable(inRange, { showDealer: false })}</div></div>
    ${money ? `<div class="card" style="margin-top:16px"><div class="card-h"><h3>Payments</h3></div><div class="card-b flush">
      ${pays.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Date</th><th>Method</th><th>Note</th><th class="num">Amount</th><th></th></tr></thead><tbody>
      ${pays.map((p) => `<tr><td>${L.fmtDate(p.date)}</td><td>${esc(p.method)}</td><td>${esc(p.note)}${p.reversed ? ' <span class="badge b-gray">reversed</span>' : ""}${p.editedAt ? ' <span class="badge b-gray">edited</span>' : ""}<div class="cell-sub">${(p.allocations || []).map((a) => `${esc(a.fileId)} ${L.fmtRs(a.amount)}`).join(" · ")}</div></td>
        <td class="num" style="color:${p.amount < 0 ? "var(--red)" : "inherit"}">${L.fmtRs(p.amount)}</td>
        <td class="right" style="white-space:nowrap">${!p.reversed && p.source !== "reversal" ? `<button class="btn btn-sm btn-ghost" data-dedit="${esc(p.id)}">${icon("edit")} Edit</button>` : ""}${can("delete") && !p.reversed && p.source !== "reversal" ? `<button class="btn btn-sm btn-ghost" data-ddel="${esc(p.id)}" title="Delete">${icon("trash")}</button>` : ""}</td></tr>`).join("")}
      </tbody></table></div>` : `<div class="empty">No payments recorded.</div>`}</div></div>` : ""}`;

  bindRowOpen(el.querySelector("[data-rows]"));
  el.querySelectorAll("[data-uprows]").forEach(bindRowOpen);
  if (money && d.id && pays.length) syncDealerAccount(name); // keep the Dealer Portal's payment list up to date
  const repGo = () => { const p = new URLSearchParams(params); p.delete("id"); p.set("rf", el.querySelector("[data-rf]").value); p.set("rt", el.querySelector("[data-rt]").value); location.hash = `#/dealers/${encodeURIComponent(name)}?${p}`; };
  el.querySelector("[data-rf]").onchange = repGo;
  el.querySelector("[data-rt]").onchange = repGo;
  el.querySelector("[data-rtoday]").onclick = () => { el.querySelector("[data-rf]").value = L.todayISO(); el.querySelector("[data-rt]").value = L.todayISO(); repGo(); };
  el.querySelector("[data-report]").onclick = () => sendDailyReport(name, all, el.querySelector("[data-rf]").value || L.todayISO(), el.querySelector("[data-rt]").value || el.querySelector("[data-rf]").value || L.todayISO());
  const setRange = () => { location.hash = `#/dealers/${encodeURIComponent(name)}?from=${el.querySelector("[data-from]").value}&to=${el.querySelector("[data-to]").value}`; };
  el.querySelector("[data-from]").onchange = setRange;
  el.querySelector("[data-to]").onchange = setRange;
  el.querySelector("[data-edit]")?.addEventListener("click", () => editDealer(d));
  el.querySelector("[data-portal]")?.addEventListener("click", () => portalAccess(d));
  el.querySelector("[data-del]")?.addEventListener("click", async () => {
    if (await confirmBox({ title: "Delete dealer?", text: `Remove ${esc(name)} from the directory?`, danger: true, okLabel: "Delete" })) { await deleteDealer(d.id); location.hash = "#/dealers"; }
  });
  el.querySelector("[data-pickup]")?.addEventListener("click", (e) => { e.preventDefault(); sendDealerMessage("pickup", name, ready); });
  el.querySelector("[data-pay]")?.addEventListener("click", () => payModal(name, s.totalDue, credit));
  el.querySelector("[data-statement]")?.addEventListener("click", () => printStatement(name, inRange, from, to, all, credit));
  el.querySelectorAll("[data-dedit]").forEach((b) => (b.onclick = () => editDealerPayModal(pays.find((x) => x.id === b.dataset.dedit))));
  el.querySelectorAll("[data-ddel]").forEach((b) => (b.onclick = async () => {
    const p = pays.find((x) => x.id === b.dataset.ddel);
    if (!(await confirmBox({ title: "Delete this payment?", text: `${L.fmtRs(p.amount)} on ${L.fmtDate(p.date)} will be removed and taken off the files it paid.`, okLabel: "Delete", danger: true }))) return;
    await deleteDealerPayment(p); toast("Payment deleted");
  }));
  el.querySelectorAll("[data-rev]").forEach((b) => (b.onclick = async () => {
    const p = pays.find((x) => x.id === b.dataset.rev);
    if (await confirmBox({ title: "Reverse payment?", text: `This removes ${L.fmtRs(p.amount)} from the files it was applied to.`, okLabel: "Reverse", danger: true })) {
      await reverseDealerPayment(p); toast("Payment reversed");
    }
  }));
}

function payModal(name, due, credit = 0) {
  credit = Math.max(0, credit);
  const m = openModal({
    title: `Receive payment — ${esc(name)}`,
    body: `<form class="grid g2" data-f>
      <label class="field"><span>Amount *</span><input class="input" type="number" min="0" name="amount" value="${Math.max(0, due - credit) || ""}"></label>
      <label class="field"><span>Date</span><input class="input" type="date" name="date" value="${L.todayISO()}"></label>
      <label class="field"><span>Method</span><select class="input" name="method">${L.PAY_METHODS.map((x) => `<option>${x}</option>`).join("")}</select></label>
      <label class="field"><span>Note</span><input class="input" name="note"></label>
      <label class="check" style="grid-column:1/-1"><input type="checkbox" name="auto" checked> Apply to oldest unpaid files first (recommended)</label>
      ${credit ? `<div class="alert green" style="grid-column:1/-1"><span>${esc(name)} has <b>${L.fmtRs(credit)}</b> credit from earlier overpayments. It is used first, so you only enter the new cash received (0 = just use the credit).</span></div>` : ""}
      <div class="hint" style="grid-column:1/-1" data-preview></div></form>`,
    footer: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-save>Record payment</button>`,
  });
  const f = m.el.querySelector("[data-f]");
  const preview = () => {
    const { plan, extra } = L.planDealerAllocation(S().records, name, L.num(f.amount.value) + credit);
    m.el.querySelector("[data-preview]").innerHTML = f.auto.checked && plan.length
      ? `Will apply to: ${plan.map((p) => `<b>${esc(p.fileId)}</b> ${L.fmtRs(p.amount)} (${p.outcome})`).join(", ")}${extra > 0 ? ` · <b>${L.fmtRs(extra)}</b> kept as credit` : ""}` : "";
  };
  f.oninput = preview; f.onchange = preview; preview();
  m.el.querySelector("[data-save]").onclick = async (e) => {
    if (L.num(f.amount.value) < 0 || (L.num(f.amount.value) === 0 && !(credit && f.auto.checked))) return toast("Enter an amount", true);
    await busy(e.currentTarget, () => receiveDealerPayment({ dealerName: name, amount: f.amount.value, date: f.date.value, method: f.method.value, note: f.note.value, autoAllocate: f.auto.checked }));
    m.close(); toast("Payment recorded");
  };
}

function printStatement(name, list, from, to, all, credit = 0) {
  const s = L.summarize(list);
  const prev = from ? L.summarize(all.filter((r) => r.receivingDate && r.receivingDate < from)).totalDue : 0;
  printHtml(`${docHead("Dealer Statement")}
    <p><b>${esc(name)}</b> · Period: ${from ? L.fmtDate(from) : "start"} – ${to ? L.fmtDate(to) : "today"}</p>
    <table><thead><tr><th>#</th><th>File</th><th>Date</th><th>Owner</th><th>Vehicle</th><th>Status</th><th>Fee</th><th>Paid</th><th>Due</th></tr></thead><tbody>
    ${list.map((r, i) => { const p = L.payment(r); return `<tr><td>${i + 1}</td><td>${esc(r.fileId)}</td><td>${L.fmtDate(r.receivingDate)}</td><td>${esc(r.ownerName)}</td><td>${esc(r.makeModel)}</td><td>${esc(L.tracking(r).fileStatus)}</td><td>${L.fmtRs(p.fee)}</td><td>${L.fmtRs(p.paid)}</td><td>${L.fmtRs(p.due)}</td></tr>`; }).join("")}
    </tbody><tfoot><tr><th colspan="6">Period total (${s.count} files)</th><th>${L.fmtRs(s.totalFee)}</th><th>${L.fmtRs(s.totalPaid)}</th><th>${L.fmtRs(s.totalDue)}</th></tr>
    ${prev ? `<tr><th colspan="8">Previous balance</th><th>${L.fmtRs(prev)}</th></tr>` : ""}
    ${credit ? `<tr><th colspan="8">${credit > 0 ? "Less: credit (advance paid)" : "Add: extra owed"}</th><th>${L.fmtRs(Math.abs(credit))}</th></tr>` : ""}
    ${prev || credit ? `<tr><th colspan="8">Net due</th><th>${L.fmtRs(prev + s.totalDue - credit)}</th></tr>` : ""}</tfoot></table>
    <div class="sign"><div>Dealer signature</div><div>For ${esc(S().settings.providerName)}</div></div>`);
}

// ---------- Status summary + Daily WhatsApp report ----------
function summaryPanel(name, all, params) {
  const rf = params.get("rf") || L.todayISO(), rt = params.get("rt") || rf;
  const sm = L.dealerSummary(all, rf, rt);
  const CARD = { "Not Yet Issued": "Not issued", "In Excise": "At Excise", "In Transit (Post)": "In post", "Received at Office": "Ready at office", "Delivered to Client": "Collected" };
  const tile = (label, n, color = "") => `<div class="section" style="padding:10px 12px"><div class="faint" style="font-size:11.5px;font-weight:600">${label}</div><div style="font-size:20px;font-weight:700;${color ? `color:${color}` : ""}">${n}</div></div>`;
  const period = rf === rt ? (rf === L.todayISO() ? "today" : L.fmtDate(rf)) : `${L.fmtDate(rf)} – ${L.fmtDate(rt)}`;
  return `<div class="card" style="margin-top:16px"><div class="card-h"><h3>Status summary</h3><span class="spacer"></span>
      <input class="input" type="date" data-rf value="${rf}" style="width:150px"><span class="faint">to</span><input class="input" type="date" data-rt value="${rt}" style="width:150px">
      <button class="btn btn-sm" data-rtoday>Today</button>
      <button class="btn btn-wa" data-report>${icon("whatsapp")} Send Daily WhatsApp Report</button></div>
    <div class="card-b">
      <div class="grid g4" style="gap:10px">
        ${tile("Total files submitted", sm.total)}${tile("Pending", sm.pending, "var(--amber)")}${tile("Received from Excise", sm.receivedFromExcise)}${tile("Ready for collection", sm.ready.length, "var(--brand)")}
        ${tile("Delivered to dealer", sm.delivered, "var(--green)")}${tile("Waiting for plate no.", sm.noPlate, "var(--amber)")}${tile("Plate no. assigned", sm.withPlate)}${tile(`Updated ${esc(period)}`, sm.updated.length, "var(--blue)")}
      </div>
      <div class="row wrap" style="margin-top:12px;gap:6px"><b style="font-size:12.5px;margin-right:4px">Smart cards (${sm.total}):</b>
        ${Object.keys(CARD).map((k) => `<span class="badge ${k === "Received at Office" ? "b-brand" : k === "Delivered to Client" ? "b-green" : "b-gray"}">${CARD[k]}: ${sm.cardCounts[k] || 0}</span>`).join("")}</div>
      <div class="row wrap" style="margin-top:8px;gap:6px"><b style="font-size:12.5px;margin-right:4px">Pending by stage:</b>
        ${sm.pendingByStage.map(([st, n]) => `<span class="badge b-gray">${esc(st)}: ${n}</span>`).join("")}</div>
    </div>
    <div class="card-b flush" style="border-top:1px solid var(--border)" data-uprows>
      <div style="padding:10px 18px 4px" class="section-t">Files & cards updated ${esc(period)}</div>
      ${sm.updated.length ? `<table class="t"><tbody>${sm.updated.map(({ r, ups }) => `<tr class="click" data-open="${esc(r.id)}"><td class="cell-main nowrap">${esc(r.fileId)}</td><td>${esc(r.ownerName)}</td><td style="font-size:12.5px">${ups.map(esc).join(" · ")}</td></tr>`).join("")}</tbody></table>`
        : `<p class="faint" style="padding:0 18px 14px;margin:0">No updates in this period.</p>`}
    </div></div>`;
}

export function sendDailyReport(name, all, from, to) {
  composeWhatsApp({
    to: dealerMobile(name, all), toName: name, kind: "daily_report",
    text: L.dealerReportText(name, all, S().settings, from, to),
  });
}

function editDealerPayModal(p) {
  const m = openModal({
    title: `Edit payment — ${esc(p.dealerName)}`,
    body: `<form class="grid g2" data-f>
      <label class="field"><span>Amount (Rs.)</span><input class="input" type="number" min="0" name="amount" value="${esc(p.amount)}"></label>
      <label class="field"><span>Date</span><input class="input" type="date" name="date" value="${esc(p.date || "")}"></label>
      <label class="field"><span>Method</span><select class="input" name="method">${[...new Set([...L.PAY_METHODS, p.method || "Cash"])].map((x) => `<option ${x === p.method ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
      <label class="field"><span>Note</span><input class="input" name="note" value="${esc(p.note || "")}"></label>
      <p class="hint" style="grid-column:1/-1">${p.source === "manual_note" ? "This is a note-only payment: it does not change file balances." : "Saving re-applies the amount to this dealer's unpaid files, oldest first. Anything extra is kept as the dealer's credit."}</p></form>`,
    footer: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-save>Save changes</button>`,
  });
  m.el.querySelector("[data-save]").onclick = async (e) => {
    const btn = e.currentTarget, f = m.el.querySelector("[data-f]");
    if (L.num(f.amount.value) < 0) return toast("Amount can't be negative", true);
    await busy(btn, () => editDealerPayment(p, { amount: f.amount.value, date: f.date.value, method: f.method.value, note: f.note.value }));
    m.close(); toast("Payment updated");
  };
}
