// Partner khata: govt fees owed to the DVR partner, bulk payments, statement.
import * as L from "../logic.js";
import { payPartner, movePartnerExtraToAdvance, editPartnerPayment, deletePartnerPayment, can } from "../store.js";
import { esc, icon, toast, busy, printHtml, confirmBox, openModal } from "../ui.js";
import { S, payBadge, docHead, composeWhatsApp } from "./common.js";

export const title = "Partner khata";
const checked = new Set();
let showPaid = false;
let dailyOpen = false;

export function render(el, params) {
  const { records, settings, partnerPayments } = S();
  const from = params.get("from") || "", to = params.get("to") || "";
  const owed = records.filter((r) => L.isOwedToPartner(r, settings) && L.inRange(r.receivingDate, from, to))
    .sort((a, b) => String(a.receivingDate).localeCompare(String(b.receivingDate)));
  const list = showPaid ? owed : owed.filter((r) => L.partnerBreakdown(r).due > 0);
  const tot = owed.reduce((s, r) => { const b = L.partnerBreakdown(r); s.owed += b.owed; s.paid += b.paid; s.due += b.due; return s; }, { owed: 0, paid: 0, due: 0 });
  const acct = L.partnerAccount(records, partnerPayments, settings, from, to);
  const adv = acct.advance;           // usable on the next payment
  const credit = acct.credit;         // advance + extra paid on files
  const net = tot.due - credit;
  const daily = L.partnerDaily(records, partnerPayments, settings).filter((d) => L.inRange(d.date, from, to));
  const selDue = list.filter((r) => checked.has(r.id)).reduce((s, r) => s + L.partnerBreakdown(r).due, 0);

  el.innerHTML = `
    <div class="grid g4">
      <div class="stat"><div class="label">Govt fees owed</div><div class="value">${L.fmtRs(tot.owed)}</div><div class="foot">${owed.length} files · ${esc(settings.partnerName || "partner not set")}</div></div>
      <div class="stat"><div class="label">Paid to partner</div><div class="value">${L.fmtRs(acct.totalPaid)}</div><div class="foot">${partnerPayments.filter((p) => L.num(p.amount)).length} payment(s)${acct.extra ? ` · ${L.fmtRs(tot.paid)} on files + ${L.fmtRs(acct.extra)} extra` : ""}</div></div>
      <div class="stat"><div class="label">Unpaid on files</div><div class="value" style="color:var(--amber)">${L.fmtRs(tot.due)}</div><div class="foot">${owed.filter((r) => L.partnerBreakdown(r).due > 0).length} file(s)</div></div>
      <div class="stat"><div class="label">${net >= 0 ? "Net payable" : "Partner owes you"}</div><div class="value" style="color:${net > 0 ? "var(--red)" : "var(--green)"}">${L.fmtRs(Math.abs(net))}</div><div class="foot">Credit ${L.fmtRs(credit)}${acct.extra ? ` (advance ${L.fmtRs(adv)} + extra paid on files ${L.fmtRs(acct.extra)})` : ""}</div></div>
    </div>
    ${acct.extraFiles.length ? `<div class="card" style="margin-top:16px;border-color:var(--amber)"><div class="card-h"><h3>${icon("alert")} Paid more than the govt cost</h3><span class="spacer"></span><button class="btn btn-sm btn-primary" data-moveall>Move all extra to advance credit</button></div>
      <div class="card-b flush"><table class="t"><thead><tr><th>File</th><th>Owner</th><th class="num">Paid</th><th class="num">Govt cost now</th><th class="num">Extra</th><th>Why</th></tr></thead><tbody>
      ${acct.extraFiles.map((x) => `<tr class="click" data-open="${esc(x.rec.id)}"><td class="cell-main">${esc(x.rec.fileId)}</td><td>${esc(x.rec.ownerName || "")}</td><td class="num">${L.fmtRs(x.paid)}</td><td class="num">${L.fmtRs(x.cost)}</td><td class="num"><b>${L.fmtRs(x.extra)}</b></td><td>${esc(x.why)}</td></tr>`).join("")}
      </tbody></table></div>
      <div class="card-b hint" style="border-top:1px solid var(--border);margin:0">This money is already counted as your credit in <b>Net payable</b>. Either open the file and correct its govt cost (if the cost really is higher), or press <b>Move all extra to advance credit</b> so the next payment to the partner uses it up.</div></div>` : ""}
    <div class="card" style="margin-top:16px"><div class="card-h"><h3>Files owed</h3>
      <label class="check" style="margin-left:10px"><input type="checkbox" data-showpaid ${showPaid ? "checked" : ""}> show paid</label><span class="spacer"></span>
      <input class="input" type="date" data-from value="${from}" style="width:150px"><span class="faint">to</span><input class="input" type="date" data-to value="${to}" style="width:150px">
      <button class="btn btn-sm" data-print>${icon("print")} Statement</button><button class="btn btn-sm btn-wa" data-wa>${icon("whatsapp")} Send statement</button></div>
      <div class="card-b flush">${list.length ? `<div class="table-wrap"><table class="t"><thead><tr><th><input type="checkbox" data-all></th><th>File</th><th>Owner</th><th>Status</th><th class="num">Owed</th><th class="num">Paid</th><th class="num">Due</th><th></th></tr></thead><tbody>
      ${list.map((r) => { const b = L.partnerBreakdown(r); return `<tr><td><input type="checkbox" data-chk="${esc(r.id)}" ${checked.has(r.id) ? "checked" : ""} ${b.due ? "" : "disabled"}></td>
        <td><div class="cell-main">${esc(r.fileId)}</div><div class="cell-sub">${L.fmtDate(r.receivingDate)}</div></td><td>${esc(r.ownerName)}<div class="cell-sub">${esc(r.makeModel || "")}</div></td>
        <td>${esc(L.tracking(r).fileStatus)}</td><td class="num">${L.fmtRs(b.owed)}</td><td class="num">${L.fmtRs(b.paid)}</td><td class="num"><b>${L.fmtRs(b.due)}</b></td><td>${payBadge(b)}</td></tr>`; }).join("")}
      </tbody></table></div>` : `<div class="empty"><b>Nothing owed</b>Files appear here once sent to the partner.</div>`}</div>
      <div class="card-b" style="border-top:1px solid var(--border)"><form class="row wrap" data-pay>
        <b>Pay partner</b><span class="faint">${checked.size} selected · due ${L.fmtRs(selDue)}</span><span class="spacer"></span>
        <input class="input" type="number" min="0" name="amount" placeholder="Cash paid" value="${Math.max(0, selDue - adv) || ""}" style="width:130px">
        <input class="input" type="date" name="date" value="${L.todayISO()}" style="width:150px">
        <select class="input" name="method" style="width:140px">${L.PAY_METHODS.map((m) => `<option>${m}</option>`).join("")}</select>
        <input class="input" name="note" placeholder="Note" style="width:180px">
        <button class="btn btn-primary">Record payment</button></form>
        <p class="hint">Applied to the selected files, oldest first.${adv ? ` Your advance credit of <b>${L.fmtRs(adv)}</b> is used first, so enter only the new cash you pay (0 = just use the advance).` : ""} Anything left over is kept as advance credit.</p></div></div>
    <div class="card" style="margin-top:16px"><div class="card-h"><h3>Daily khata</h3><span class="spacer"></span><span class="faint" style="font-size:12.5px">Govt fees by file date · payments by payment date</span><button class="btn btn-sm" data-dprint>${icon("print")} Print</button></div>
      <div class="card-b flush">${daily.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Date</th><th>Files</th><th class="num">Govt fees added</th><th class="num">Paid</th><th class="num">Balance</th></tr></thead><tbody>
      ${(dailyOpen ? daily : daily.slice(-15)).slice().reverse().map((d) => `<tr><td class="cell-main">${L.fmtDate(d.date)}</td>
        <td>${d.files.length ? `<div class="cell-sub">${d.files.map((r) => esc(r.fileId)).join(", ")}</div>` : '<span class="faint">—</span>'}${d.payments.length ? `<div class="cell-sub">Paid: ${d.payments.map((p) => `${esc(p.method || "")} ${L.fmtRs(p.amount)}`).join(", ")}</div>` : ""}</td>
        <td class="num">${d.added ? L.fmtRs(d.added) : "—"}</td><td class="num" style="color:var(--green)">${d.paid ? L.fmtRs(d.paid) : "—"}</td><td class="num"><b>${d.close < 0 ? `${L.fmtRs(-d.close)} credit` : L.fmtRs(d.close)}</b></td></tr>`).join("")}
      </tbody></table></div>${daily.length > 15 && !dailyOpen ? `<div class="card-b" style="border-top:1px solid var(--border)"><a href="#" data-dmore>Show all ${daily.length} days</a></div>` : ""}` : `<div class="empty">No entries in this period.</div>`}</div></div>
    <div class="card" style="margin-top:16px"><div class="card-h"><h3>Payments to partner</h3><span class="spacer"></span></div><div class="card-b flush">
      ${partnerPayments.length ? `<table class="t"><thead><tr><th>Date</th><th>Method</th><th>Note</th><th class="num">Amount</th><th></th></tr></thead><tbody>
      ${[...partnerPayments].sort((a, b) => String(b.date).localeCompare(String(a.date))).map((p) => `<tr><td>${L.fmtDate(p.date)}</td><td>${esc(p.method)}</td><td>${esc(p.note)}${p.editedAt ? ' <span class="badge b-gray">edited</span>' : ""}<div class="cell-sub">${(p.allocations || []).map((a) => `${esc(a.fileId)} ${L.fmtRs(a.amount)}`).join(" · ")}</div></td><td class="num">${L.fmtRs(p.amount)}</td>
        <td class="right" style="white-space:nowrap">${p.source === "adjust" ? "" : `<button class="btn btn-sm btn-ghost" data-pedit="${esc(p.id)}">${icon("edit")} Edit</button>`}${can("delete") ? `<button class="btn btn-sm btn-ghost" data-pdel="${esc(p.id)}" title="Delete">${icon("trash")}</button>` : ""}</td></tr>`).join("")}
      </tbody></table>` : `<div class="empty">No payments yet.</div>`}</div></div>`;

  const go = () => { location.hash = `#/partner?from=${el.querySelector("[data-from]").value}&to=${el.querySelector("[data-to]").value}`; };
  el.querySelector("[data-from]").onchange = go;
  el.querySelector("[data-to]").onchange = go;
  el.querySelector("[data-showpaid]").onchange = (e) => { showPaid = e.target.checked; render(el, params); };
  el.querySelectorAll("[data-chk]").forEach((c) => (c.onchange = () => { c.checked ? checked.add(c.dataset.chk) : checked.delete(c.dataset.chk); render(el, params); }));
  el.querySelector("[data-all]")?.addEventListener("change", (e) => {
    list.filter((r) => L.partnerBreakdown(r).due > 0).forEach((r) => (e.target.checked ? checked.add(r.id) : checked.delete(r.id)));
    render(el, params);
  });
  el.querySelector("[data-dmore]")?.addEventListener("click", (e) => { e.preventDefault(); dailyOpen = true; render(el, params); });
  el.querySelectorAll("tr[data-open]").forEach((tr) => (tr.onclick = async () => (await import("./record-form.js")).openRecordForm(tr.dataset.open)));
  el.querySelector("[data-moveall]")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    if (!(await confirmBox({ title: "Move extra to advance credit?", text: `${L.fmtRs(acct.extra)} paid on ${acct.extraFiles.length} file(s) becomes advance credit, used first on your next payment to the partner. Do this only if those files' govt cost is correct.`, okLabel: "Move to advance" }))) return;
    const n = await busy(btn, () => movePartnerExtraToAdvance(acct.extraFiles.map((x) => x.rec.id)));
    toast(`${L.fmtRs(n)} moved to advance credit`);
  });
  el.querySelector("[data-dprint]")?.addEventListener("click", () => printHtml(`${docHead("Partner Daily Khata")}<p>Partner: <b>${esc(settings.partnerName || "")}</b> · ${from ? L.fmtDate(from) : "start"} – ${to ? L.fmtDate(to) : "today"}</p>
    <table><thead><tr><th>Date</th><th>Files</th><th>Govt fees</th><th>Paid</th><th>Balance</th></tr></thead><tbody>
    ${daily.map((d) => `<tr><td>${L.fmtDate(d.date)}</td><td>${d.files.map((r) => esc(r.fileId)).join(", ")}</td><td>${d.added ? L.fmtRs(d.added) : ""}</td><td>${d.paid ? L.fmtRs(d.paid) : ""}</td><td>${d.close < 0 ? L.fmtRs(-d.close) + " credit" : L.fmtRs(d.close)}</td></tr>`).join("")}
    </tbody></table><div class="sign"><div>Partner signature</div><div>For ${esc(settings.providerName || "")}</div></div>`));
  el.querySelectorAll("[data-pedit]").forEach((b) => (b.onclick = () => editPayModal(partnerPayments.find((x) => x.id === b.dataset.pedit))));
  el.querySelectorAll("[data-pdel]").forEach((b) => (b.onclick = async () => {
    const p = partnerPayments.find((x) => x.id === b.dataset.pdel);
    if (!(await confirmBox({ title: "Delete this payment?", text: `${L.fmtRs(p.amount)} on ${L.fmtDate(p.date)} will be removed and taken off the files it paid${(p.allocations || []).length ? ` (${p.allocations.map((a) => esc(a.fileId)).join(", ")})` : ""}.`, okLabel: "Delete", danger: true }))) return;
    await deletePartnerPayment(p); toast("Payment deleted");
  }));
  const f = el.querySelector("[data-pay]");
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (L.num(f.amount.value) < 0 || (L.num(f.amount.value) === 0 && !(adv && checked.size))) return toast("Enter an amount", true);
    const res = await busy(f.querySelector("button"), () => payPartner({ recordIds: [...checked], amount: f.amount.value, date: f.date.value, method: f.method.value, note: f.note.value }));
    checked.clear();
    toast(`Paid ${L.fmtRs(res.applied)} on ${res.plan.length} file(s)${res.surplus ? ` + ${L.fmtRs(res.surplus)} advance` : ""}`);
  };
  const statementText = () => `${settings.agencyTitle}\nPartner statement ${from ? L.fmtDate(from) : ""}${to ? " – " + L.fmtDate(to) : ""}\n\n` +
    owed.filter((r) => L.partnerBreakdown(r).due > 0).map((r) => `${r.fileId} ${r.ownerName}: ${L.fmtRs(L.partnerBreakdown(r).due)}`).join("\n") +
    `\n\nUnpaid: ${L.fmtRs(tot.due)}\nCredit: ${L.fmtRs(credit)}\n${net >= 0 ? "Net payable" : "Our credit with you"}: ${L.fmtRs(Math.abs(net))}`;
  el.querySelector("[data-wa]").onclick = () => composeWhatsApp({ to: settings.partnerMobile, toName: settings.partnerName || "Partner", kind: "partner", text: statementText() });
  el.querySelector("[data-print]").onclick = () => printHtml(`${docHead("Partner Statement")}<p>Partner: <b>${esc(settings.partnerName || "")}</b></p>
    <table><thead><tr><th>#</th><th>File</th><th>Date</th><th>Owner</th><th>Owed</th><th>Paid</th><th>Due</th></tr></thead><tbody>
    ${owed.map((r, i) => { const b = L.partnerBreakdown(r); return `<tr><td>${i + 1}</td><td>${esc(r.fileId)}</td><td>${L.fmtDate(r.receivingDate)}</td><td>${esc(r.ownerName)}</td><td>${L.fmtRs(b.owed)}</td><td>${L.fmtRs(b.paid)}</td><td>${L.fmtRs(b.due)}</td></tr>`; }).join("")}
    </tbody><tfoot><tr><th colspan="4">Total</th><th>${L.fmtRs(tot.owed)}</th><th>${L.fmtRs(tot.paid)}</th><th>${L.fmtRs(tot.due)}</th></tr>
    <tr><th colspan="6">Credit (advance + extra paid)</th><th>${L.fmtRs(credit)}</th></tr><tr><th colspan="6">${net >= 0 ? "Net payable" : "Our credit with partner"}</th><th>${L.fmtRs(Math.abs(net))}</th></tr></tfoot></table>`);
}


// Edit a partner payment: amount, date, method, note and the files it pays.
function editPayModal(p) {
  const { records, settings } = S();
  const mine = new Map((p.allocations || []).map((a) => [a.recordId, L.num(a.amount)]));
  // files this payment paid + every file still owed something (as if this payment didn't exist)
  const files = records.filter((r) => L.isOwedToPartner(r, settings) || mine.has(r.id))
    .map((r) => ({ r, due: L.partnerBreakdown({ ...r, partnerPaid: Math.max(0, L.num(r.partnerPaid) - (mine.get(r.id) || 0)) }).due }))
    .filter((x) => x.due > 0 || mine.has(x.r.id))
    .sort((a, b) => String(a.r.receivingDate || "").localeCompare(String(b.r.receivingDate || "")));
  const m = openModal({
    title: `Edit payment — ${L.fmtDate(p.date)}`,
    body: `<form class="stack" data-f>
      <div class="grid g2"><label class="field"><span>Amount (Rs.)</span><input class="input" type="number" min="0" name="amount" value="${esc(p.amount)}"></label>
        <label class="field"><span>Date</span><input class="input" type="date" name="date" value="${esc(p.date || "")}"></label>
        <label class="field"><span>Method</span><select class="input" name="method">${[...new Set([...L.PAY_METHODS, p.method || "Cash"])].map((x) => `<option ${x === p.method ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
        <label class="field"><span>Note</span><input class="input" name="note" value="${esc(p.note || "")}"></label></div>
      <div class="section-t" style="margin-top:6px">Files this payment is for <span class="faint">(oldest first; anything left over becomes advance credit)</span></div>
      <div style="max-height:260px;overflow:auto;border:1px solid var(--border);border-radius:8px">${files.length ? files.map(({ r, due }) => `<label class="check" style="display:flex;padding:6px 10px;border-bottom:1px solid var(--border)"><input type="checkbox" name="f" value="${esc(r.id)}" ${mine.has(r.id) ? "checked" : ""}>
        <span style="flex:1">${esc(r.fileId)} <span class="faint">${esc(r.ownerName || "")}</span></span><span class="faint">due ${L.fmtRs(due)}</span></label>`).join("") : `<div class="empty" style="padding:14px">No unpaid files</div>`}</div>
      <div class="hint" data-prev></div></form>`,
    footer: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-save>Save changes</button>`,
  });
  const f = m.el.querySelector("[data-f]");
  const picked = () => [...f.querySelectorAll("[name=f]:checked")].map((c) => c.value);
  const prev = () => {
    const sel = files.filter((x) => picked().includes(x.r.id));
    const total = sel.reduce((s, x) => s + x.due, 0), amt = L.num(f.amount.value);
    m.el.querySelector("[data-prev]").innerHTML = `Selected files due ${L.fmtRs(total)} · ${amt >= total ? `all paid${amt > total ? `, <b>${L.fmtRs(amt - total)}</b> advance credit` : ""}` : `<b>${L.fmtRs(total - amt)}</b> still due on them`}`;
  };
  f.oninput = prev; f.onchange = prev; prev();
  m.el.querySelector("[data-save]").onclick = async (e) => {
    const btn = e.currentTarget;
    if (L.num(f.amount.value) < 0) return toast("Amount can't be negative", true);
    await busy(btn, () => editPartnerPayment(p, { amount: f.amount.value, date: f.date.value, method: f.method.value, note: f.note.value, recordIds: picked() }));
    m.close(); toast("Payment updated");
  };
}
