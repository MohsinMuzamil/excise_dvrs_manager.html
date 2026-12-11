// File movements: record a whole batch collected / received / handed over in
// one go. Every file in the batch is updated automatically and the batch is
// kept as a log you can print as a signed sheet.
import * as L from "../logic.js";
import { MOVEMENTS, recordMovement, undoMovement, getRecord, hasPlate } from "../store.js";
import { esc, icon, toast, printHtml, openModal, confirmBox } from "../ui.js";
import { S, docHead, notifyBatch, fileBadge } from "./common.js";

export const title = "File movements";

// Which files make sense for each movement type (shown as suggestions).
const CANDIDATES = {
  received_physical: (r, t) => r.docsMode !== "physical" && !L.isCompleted(r),
  sent_partner: (r, t) => !L.isCompleted(r) && ["Pic Received", "Challan Received"].includes(t.fileStatus) && !r.submittedBySelf,
  sent_excise: (r, t) => !L.isCompleted(r) && ["Pic Received", "Sent to Partner", "Challan Received"].includes(t.fileStatus),
  collected_excise: (r, t) => t.fileStatus === "In Excise",
  back_partner: (r, t) => ["Sent to Partner", "Challan Received", "In Excise"].includes(t.fileStatus),
  returned_dealer: (r) => L.isReadyForPickup(r) && L.tracking(r).fileStatus === "Back from Partner",
  cards_collected: (r, t) => ["Not Yet Issued", "In Excise", "In Transit (Post)"].includes(t.cardStatus) && (L.FILE_ORDER[t.fileStatus] ?? 0) >= 3,
  cards_handed: (r, t) => t.cardStatus === "Received at Office",
  plates_collected: (r, t) => !["N/A", "Received at Office", "Delivered to Client"].includes(t.platesStatus),
  plates_handed: (r, t) => t.platesStatus === "Received at Office",
};

let draft = { type: "collected_excise", date: L.todayISO(), person: "", notes: "", ids: [] };

export function render(el, params) {
  if (params.get("id")) return renderOne(el, params.get("id"));
  const { records, movements } = S();
  const cand = records.filter((r) => CANDIDATES[draft.type](r, L.tracking(r)) && !draft.ids.includes(r.id));
  const picked = draft.ids.map(getRecord).filter(Boolean);

  el.innerHTML = `
    <div class="card"><div class="card-h"><h3>Record a movement</h3><span class="faint" style="font-size:12.5px">Pick the files, save once — all of them update.</span></div>
    <div class="card-b">
      <div class="grid g4">
        <label class="field" style="grid-column:span 2"><span>What happened?</span><select class="input" data-type>
          <optgroup label="Coming in">${Object.entries(MOVEMENTS).filter(([, m]) => m.dir === "in").map(([k, m]) => `<option value="${k}" ${k === draft.type ? "selected" : ""}>${esc(m.label)}</option>`).join("")}</optgroup>
          <optgroup label="Going out">${Object.entries(MOVEMENTS).filter(([, m]) => m.dir === "out").map(([k, m]) => `<option value="${k}" ${k === draft.type ? "selected" : ""}>${esc(m.label)}</option>`).join("")}</optgroup></select></label>
        <label class="field"><span>Date</span><input class="input" type="date" data-date value="${draft.date}"></label>
        <label class="field"><span>${MOVEMENTS[draft.type].dir === "in" ? "Received from / brought by" : "Handed to"}</span><input class="input" data-person value="${esc(draft.person)}" placeholder="Name"></label>
      </div>
      <div class="row" style="margin-top:14px">
        <div class="search" style="flex:1">${icon("search")}<input class="input" data-find placeholder="Type or scan file no., engine, chassis, plate or owner — Enter adds it"></div>
        <input class="input" data-notes value="${esc(draft.notes)}" placeholder="Notes (optional)" style="max-width:280px">
      </div>
      <div data-hits></div>
      <div class="grid g2" style="margin-top:14px;align-items:start">
        <div class="section"><div class="section-t">In this batch <span class="badge b-brand">${picked.length}</span><span class="spacer"></span>${picked.length ? `<button class="btn btn-sm btn-ghost" data-clear>Clear</button>` : ""}</div>
          ${picked.length ? `<table class="t"><tbody>${picked.map((r) => `<tr><td class="cell-main">${esc(r.fileId)}</td><td>${esc(r.ownerName)}<div class="cell-sub">${esc(r.hasDealer ? r.dealerName : "Direct")}</div></td><td>${fileBadge(L.tracking(r).fileStatus)}</td><td class="right"><button class="btn btn-sm btn-ghost" data-rm="${esc(r.id)}">${icon("x")}</button></td></tr>`).join("")}</tbody></table>`
            : `<p class="faint" style="margin:0">No files yet. Search above, or add from the suggestions.</p>`}</div>
        <div class="section"><div class="section-t">Suggested for this movement <span class="badge b-gray">${cand.length}</span><span class="spacer"></span>${cand.length ? `<button class="btn btn-sm" data-addall>Add all</button>` : ""}</div>
          ${cand.length ? `<div style="max-height:320px;overflow:auto"><table class="t"><tbody>${cand.map((r) => `<tr class="click" data-add="${esc(r.id)}"><td class="cell-main">${esc(r.fileId)}</td><td>${esc(r.ownerName)}<div class="cell-sub">${esc(r.hasDealer ? r.dealerName : "Direct")} · ${esc(r.makeModel || "")}</div></td><td class="right">${icon("plus")}</td></tr>`).join("")}</tbody></table></div>`
            : `<p class="faint" style="margin:0">No files are at the right stage for this movement.</p>`}</div>
      </div>
    </div>
    <div class="modal-f" style="border-radius:0 0 14px 14px"><span class="faint" style="margin-right:auto;font-size:12.5px">${esc(effectText(draft.type))}</span>
      <button class="btn btn-primary" data-save ${picked.length ? "" : "disabled"}>${icon("check")} Save movement (${picked.length})</button></div></div>

    <div class="card" style="margin-top:16px"><div class="card-h"><h3>Movement log</h3></div><div class="card-b flush">
      ${movements.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Date</th><th>Movement</th><th class="num">Files</th><th>Person</th><th>Recorded by</th></tr></thead><tbody>
      ${movements.slice(0, 100).map((m) => `<tr class="click" data-mv="${esc(m.id)}"><td class="nowrap">${L.fmtDate(m.date)}</td><td><span class="badge ${m.dir === "in" ? "b-green" : "b-blue"}">${m.dir === "in" ? "IN" : "OUT"}</span> ${m.undone ? `<s class="faint">${esc(m.label)}</s> <span class="badge b-gray">Undone</span>` : esc(m.label)}${m.notes ? `<div class="cell-sub">${esc(m.notes)}</div>` : ""}</td>
        <td class="num">${m.count}</td><td>${esc(m.person || "—")}</td><td>${esc(m.createdBy || "")}</td></tr>`).join("")}</tbody></table></div>`
        : `<div class="empty"><b>No movements yet</b>Each batch you save appears here.</div>`}</div></div>`;

  const rerender = () => render(el, params);
  el.querySelector("[data-type]").onchange = (e) => { draft.type = e.target.value; rerender(); };
  el.querySelector("[data-date]").onchange = (e) => (draft.date = e.target.value);
  el.querySelector("[data-person]").oninput = (e) => (draft.person = e.target.value);
  el.querySelector("[data-notes]").oninput = (e) => (draft.notes = e.target.value);
  el.querySelector("[data-clear]")?.addEventListener("click", () => { draft.ids = []; rerender(); });
  el.querySelector("[data-addall]")?.addEventListener("click", () => { draft.ids.push(...cand.map((r) => r.id)); rerender(); });
  el.querySelectorAll("[data-add]").forEach((tr) => (tr.onclick = () => { draft.ids.push(tr.dataset.add); rerender(); }));
  el.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = () => { draft.ids = draft.ids.filter((x) => x !== b.dataset.rm); rerender(); }));
  el.querySelectorAll("[data-mv]").forEach((tr) => (tr.onclick = () => (location.hash = `#/movements/${tr.dataset.mv}`)));

  // Search / scanner input
  const find = el.querySelector("[data-find]");
  const hitsBox = el.querySelector("[data-hits]");
  const search = () => {
    const q = find.value.trim().toLowerCase();
    if (q.length < 2) return [];
    return records.filter((r) => !draft.ids.includes(r.id) && [r.fileId, r.engineNo, r.chassisNo, r.plateNo, r.ownerName, r.challanNo].some((v) => String(v || "").toLowerCase().includes(q))).slice(0, 8);
  };
  find.oninput = () => {
    const hits = search();
    hitsBox.innerHTML = hits.length ? `<div class="section" style="margin-top:8px;padding:6px 8px">${hits.map((r) => `<div class="row" style="padding:5px 6px;cursor:pointer;border-radius:6px" data-hit="${esc(r.id)}"><b>${esc(r.fileId)}</b><span>${esc(r.ownerName)}</span><span class="faint">${esc(r.engineNo || "")}</span><span class="spacer"></span>${fileBadge(L.tracking(r).fileStatus)}</div>`).join("")}</div>`
      : find.value.trim().length >= 2 ? `<p class="hint">No file matches “${esc(find.value)}”.</p>` : "";
    hitsBox.querySelectorAll("[data-hit]").forEach((h) => (h.onclick = () => { draft.ids.push(h.dataset.hit); rerender(); el.querySelector("[data-find]").focus(); }));
  };
  find.onkeydown = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const hits = search();
    if (!hits.length) return toast("No matching file", true);
    draft.ids.push(hits[0].id); rerender();
    el.querySelector("[data-find]").focus();
  };

  el.querySelector("[data-save]").onclick = async (e) => {
    e.currentTarget.disabled = true;
    try {
      const { movement, events } = await recordMovement({ type: draft.type, date: draft.date, person: draft.person, notes: draft.notes, recordIds: [...draft.ids] });
      draft = { ...draft, ids: [], notes: "", person: "" };
      toast(`${movement.count} file(s) updated — ${movement.label}`);
      const m = openModal({ title: "Movement saved", body: `<p style="margin-top:0"><b>${movement.count}</b> file(s): ${esc(movement.label)}.</p>`, footer: `<button class="btn" data-close>Close</button><button class="btn btn-primary" data-print>${icon("print")} Print sheet</button>`, onClose: () => notifyBatch(events) });
      m.el.querySelector("[data-print]").onclick = () => printMovement(movement);
    } catch (err) { console.error(err); toast("Could not save: " + err.message, true); }
  };
}

function effectText(type) {
  const M = MOVEMENTS[type];
  if (M.file) return `Each file → “${M.file}”`;
  if (M.card) return `Each smart card → “${M.card}”`;
  if (M.plates) return `Number plates → “${M.plates}”`;
  return "Each file → physical file received";
}

function renderOne(el, id) {
  const m = S().movements.find((x) => x.id === id);
  if (!m) { el.innerHTML = `<div class="empty">Movement not found. <a href="#/movements">Back</a></div>`; return; }
  const recs = m.recordIds.map(getRecord).filter(Boolean);
  el.innerHTML = `<div class="row" style="margin-bottom:14px"><a class="btn btn-ghost btn-sm" href="#/movements">← All movements</a><span class="spacer"></span>${m.undone ? "" : `<button class="btn btn-danger" data-undo>Undo this movement</button>`}<button class="btn btn-primary" data-print>${icon("print")} Print sheet</button></div>
    ${m.undone ? `<div class="alert amber" style="margin-bottom:14px">${icon("alert")}<span>This movement was <b>undone</b>${m.undoneBy ? ` by ${esc(m.undoneBy)}` : ""}. The files were put back to how they were before.</span></div>` : ""}
    <div class="card"><div class="card-h"><h3>${esc(m.label)}</h3><span class="badge ${m.dir === "in" ? "b-green" : "b-blue"}">${m.dir === "in" ? "IN" : "OUT"}</span>${m.undone ? ' <span class="badge b-gray">Undone</span>' : ""}</div>
      <div class="card-b"><dl class="kv"><dt>Date</dt><dd>${L.fmtDate(m.date)}</dd><dt>Person</dt><dd>${esc(m.person || "—")}</dd><dt>Notes</dt><dd>${esc(m.notes || "—")}</dd><dt>Recorded by</dt><dd>${esc(m.createdBy || "")}</dd></dl></div>
      <div class="card-b flush"><table class="t"><thead><tr><th>File</th><th>Owner</th><th>Dealer</th><th>Vehicle</th><th>Now</th></tr></thead><tbody>
      ${recs.map((r) => `<tr><td class="cell-main">${esc(r.fileId)}</td><td>${esc(r.ownerName)}</td><td>${esc(r.hasDealer ? r.dealerName : "Direct")}</td><td>${esc(r.makeModel || "")}</td><td>${fileBadge(L.tracking(r).fileStatus)}</td></tr>`).join("")}</tbody></table></div></div>`;
  el.querySelector("[data-print]").onclick = () => printMovement(m);
  el.querySelector("[data-undo]")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    if (!(await confirmBox({ title: "Undo this movement?", text: `The ${recs.length} file(s) go back to how they were before “${esc(m.label)}” on ${L.fmtDate(m.date)}. No WhatsApp message is sent. The movement stays in the log marked “Undone”.`, okLabel: "Undo", danger: true }))) return;
    btn.disabled = true;
    try {
      const res = await undoMovement(m);
      toast(`Undone — ${res.files} file(s) put back${res.skipped.length ? `; check ${res.skipped.join(", ")} by hand` : ""}`);
    } catch (err) { toast(err.message || String(err), true); btn.disabled = false; }
  });
}

export function printMovement(m) {
  const recs = m.recordIds.map(getRecord).filter(Boolean);
  printHtml(`${docHead(m.label)}
    <p>Date: <b>${L.fmtDate(m.date)}</b> · ${m.dir === "in" ? "Received from" : "Handed to"}: <b>${esc(m.person || "")}</b>${m.notes ? ` · ${esc(m.notes)}` : ""}</p>
    <table><thead><tr><th>#</th><th>File</th><th>Owner / father</th><th>CNIC</th><th>Vehicle</th><th>Engine / chassis</th><th>Plate</th><th>Dealer</th></tr></thead><tbody>
    ${recs.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.fileId)}</td><td>${esc(r.ownerName)}<br>${esc(r.fatherName || "")}</td><td>${esc(r.cnic || "")}</td><td>${esc(r.makeModel || "")}</td><td>${esc(r.engineNo || "")}<br>${esc(r.chassisNo || "")}</td><td>${esc(hasPlate(r) ? r.plateNo : "")}</td><td>${esc(r.hasDealer ? r.dealerName : "")}</td></tr>`).join("")}
    </tbody></table><p>Total: ${recs.length} file(s)</p>
    <div class="sign"><div>${m.dir === "in" ? "Handed over by" : "Received by"} ${esc(m.person || "")}</div><div>For ${esc(S().settings.providerName)}</div></div>`);
}
