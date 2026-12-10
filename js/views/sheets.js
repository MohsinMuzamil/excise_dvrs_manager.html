// Printable sheets: Excise submission, hand to partner, dealer handover.
import * as L from "../logic.js";
import { esc, icon, printHtml } from "../ui.js";
import { S, docHead } from "./common.js";

export const title = "Print sheets";

const KINDS = {
  excise: { label: "Excise submission sheet", hint: "Files you are taking to Excise yourself", filter: (r) => !L.isCompleted(r) && ["Challan Received", "Pic Received"].includes(L.tracking(r).fileStatus) },
  partner: { label: "Hand files to partner", hint: "Signed list of files handed to the DVR partner", filter: (r) => !L.isCompleted(r) && L.tracking(r).fileStatus === "Pic Received" && !r.submittedBySelf },
  handover: { label: "Dealer handover sheet", hint: "Completed files / cards / plates returned to a dealer", filter: (r) => r.hasDealer && (L.isReadyForPickup(r) || L.tracking(r).cardStatus === "Received at Office") },
};
const picked = new Set();

export function render(el, params) {
  const kind = params.get("k") || "excise";
  const dealer = params.get("dealer") || "";
  const K = KINDS[kind];
  const list = S().records.filter(K.filter).filter((r) => !dealer || String(r.dealerName).toLowerCase() === dealer.toLowerCase());
  const dealers = [...new Set(S().records.filter((r) => r.hasDealer).map((r) => r.dealerName))].sort();

  el.innerHTML = `
    <div class="tabs" style="margin-bottom:12px">${Object.entries(KINDS).map(([k, v]) => `<a class="tab ${k === kind ? "active" : ""}" href="#/sheets?k=${k}">${v.label}</a>`).join("")}</div>
    <div class="card"><div class="card-h"><div><h3>${K.label}</h3><div class="faint" style="font-size:12.5px">${K.hint}</div></div><span class="spacer"></span>
      ${kind === "handover" ? `<select class="input" data-dealer style="width:220px"><option value="">All dealers</option>${dealers.map((d) => `<option ${d === dealer ? "selected" : ""}>${esc(d)}</option>`).join("")}</select>` : ""}
      <button class="btn btn-primary" data-print>${icon("print")} Print selected</button></div>
      <div class="card-b flush">${list.length ? `<div class="table-wrap"><table class="t"><thead><tr><th><input type="checkbox" data-all></th><th>File</th><th>Owner</th><th>Vehicle</th><th>Dealer</th><th>Status</th></tr></thead><tbody>
      ${list.map((r) => `<tr><td><input type="checkbox" data-chk="${esc(r.id)}" ${picked.has(r.id) ? "checked" : ""}></td><td>${esc(r.fileId)}</td><td>${esc(r.ownerName)}<div class="cell-sub">${esc(r.cnic || "")}</div></td>
        <td>${esc(r.makeModel || "")}<div class="cell-sub">${esc(r.engineNo || "")} / ${esc(r.chassisNo || "")}</div></td><td>${esc(r.hasDealer ? r.dealerName : "Direct")}</td>
        <td>${esc(L.tracking(r).fileStatus)}<div class="cell-sub">Card: ${esc(L.tracking(r).cardStatus)}</div></td></tr>`).join("")}</tbody></table></div>`
        : `<div class="empty"><b>No files for this sheet</b></div>`}</div></div>`;

  el.querySelector("[data-dealer]")?.addEventListener("change", (e) => (location.hash = `#/sheets?k=handover&dealer=${encodeURIComponent(e.target.value)}`));
  el.querySelectorAll("[data-chk]").forEach((c) => (c.onchange = () => (c.checked ? picked.add(c.dataset.chk) : picked.delete(c.dataset.chk))));
  el.querySelector("[data-all]")?.addEventListener("change", (e) => { el.querySelectorAll("[data-chk]").forEach((c) => { c.checked = e.target.checked; c.onchange(); }); });
  el.querySelector("[data-print]").onclick = () => {
    const sel = list.filter((r) => picked.has(r.id));
    const rows = sel.length ? sel : list;
    const s = S().settings;
    const signL = kind === "handover" ? `Received by (${esc(dealer || "dealer")})` : kind === "partner" ? `Received by ${esc(s.partnerName || "partner")}` : "Submitted by";
    printHtml(`${docHead(K.label)}
      ${dealer ? `<p>Dealer: <b>${esc(dealer)}</b></p>` : ""}
      <table><thead><tr><th>#</th><th>File</th><th>Owner / father</th><th>CNIC</th><th>Vehicle</th><th>Engine / chassis</th>${kind === "handover" ? "<th>File</th><th>Card</th><th>Plates</th>" : "<th>Challan</th>"}</tr></thead><tbody>
      ${rows.map((r, i) => { const t = L.tracking(r); return `<tr><td>${i + 1}</td><td>${esc(r.fileId)}</td><td>${esc(r.ownerName)}<br>${esc(r.fatherName || "")}</td><td>${esc(r.cnic || "")}</td><td>${esc(r.makeModel || "")}</td><td>${esc(r.engineNo || "")}<br>${esc(r.chassisNo || "")}</td>
        ${kind === "handover" ? `<td>${L.isReadyForPickup(r) ? "☐" : "—"}</td><td>${t.cardStatus === "Received at Office" ? "☐" : "—"}</td><td>${t.platesStatus === "Received at Office" ? "☐" : "—"}</td>` : `<td>${esc(r.challanNo || "")}</td>`}</tr>`; }).join("")}
      </tbody></table><p>Total: ${rows.length} file(s)</p>
      <div class="sign"><div>${signL}</div><div>For ${esc(s.providerName)}</div></div>`);
  };
}
