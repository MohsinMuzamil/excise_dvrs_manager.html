import * as L from "../logic.js";
import { store, can } from "../store.js";
import { esc, icon, priv, isRevealed } from "../ui.js";
import { recordTable, bindRowOpen, S } from "./common.js";
import { lastDownload } from "./data.js";

export const title = "Dashboard";

export function render(el) {
  const { records, settings, partnerPayments } = S();
  const today = L.todayISO();
  const active = records.filter((r) => !L.isCompleted(r));
  const stuck = active.filter((r) => L.stuckInfo(r, settings));
  const ready = records.filter(L.isReadyForPickup);
  const cardsReady = records.filter((r) => L.tracking(r).cardStatus === "Received at Office");
  const dealerCredit = (S().dealerPayments || []).reduce((s, p) => s + L.num(p.creditDelta), 0);
  const pendingDue = records.reduce((s, r) => s + L.payment(r).due, 0) - dealerCredit;
  const wrongTotals = can("money") ? L.fileChecks(records, settings).filter((x) => x.probs.some((p) => p.level === "error")).length : 0;
  const last = lastDownload();
  const backupDays = last ? L.daysBetween(last) : null;
  const needBackup = can("admin") && !settings.autoBackupOn && (backupDays === null || backupDays > 7);
  const net = records.reduce((s, r) => s + L.profitBreakdown(r).finalProfit, 0); // fee − govt cost
  const partnerDue = records.filter((r) => L.isOwedToPartner(r, settings)).reduce((s, r) => s + L.partnerBreakdown(r).due, 0);
  const partnerNet = Math.max(0, L.partnerAccount(records, partnerPayments, settings).net);
  const receivedToday = records.filter((r) => r.receivingDate === today).length;
  const deliveredToday = records.filter((r) => (r.fileRecovery?.date || r.cardDelivery?.date) === today).length;
  const issues = records.filter((r) => L.dataIssues(r).length).length;

  const steps = L.FILE_STEPS.slice(0, 5).concat("Completed");
  const counts = steps.map((s) => s === "Completed" ? records.filter(L.isCompleted).length : active.filter((r) => L.tracking(r).fileStatus === s).length);
  const maxC = Math.max(1, ...counts);

  el.innerHTML = `
    ${stuck.length ? `<div class="alert red" style="margin-bottom:14px;align-items:center">${icon("alert")}<span><b>${stuck.length}</b> file(s) stuck longer than ${settings.stuckDaysThreshold} days.</span><span class="spacer"></span><a class="btn btn-sm" href="#/files?tab=Stuck">Show</a></div>` : ""}
    ${wrongTotals ? `<div class="alert amber" style="margin-bottom:14px;align-items:center">${icon("alert")}<span><b>${wrongTotals}</b> file(s) have wrong money figures (fee 0, cost 0, overpaid or same file no.).</span><span class="spacer"></span><a class="btn btn-sm" href="#/checks">Check totals</a></div>` : ""}
    ${needBackup ? `<div class="alert amber" style="margin-bottom:14px;align-items:center">${icon("download")}<span>${backupDays === null ? "No backup downloaded in this browser yet." : `Last backup was ${backupDays} days ago.`} The free Supabase plan keeps no backups for you.</span><span class="spacer"></span><a class="btn btn-sm" href="#/data">Back up now</a></div>` : ""}
    <div class="grid g4">
      <div class="stat"><div class="label">Active files</div><div class="value">${active.length}</div><div class="foot">${records.length} total · ${receivedToday} received today</div></div>
      <div class="stat"><div class="label">Ready for pickup</div><div class="value" style="color:var(--brand)">${ready.length}</div><div class="foot">${cardsReady.length} smart card(s) at office</div></div>
      <div class="stat"><div class="label">Balance to collect</div><div class="value" style="color:var(--amber)">${L.fmtRs(pendingDue)}</div><div class="foot">${deliveredToday} delivered today</div></div>
      ${can("money") ? `<div class="stat click" data-reveal><div class="label">Profit (all files) ${icon(isRevealed() ? "eye" : "eyeOff", "")}</div><div class="value" style="color:var(--green)">${priv(net)}</div><div class="foot">Partner owed: ${priv(partnerNet)}</div></div>`
        : `<div class="stat"><div class="label">Data to fix</div><div class="value">${issues}</div><div class="foot">wrong CNIC / mobile</div></div>`}
    </div>

    <div class="card" style="margin-top:16px">
      <div class="card-h"><h3>Pipeline</h3><span class="spacer"></span><a class="btn btn-sm btn-ghost" href="#/files">All files ${icon("arrow")}</a></div>
      <div class="pipeline">${steps.map((s, i) => `<a class="pipe" href="#/files?tab=${encodeURIComponent(s)}">
        <div class="n">${counts[i]}</div><div class="l">${i < 5 ? `${i + 1}. ` : "✓ "}${esc(s)}</div><div class="bar"><i style="width:${Math.round((counts[i] / maxC) * 100)}%"></i></div></a>`).join("")}</div>
    </div>

    <div class="grid g2" style="margin-top:16px;align-items:start">
      <div class="card"><div class="card-h"><h3>Ready for pickup</h3><span class="badge b-brand">${ready.length}</span><span class="spacer"></span><a class="btn btn-sm btn-ghost" href="#/whatsapp">Notify dealers</a></div>
        <div class="card-b flush" data-rows>${recordTable(ready.slice(0, 8), { compact: true, emptyTitle: "Nothing waiting", emptyText: "Files appear here when back from partner." })}</div></div>
      <div class="card"><div class="card-h"><h3>Recently added</h3><span class="spacer"></span><button class="btn btn-sm btn-primary" data-new>${icon("plus")} New file</button></div>
        <div class="card-b flush" data-rows>${recordTable(records.slice(0, 8), { compact: true, showDealer: false, emptyTitle: "No files yet", emptyText: "Add your first file or import a backup in Data & backup." })}</div></div>
    </div>`;

  el.querySelectorAll("[data-rows]").forEach(bindRowOpen);
  el.querySelector("[data-new]").onclick = async () => (await import("./record-form.js")).openRecordForm();
  el.querySelector("[data-reveal]")?.addEventListener("click", () => document.dispatchEvent(new Event("toggle-privacy")));
}
