// Partner khata: govt fees owed to the DVR partner, bulk payments, statement.
import * as L from "../logic.js";
import { payPartner } from "../store.js";
import { esc, icon, toast, busy, printHtml } from "../ui.js";
import { S, payBadge, docHead, composeWhatsApp } from "./common.js";

export const title = "Partner khata";
const checked = new Set();
let showPaid = false;

export function render(el, params) {
  const { records, settings, partnerPayments } = S();
  const from = params.get("from") || "", to = params.get("to") || "";
  const owed = records.filter((r) => L.isOwedToPartner(r, settings) && L.inRange(r.receivingDate, from, to))
    .sort((a, b) => String(a.receivingDate).localeCompare(String(b.receivingDate)));
  const list = showPaid ? owed : owed.filter((r) => L.partnerBreakdown(r).due > 0);
  const tot = owed.reduce((s, r) => { const b = L.partnerBreakdown(r); s.owed += b.owed; s.paid += b.paid; s.due += b.due; return s; }, { owed: 0, paid: 0, due: 0 });
  const adv = L.partnerAdvance(partnerPayments);
  const selDue = list.filter((r) => checked.has(r.id)).reduce((s, r) => s + L.partnerBreakdown(r).due, 0);

  el.innerHTML = `
    <div class="grid g4">
      <div class="stat"><div class="label">Govt fees owed</div><div class="value">${L.fmtRs(tot.owed)}</div><div class="foot">${owed.length} files · ${esc(settings.partnerName || "partner not set")}</div></div>
      <div class="stat"><div class="label">Paid to partner</div><div class="value">${L.fmtRs(tot.paid)}</div></div>
      <div class="stat"><div class="label">Unpaid</div><div class="value" style="color:var(--amber)">${L.fmtRs(tot.due)}</div></div>
      <div class="stat"><div class="label">Net payable</div><div class="value" style="color:var(--red)">${L.fmtRs(Math.max(0, tot.due - adv))}</div><div class="foot">Advance credit ${L.fmtRs(adv)}</div></div>
    </div>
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
    <div class="card" style="margin-top:16px"><div class="card-h"><h3>Payments to partner</h3></div><div class="card-b flush">
      ${partnerPayments.length ? `<table class="t"><thead><tr><th>Date</th><th>Method</th><th>Note</th><th class="num">Amount</th></tr></thead><tbody>
      ${partnerPayments.map((p) => `<tr><td>${L.fmtDate(p.date)}</td><td>${esc(p.method)}</td><td>${esc(p.note)}<div class="cell-sub">${(p.allocations || []).map((a) => `${esc(a.fileId)} ${L.fmtRs(a.amount)}`).join(" · ")}</div></td><td class="num">${L.fmtRs(p.amount)}</td></tr>`).join("")}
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
    `\n\nUnpaid: ${L.fmtRs(tot.due)}\nAdvance: ${L.fmtRs(adv)}\nNet payable: ${L.fmtRs(Math.max(0, tot.due - adv))}`;
  el.querySelector("[data-wa]").onclick = () => composeWhatsApp({ to: settings.partnerMobile, toName: settings.partnerName || "Partner", kind: "partner", text: statementText() });
  el.querySelector("[data-print]").onclick = () => printHtml(`${docHead("Partner Statement")}<p>Partner: <b>${esc(settings.partnerName || "")}</b></p>
    <table><thead><tr><th>#</th><th>File</th><th>Date</th><th>Owner</th><th>Owed</th><th>Paid</th><th>Due</th></tr></thead><tbody>
    ${owed.map((r, i) => { const b = L.partnerBreakdown(r); return `<tr><td>${i + 1}</td><td>${esc(r.fileId)}</td><td>${L.fmtDate(r.receivingDate)}</td><td>${esc(r.ownerName)}</td><td>${L.fmtRs(b.owed)}</td><td>${L.fmtRs(b.paid)}</td><td>${L.fmtRs(b.due)}</td></tr>`; }).join("")}
    </tbody><tfoot><tr><th colspan="4">Total</th><th>${L.fmtRs(tot.owed)}</th><th>${L.fmtRs(tot.paid)}</th><th>${L.fmtRs(tot.due)}</th></tr>
    <tr><th colspan="6">Advance credit</th><th>${L.fmtRs(adv)}</th></tr><tr><th colspan="6">Net payable</th><th>${L.fmtRs(Math.max(0, tot.due - adv))}</th></tr></tfoot></table>`);
}
