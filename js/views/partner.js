// Partner khata: govt fees owed to the DVR partner, bulk payments, statement.
import * as L from "../logic.js";
import { payPartner, movePartnerExtraToAdvance, resetPartnerKhata, can } from "../store.js";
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
    <div class="card" style="margin-top:16px"><div class="card-h"><h3>Payments to partner</h3><span class="spacer"></span>${can("admin") && !partnerPayments.some((p) => p.source === "opening") ? `<button class="btn btn-sm" data-reset>Start fresh (one time only)</button>` : ""}</div><div class="card-b flush">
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
  el.querySelector("[data-reset]")?.addEventListener("click", () => resetModal(acct));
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

function resetModal(acct) {
  const { partnerPayments } = S();
  const m = openModal({
    title: "Start partner khata fresh",
    body: `<p class="muted" style="margin-top:0">Enter the <b>total amount you have paid the partner till now</b>. The ${partnerPayments.length} old payment record(s) are removed and replaced by this one amount. It is applied to the ${acct.owedFiles.length} files owed (oldest first); anything left over becomes advance credit.</p>
      <form class="grid g2" data-f>
        <label class="field"><span>Total paid till now (Rs.)</span><input class="input" type="number" min="0" name="amount" required></label>
        <label class="field"><span>As of date</span><input class="input" type="date" name="date" value="${L.todayISO()}"></label>
      </form>
      <div class="hint" data-prev style="margin-top:10px"></div>
      <div class="alert amber" style="margin-top:12px">${icon("alert")}<span>This can't be undone. <a href="#/data">Download a backup</a> first if you may need the old payment list.</span></div>`,
    footer: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-go>Start fresh</button>`,
  });
  const f = m.el.querySelector("[data-f]");
  f.oninput = () => {
    const amt = L.num(f.amount.value);
    const net = acct.owed - amt;
    m.el.querySelector("[data-prev]").innerHTML = amt ? `Govt fees owed <b>${L.fmtRs(acct.owed)}</b> − paid <b>${L.fmtRs(amt)}</b> = ${net >= 0 ? `you owe <b>${L.fmtRs(net)}</b>` : `<b>${L.fmtRs(-net)}</b> advance credit with the partner`}` : "";
  };
  m.el.querySelector("[data-go]").onclick = async (e) => {
    const btn = e.currentTarget;
    if (!f.amount.value) return toast("Enter the total paid", true);
    const res = await busy(btn, () => resetPartnerKhata({ amount: f.amount.value, date: f.date.value }));
    m.close();
    toast(`Done — ${L.fmtRs(res.applied)} applied to ${res.files} file(s)${res.surplus ? `, ${L.fmtRs(res.surplus)} advance credit` : ""}`);
  };
}
