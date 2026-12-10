// Plate numbers: files waiting for a registration number vs. assigned.
// Saving a number moves the file to the "Assigned" tab automatically.
import * as L from "../logic.js";
import { hasPlate, assignPlates } from "../store.js";
import { esc, icon, toast, download } from "../ui.js";
import { S, bindRowOpen, fileBadge } from "./common.js";

export const title = "Plate numbers";
let q = "";

export function render(el, params) {
  const tab = params.get("tab") === "assigned" ? "assigned" : "waiting";
  const all = S().records;
  const waiting = all.filter((r) => !hasPlate(r));
  const assigned = all.filter(hasPlate).sort((a, b) => String(b.plateAssignedOn || b.updatedAt || "").localeCompare(String(a.plateAssignedOn || a.updatedAt || "")));
  const s = q.trim().toLowerCase();
  const list = (tab === "waiting" ? waiting : assigned).filter((r) => !s || [r.fileId, r.ownerName, r.plateNo, r.engineNo, r.chassisNo, r.dealerName].some((v) => String(v || "").toLowerCase().includes(s)));

  el.innerHTML = `
    <div class="row wrap" style="margin-bottom:12px">
      <div class="tabs"><a class="tab ${tab === "waiting" ? "active" : ""}" href="#/plates">Waiting for plate number<span class="c">${waiting.length}</span></a>
        <a class="tab ${tab === "assigned" ? "active" : ""}" href="#/plates?tab=assigned">Plate assigned<span class="c">${assigned.length}</span></a></div>
      <span class="spacer"></span>
      <div class="search" style="width:260px">${icon("search")}<input class="input" data-q placeholder="Search…" value="${esc(q)}"></div>
      <button class="btn" data-csv>${icon("download")} CSV</button>
    </div>
    ${tab === "waiting" ? `<div class="alert blue" style="margin-bottom:12px">Type the number next to each file and press <b>Save plate numbers</b>. Saved files move to “Plate assigned” automatically.</div>` : ""}
    <div class="card"><div class="card-b flush" data-rows>${list.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>File</th><th>Owner / vehicle</th><th>Dealer</th><th>Status</th><th>${tab === "waiting" ? "Plate number" : "Plate"}</th></tr></thead><tbody>
      ${list.map((r) => `<tr class="click" data-open="${esc(r.id)}"><td><div class="cell-main">${esc(r.fileId)}</div><div class="cell-sub">${L.fmtDate(r.receivingDate)}</div></td>
        <td><div class="cell-main">${esc(r.ownerName)}</div><div class="cell-sub">${esc(r.makeModel || "")} · ${esc(r.engineNo || "")}</div></td>
        <td>${esc(r.hasDealer ? r.dealerName : "Direct")}</td><td>${fileBadge(L.tracking(r).fileStatus)}</td>
        <td>${tab === "waiting" ? `<input class="input" data-plate="${esc(r.id)}" placeholder="e.g. BQX-1234" style="width:150px;text-transform:uppercase">`
          : `<div class="row"><b style="font-size:14px;letter-spacing:.03em">${esc(r.plateNo)}</b><button class="btn btn-sm btn-ghost" data-change="${esc(r.id)}" title="Change">${icon("edit")}</button></div><div class="cell-sub">${r.plateAssignedOn ? "Assigned " + L.fmtDate(r.plateAssignedOn) : ""}</div>`}</td></tr>`).join("")}
      </tbody></table></div>` : `<div class="empty"><b>${tab === "waiting" ? "Every file has a plate number" : "No plate numbers assigned yet"}</b></div>`}</div>
      ${tab === "waiting" && list.length ? `<div class="modal-f" style="border-radius:0 0 14px 14px"><span class="faint" data-n style="margin-right:auto;font-size:12.5px">0 entered</span><button class="btn btn-primary" data-save>${icon("check")} Save plate numbers</button></div>` : ""}</div>`;

  bindRowOpen(el.querySelector("[data-rows]"));
  const qi = el.querySelector("[data-q]");
  qi.oninput = () => { q = qi.value; render(el, params); const n = el.querySelector("[data-q]"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
  const inputs = [...el.querySelectorAll("[data-plate]")];
  const entered = () => inputs.filter((i) => i.value.trim()).map((i) => ({ id: i.dataset.plate, plateNo: i.value }));
  inputs.forEach((i, k) => {
    i.oninput = () => (el.querySelector("[data-n]").textContent = `${entered().length} entered`);
    i.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); (inputs[k + 1] || el.querySelector("[data-save]")).focus(); } };
  });
  el.querySelector("[data-save]")?.addEventListener("click", async (e) => {
    const list = entered();
    if (!list.length) return toast("Type at least one plate number", true);
    const taken = new Map(S().records.filter(hasPlate).map((r) => [r.plateNo.toUpperCase(), r.fileId]));
    const clash = list.find((x) => taken.has(x.plateNo.trim().toUpperCase()));
    if (clash) return toast(`${clash.plateNo.toUpperCase()} is already used on ${taken.get(clash.plateNo.trim().toUpperCase())}`, true);
    e.currentTarget.disabled = true;
    await assignPlates(list);
    toast(`${list.length} plate number(s) saved — moved to “Plate assigned”`);
  });
  el.querySelectorAll("[data-change]").forEach((b) => (b.onclick = async () => {
    const r = S().records.find((x) => x.id === b.dataset.change);
    const v = prompt(`New plate number for ${r.fileId} (leave empty to move back to waiting):`, r.plateNo);
    if (v === null) return;
    if (!v.trim()) await assignPlates([{ id: r.id, plateNo: "PENDING ALLOTMENT" }]);
    else await assignPlates([{ id: r.id, plateNo: v }]);
    toast("Plate number updated");
  }));
  el.querySelector("[data-csv]").onclick = () => {
    const rows = [["File", "Owner", "Dealer", "Vehicle", "Engine", "Chassis", "Plate", "Assigned on"]];
    list.forEach((r) => rows.push([r.fileId, r.ownerName, r.dealerName || "", r.makeModel, r.engineNo, r.chassisNo, hasPlate(r) ? r.plateNo : "", r.plateAssignedOn || ""]));
    download(`plates_${tab}_${L.todayISO()}.csv`, "﻿" + L.toCsv(rows), "text/csv");
  };
}
