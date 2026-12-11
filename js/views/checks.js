// Check totals: files whose money figures look wrong (fee 0, govt cost 0,
// paid more than the fee, priced below cost, duplicate numbers...).
import * as L from "../logic.js";
import { esc, icon } from "../ui.js";
import { S, bindRowOpen } from "./common.js";

export const title = "Check totals";
let level = "all";

export function render(el) {
  const all = L.fileChecks(S().records, S().settings);
  const errors = all.filter((x) => x.probs.some((p) => p.level === "error"));
  const list = level === "error" ? errors : all;

  el.innerHTML = `
    <div class="grid g3" style="margin-bottom:16px">
      <div class="stat"><div class="label">Files checked</div><div class="value">${S().records.length}</div><div class="foot">Every file, every time you open this page</div></div>
      <div class="stat"><div class="label">Wrong figures</div><div class="value" style="color:var(--red)">${errors.length}</div><div class="foot">Fee 0, cost 0, overpaid, same file no.</div></div>
      <div class="stat"><div class="label">Worth a look</div><div class="value" style="color:var(--amber)">${all.length - errors.length}</div><div class="foot">Loss, EV price, unlinked dealer, delivered unpaid</div></div>
    </div>
    <div class="card"><div class="card-h"><h3>Files to fix</h3><span class="spacer"></span>
      <div class="tabs"><button class="tab ${level === "all" ? "active" : ""}" data-lv="all">All<span class="c">${all.length}</span></button><button class="tab ${level === "error" ? "active" : ""}" data-lv="error">Wrong figures only<span class="c">${errors.length}</span></button></div></div>
      <div class="card-b flush" data-rows>${list.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>File</th><th>Owner / dealer</th><th class="num">Fee</th><th class="num">Govt cost</th><th class="num">Paid</th><th>Problem</th></tr></thead><tbody>
      ${list.map(({ rec: r, probs }) => { const p = L.payment(r); return `<tr class="click" data-open="${esc(r.id)}">
        <td><div class="cell-main">${esc(r.fileId)}</div><div class="cell-sub">${L.fmtDate(r.receivingDate)}</div></td>
        <td>${esc(r.ownerName || "")}<div class="cell-sub">${esc(r.hasDealer ? r.dealerName || "—" : "Direct client")}</div></td>
        <td class="num">${L.fmtRs(r.totalFee)}</td><td class="num">${L.fmtRs(L.totalCost(r))}</td><td class="num">${L.fmtRs(L.num(r.advancePaid) + L.num(r.cardDelivery?.balanceSettled))}<div class="cell-sub">due ${L.fmtRs(p.due)}</div></td>
        <td>${probs.map((x) => `<div><span class="badge ${x.level === "error" ? "b-red" : "b-amber"}">${esc(x.text)}</span></div>`).join("")}</td></tr>`; }).join("")}
      </tbody></table></div>` : `<div class="empty">${icon("check")}<b>Everything adds up</b>No problems found.</div>`}</div></div>
    <p class="hint">Click a file to open it and correct the figures. It disappears from this list once it's fixed.</p>`;

  bindRowOpen(el.querySelector("[data-rows]"));
  el.querySelectorAll("[data-lv]").forEach((b) => (b.onclick = () => { level = b.dataset.lv; render(el); }));
}
