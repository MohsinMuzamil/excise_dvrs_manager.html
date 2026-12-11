import * as L from "../logic.js";
import { esc, icon, download } from "../ui.js";
import { recordTable, bindRowOpen, S } from "./common.js";

export const title = "Files";

const TABS = [
  ["All", "All active"], ["Everything", "Everything (incl. delivered)"], ["Stuck", "Stuck"], ["Pic Received", "1 · Pic received"], ["Sent to Partner", "2 · Sent to partner"],
  ["Challan Received", "3 · Challan"], ["In Excise", "4 · In Excise"], ["Back from Partner", "5 · Back"],
  ["Ready", "Ready for pickup"], ["Cards", "Cards at office"], ["Completed", "✓ Completed"],
  ["Due", "Balance due"], ["Self Submitted", "Self submitted"], ["Choice No", "Choice no."], ["Issues", "CNIC/mobile issues"],
];

function matches(r, tab, settings) {
  const done = L.isCompleted(r);
  switch (tab) {
    case "All": return !done;
    case "Everything": return true;
    case "Completed": return done;
    case "Stuck": return !!L.stuckInfo(r, settings);
    case "Ready": return L.isReadyForPickup(r);
    case "Cards": return L.tracking(r).cardStatus === "Received at Office";
    case "Due": return L.payment(r).due > 0;
    case "Self Submitted": return !done && r.submittedBySelf;
    case "Choice No": return !done && r.hasChoiceNo;
    case "Issues": return L.dataIssues(r).length > 0;
    default: return !done && L.tracking(r).fileStatus === tab;
  }
}

let query = "";
let dealerFilter = "";

export function render(el, params) {
  const tab = params.get("tab") || "All";
  const { records, settings, dealers } = S();
  const q = query.trim().toLowerCase();
  const qd = L.digitsOnly(q);
  const list = records.filter((r) => matches(r, tab, settings)
    && (!dealerFilter || (dealerFilter === "__direct" ? !r.hasDealer : String(r.dealerName).toLowerCase() === dealerFilter))
    && (!q || [r.fileId, r.ownerName, r.fatherName, r.makeModel, r.plateNo, r.engineNo, r.chassisNo, r.dealerName, r.challanNo]
      .some((v) => String(v || "").toLowerCase().includes(q)) || (qd.length >= 4 && (L.digitsOnly(r.cnic).includes(qd) || L.digitsOnly(r.mobile).includes(qd)))));

  const dups = L.duplicateFileIds(records);
  el.innerHTML = `
    ${dups.length ? `<div class="alert amber" style="margin-bottom:12px">${icon("alert")}<span><b>Same file no. used twice:</b> ${dups.slice(0, 12).map((k) => `<a href="#" data-dup="${esc(k)}">${esc(k)}</a>`).join(", ")}${dups.length > 12 ? ` and ${dups.length - 12} more` : ""}. Open one of each pair and give it a new number.</span></div>` : ""}
    <div class="row wrap" style="margin-bottom:12px">
      <div class="search" style="flex:1;min-width:220px">${icon("search")}<input class="input" data-q placeholder="Search file no., name, CNIC, mobile, engine, chassis, plate…" value="${esc(query)}"></div>
      <select class="input" data-dealer style="width:220px"><option value="">All dealers & clients</option><option value="__direct" ${dealerFilter === "__direct" ? "selected" : ""}>Direct clients only</option>
        ${dealers.map((d) => `<option value="${esc(d.name.toLowerCase())}" ${dealerFilter === d.name.toLowerCase() ? "selected" : ""}>${esc(d.name)}</option>`).join("")}</select>
      <button class="btn" data-csv>${icon("download")} CSV</button>
      <button class="btn btn-primary" data-new>${icon("plus")} New file</button>
    </div>
    <div class="tabs" style="margin-bottom:12px">${TABS.map(([k, l]) => {
      const c = records.filter((r) => matches(r, k, settings)).length;
      return `<a class="tab ${k === tab ? "active" : ""}" href="#/files?tab=${encodeURIComponent(k)}">${esc(l)}<span class="c">${c}</span></a>`;
    }).join("")}</div>
    <div class="card"><div class="card-b flush" data-rows>${recordTable(list, { emptyTitle: q ? "No matches" : "No files in this view" })}</div>
      ${list.length ? `<div class="card-b faint" style="border-top:1px solid var(--border);font-size:12.5px">${list.length} file(s) · fees ${L.fmtRs(list.reduce((s, r) => s + L.payment(r).fee, 0))} · due ${L.fmtRs(list.reduce((s, r) => s + L.payment(r).due, 0))}</div>` : ""}
    </div>`;

  bindRowOpen(el.querySelector("[data-rows]"));
  const qi = el.querySelector("[data-q]");
  let timer;
  qi.oninput = () => { clearTimeout(timer); timer = setTimeout(() => { query = qi.value; render(el, params); const n = el.querySelector("[data-q]"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 180); };
  el.querySelectorAll("[data-dup]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); query = a.dataset.dup; render(el, params); }));
  el.querySelector("[data-dealer]").onchange = (e) => { dealerFilter = e.target.value; render(el, params); };
  el.querySelector("[data-new]").onclick = async () => (await import("./record-form.js")).openRecordForm();
  el.querySelector("[data-csv]").onclick = () => {
    const rows = [["File no", "Received", "Owner", "Father", "CNIC", "Mobile", "Dealer", "Make/model", "Plate", "Engine", "Chassis", "File status", "Card status", "Fee", "Paid", "Due"]];
    list.forEach((r) => { const t = L.tracking(r), p = L.payment(r); rows.push([r.fileId, r.receivingDate, r.ownerName, r.fatherName, r.cnic, r.mobile, r.hasDealer ? r.dealerName : "", r.makeModel, r.plateNo, r.engineNo, r.chassisNo, t.fileStatus, t.cardStatus, p.fee, p.paid, p.due]); });
    download(`files_${tab}_${L.todayISO()}.csv`, "﻿" + L.toCsv(rows), "text/csv");
  };
}
