// Import old data, export backups, and check records for bad CNIC / mobile.
import * as L from "../logic.js";
import { can, exportBackup, importBackup, saveSettings } from "../store.js";
import { isEncryptedBackup, decryptBackup } from "../backup-crypto.js";
import { esc, icon, toast, download, confirmBox } from "../ui.js";
import { S, bindRowOpen } from "./common.js";

export const title = "Data & backup";
export const LAST_KEY = "dvrs_last_backup";
export const lastDownload = () => { try { return localStorage.getItem(LAST_KEY) || ""; } catch { return ""; } };
let lastResult = "";

export function render(el) {
  const issues = S().records.map((r) => ({ r, list: L.dataIssues(r) })).filter((x) => x.list.length);
  el.innerHTML = `
    <div class="grid g2" style="align-items:start">
      <div class="card"><div class="card-h"><h3>${icon("upload", "")} Import data</h3></div><div class="card-b">
        <p class="muted" style="margin-top:0">Bring in records from the <b>old system</b> (its “Backup JSON” file) or a backup from this system. Existing files with the same ID are updated, nothing is deleted.</p>
        ${can("admin") ? `<input type="file" accept=".json,application/json" data-file class="input" style="padding:6px">
        <div data-preview style="margin-top:12px">${lastResult}</div>` : `<div class="alert amber">Only an admin can import data.</div>`}
      </div></div>
      <div class="card"><div class="card-h"><h3>${icon("download", "")} Backup</h3></div><div class="card-b">
        <p class="muted" style="margin-top:0">Everything is saved in the cloud automatically. A backup file is an extra copy you keep yourself.</p>
        <div class="row wrap"><button class="btn btn-primary" data-json>${icon("download")} Download full backup (JSON)</button><button class="btn" data-csv>Files as CSV (Excel)</button></div>
        <p class="hint">Last downloaded in this browser: ${lastDownload() ? L.fmtDate(lastDownload()) : "never"}.</p>
        ${can("admin") ? `<label class="check" style="margin-top:6px"><input type="checkbox" data-auto ${S().settings.autoBackupOn ? "checked" : ""}> Weekly email backup is set up (hides the backup reminder on the Dashboard)</label>` : ""}
        <p class="hint">Weekly emailed backups open here too: choose the <b>.encrypted.json</b> file under Import and type the backup password.</p>
      </div></div>
    </div>
    <div class="card" style="margin-top:16px"><div class="card-h"><h3>Data check — CNIC & mobile</h3><span class="badge ${issues.length ? "b-amber" : "b-green"}">${issues.length}</span></div>
      <div class="card-b flush" data-rows>${issues.length ? `<table class="t"><tbody>${issues.map(({ r, list }) => `<tr class="click" data-open="${esc(r.id)}"><td class="cell-main">${esc(r.fileId)}</td><td>${esc(r.ownerName)}</td>
        <td>${esc(r.cnic || "—")}<div class="cell-sub">${esc(r.mobile || "—")}</div></td><td>${list.map((x) => `<span class="badge b-amber">${x}</span>`).join(" ")}</td></tr>`).join("")}</tbody></table>`
        : `<div class="empty"><b>All CNICs and mobiles look correct</b></div>`}</div></div>`;

  bindRowOpen(el.querySelector("[data-rows]"));
  el.querySelector("[data-json]").onclick = () => {
    download(`Excise_DVRS_Backup_${L.todayISO()}.json`, JSON.stringify(exportBackup(), null, 2));
    try { localStorage.setItem(LAST_KEY, L.todayISO()); } catch { /* private mode */ }
    toast("Backup downloaded"); render(el);
  };
  el.querySelector("[data-auto]")?.addEventListener("change", async (e) => { await saveSettings({ ...S().settings, autoBackupOn: e.target.checked }); toast("Saved"); });
  el.querySelector("[data-csv]").onclick = () => {
    const rows = [["File no", "Received", "Owner", "Father", "CNIC", "Mobile", "Dealer", "Make/model", "Plate", "Engine", "Chassis", "File status", "Card status", "Fee", "Paid", "Due"]];
    S().records.forEach((r) => { const t = L.tracking(r), p = L.payment(r); rows.push([r.fileId, r.receivingDate, r.ownerName, r.fatherName, r.cnic, r.mobile, r.hasDealer ? r.dealerName : "", r.makeModel, r.plateNo, r.engineNo, r.chassisNo, t.fileStatus, t.cardStatus, p.fee, p.paid, p.due]); });
    download(`Excise_DVRS_Files_${L.todayISO()}.csv`, "﻿" + L.toCsv(rows), "text/csv");
  };
  const input = el.querySelector("[data-file]");
  if (!input) return;
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    const box = el.querySelector("[data-preview]");
    let data;
    try { data = JSON.parse(await file.text()); } catch { box.innerHTML = `<div class="alert red">That file is not valid JSON.</div>`; return; }
    if (isEncryptedBackup(data)) {
      const locked = data;
      box.innerHTML = `<div class="section"><p style="margin-top:0">This is a <b>password-protected</b> backup${locked.createdAt ? ` from ${esc(L.fmtDate(String(locked.createdAt).slice(0, 10)))}` : ""}${locked.counts ? ` (${locked.counts.files} files)` : ""}.</p>
        <form class="row wrap" data-unlock><input class="input" type="password" name="pass" placeholder="Backup password" style="width:240px" autocomplete="off"><button class="btn btn-primary">Open</button></form></div>`;
      await new Promise((resolve) => {
        const f = box.querySelector("[data-unlock]");
        f.onsubmit = async (e) => {
          e.preventDefault();
          try { data = await decryptBackup(locked, f.pass.value); resolve(); } catch (err) { toast(err.message, true); f.pass.select(); }
        };
      });
    }
    if (!Array.isArray(data.records)) { box.innerHTML = `<div class="alert red">No records found — is this an Excise DVRS backup file?</div>`; return; }
    const existing = new Set(S().records.map((r) => r.id));
    const upd = data.records.filter((r) => existing.has(r.id)).length;
    box.innerHTML = `<div class="section"><dl class="kv">
      <dt>Files</dt><dd>${data.records.length} (${data.records.length - upd} new, ${upd} update)</dd>
      <dt>Dealers</dt><dd>${(data.dealers || []).length}</dd>
      <dt>Payments</dt><dd>${(data.dealerPayments || []).length} dealer · ${(data.partnerPayments || []).length} partner</dd>
      <dt>Exported</dt><dd>${esc(data.exportedAt || "unknown")}</dd></dl>
      <button class="btn btn-primary" style="margin-top:12px" data-go>Import now</button><div class="hint" data-prog></div></div>`;
    box.querySelector("[data-go]").onclick = async (e) => {
      if (!(await confirmBox({ title: "Import data?", text: `Import ${data.records.length} files and their dealers, payments and settings into the live system?`, okLabel: "Import" }))) return;
      e.target.disabled = true;
      try {
        const res = await importBackup(data, (n, t) => (box.querySelector("[data-prog]").textContent = `Saving… ${n} / ${t}`));
        lastResult = `<div class="alert green">Imported ${res.records} files, ${res.dealers} dealers, ${res.payments} payments. No WhatsApp messages were sent for old stages.</div>`;
        const live = document.querySelector("[data-preview]");
        if (live) live.innerHTML = lastResult;
      } catch (err) { console.error(err); box.querySelector("[data-prog]").textContent = "Import failed: " + (err.message || err); e.target.disabled = false; }
    };
  };
}
