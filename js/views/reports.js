// Earnings & profit report (same formulas as v4's Earnings modal).
import * as L from "../logic.js";
import { esc, priv, isRevealed, download } from "../ui.js";
import { S } from "./common.js";

export const title = "Earnings";

function monthRange(offset = 0) {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + offset);
  const end = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  return [L.localIso(d), L.localIso(end)];
}

export function render(el, params) {
  const [m0, m1] = monthRange(0);
  const from = params.get("from") ?? m0, to = params.get("to") ?? m1, src = params.get("src") || "all";
  const list = S().records.filter((r) => L.inRange(r.receivingDate, from, to)
    && (src === "all" || (src === "dealer" ? r.hasDealer : src === "direct" ? !r.hasDealer : r.submittedBySelf)));
  const t = { billed: 0, collected: 0, pending: 0, costUsed: 0, expected: 0, owed: 0, disc: 0, choice: 0 };
  const cash = L.cashReceived(src === "all" ? S().records : list, src === "all" || src === "dealer" ? S().dealerPayments : [], from, to);
  list.forEach((r) => {
    const b = L.profitBreakdown(r), p = L.payment(r);
    t.billed += b.fee; t.collected += p.paid; t.pending += p.due; t.costUsed += b.costUsed; t.expected += b.expectedCost;
    t.owed += b.stillOwedToPartner; t.disc += L.num(r.discount);
    if (r.hasChoiceNo) t.choice += L.num(r.choiceNoFee) - L.num(r.choiceNoCost);
  });
  // Monthly trend (last 6 months)
  const months = [...Array(6)].map((_, i) => monthRange(i - 5));
  const trend = months.map(([a, b]) => {
    const rs = S().records.filter((r) => L.inRange(r.receivingDate, a, b));
    return { label: new Date(a + "T00:00").toLocaleString("en", { month: "short" }), files: rs.length, profit: rs.reduce((s, r) => s + L.profitBreakdown(r).finalProfit, 0) };
  });
  const maxP = Math.max(1, ...trend.map((x) => Math.abs(x.profit)));
  const quick = [["This month", ...monthRange(0)], ["Last month", ...monthRange(-1)], ["All time", "", ""]];

  el.innerHTML = `
    <div class="row wrap" style="margin-bottom:14px">
      ${quick.map(([l, a, b]) => `<a class="tab ${a === from && b === to ? "active" : ""}" href="#/reports?from=${a}&to=${b}&src=${src}">${l}</a>`).join("")}
      <span class="spacer"></span>
      <input class="input" type="date" data-from value="${from}" style="width:150px"><span class="faint">to</span><input class="input" type="date" data-to value="${to}" style="width:150px">
      <select class="input" data-src style="width:160px">${[["all", "All files"], ["dealer", "Dealer files"], ["direct", "Direct clients"], ["self", "Self submitted"]].map(([v, l]) => `<option value="${v}" ${v === src ? "selected" : ""}>${l}</option>`).join("")}</select>
      <button class="btn" data-csv>CSV</button>
    </div>
    ${isRevealed() ? "" : `<div class="alert amber" style="margin-bottom:14px">Costs and profit are hidden. Use “Money hidden” at the top to show them.</div>`}
    <div class="grid g4">
      <div class="stat"><div class="label">Billed</div><div class="value">${L.fmtRs(t.billed)}</div><div class="foot">${list.length} files · collected on these ${L.fmtRs(t.collected)} · discounts ${L.fmtRs(t.disc)}</div></div>
      <div class="stat"><div class="label">Cash received in period</div><div class="value">${L.fmtRs(cash.total)}</div><div class="foot">Intake ${L.fmtRs(cash.intake)} · dealers ${L.fmtRs(cash.dealer)} · handover ${L.fmtRs(cash.handover)}</div></div>
      <div class="stat"><div class="label">Govt cost (partner / self)</div><div class="value">${priv(t.expected)}</div><div class="foot">Paid ${priv(t.costUsed)} · still owed to partner ${priv(t.owed)}</div></div>
      <div class="stat"><div class="label">Profit</div><div class="value" style="color:var(--green)">${priv(t.billed - t.expected)}</div><div class="foot">Billed − govt cost · customers still owe ${L.fmtRs(t.pending)}</div></div>
    </div>
    <div class="grid g2" style="margin-top:16px;align-items:start">
      <div class="card"><div class="card-h"><h3>Last 6 months</h3></div><div class="card-b">
        <div style="display:flex;align-items:flex-end;gap:14px;height:170px">${trend.map((x) => `<div style="flex:1;text-align:center">
          <div title="${isRevealed() ? L.fmtRs(x.profit) : ""}" style="height:${isRevealed() ? Math.max(4, Math.round((Math.abs(x.profit) / maxP) * 130)) : 4 + x.files * 4}px;background:${x.profit < 0 ? "var(--red)" : "var(--brand)"};border-radius:6px 6px 2px 2px;max-height:130px"></div>
          <div class="faint" style="font-size:11.5px;margin-top:6px">${x.label}</div><div style="font-size:12px;font-weight:600">${x.files} files</div></div>`).join("")}</div>
        <p class="hint">${isRevealed() ? "Bar height = expected profit" : "Bar height = number of files (profit hidden)"}</p></div></div>
      <div class="card"><div class="card-h"><h3>Breakdown</h3></div><div class="card-b"><dl class="kv">
        <dt>Expected govt cost</dt><dd>${priv(t.expected)}</dd><dt>Choice no. extra</dt><dd>${priv(t.choice)}</dd>
        <dt>Avg profit / file</dt><dd>${priv(list.length ? (t.billed - t.expected) / list.length : 0)}</dd>
        <dt>Paid files</dt><dd>${list.filter((r) => L.payment(r).payStatus === "Paid").length}</dd><dt>Unpaid / partial</dt><dd>${list.filter((r) => L.payment(r).payStatus !== "Paid").length}</dd>
      </dl></div></div>
    </div>`;

  const go = () => { location.hash = `#/reports?from=${el.querySelector("[data-from]").value}&to=${el.querySelector("[data-to]").value}&src=${el.querySelector("[data-src]").value}`; };
  ["[data-from]", "[data-to]", "[data-src]"].forEach((s) => (el.querySelector(s).onchange = go));
  el.querySelector("[data-csv]").onclick = () => {
    const rows = [["File", "Date", "Owner", "Dealer", "Fee", "Collected", "Due", "Expected cost", "Partner paid", "Profit"]];
    list.forEach((r) => { const b = L.profitBreakdown(r), p = L.payment(r); rows.push([r.fileId, r.receivingDate, r.ownerName, r.dealerName || "", b.fee, p.paid, p.due, b.expectedCost, b.partnerPaid, b.finalProfit]); });
    download(`earnings_${from || "all"}_${to || ""}.csv`, "﻿" + L.toCsv(rows), "text/csv");
  };
}
export { esc };
