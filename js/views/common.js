// Shared view pieces: badges, record detail drawer, WhatsApp sending.
import * as L from "../logic.js";
import { store, can, getRecord, setFileStatus, setCardStatus, deleteRecord, logMessage } from "../store.js";
import { EVENTS, eventMessage } from "../events.js";
import { esc, icon, openDrawer, openModal, confirmBox, toast, priv, printHtml } from "../ui.js";

export const S = () => store.state;

const FILE_BADGE = {
  "Pic Received": "b-gray", "Sent to Partner": "b-blue", "Challan Received": "b-violet",
  "In Excise": "b-amber", "Back from Partner": "b-brand", Delivered: "b-green", Completed: "b-green",
};
export const fileBadge = (s) => `<span class="badge ${FILE_BADGE[s] || "b-gray"}">${esc(s)}</span>`;
export const payBadge = (p) =>
  `<span class="badge ${p.payStatus === "Paid" ? "b-green" : p.payStatus === "Partial" ? "b-amber" : "b-red"}">${p.payStatus}</span>`;
export function stepsBar(rec) {
  const i = L.FILE_STEPS.indexOf(L.tracking(rec).fileStatus);
  return `<span class="steps" title="Step ${i + 1} of 7">${L.FILE_STEPS.map((_, k) => `<i class="${k <= i ? "on" : ""}"></i>`).join("")}</span>`;
}

export function recordRow(r, { showDealer = true, compact = false } = {}) {
  const t = L.tracking(r);
  const p = L.payment(r);
  const stuck = L.stuckInfo(r, S().settings);
  return `<tr class="click" data-open="${esc(r.id)}">
    <td><div class="cell-main">${esc(r.fileId)}</div><div class="cell-sub">${L.fmtDate(r.receivingDate)}</div></td>
    <td><div class="cell-main">${esc(r.ownerName)}</div><div class="cell-sub">${esc(r.makeModel || "")}${r.plateNo && r.plateNo !== "PENDING ALLOTMENT" ? " · " + esc(r.plateNo) : ""}</div></td>
    ${showDealer ? `<td>${r.hasDealer ? esc(r.dealerName) : '<span class="faint">Direct</span>'}</td>` : ""}
    <td><div class="row">${fileBadge(t.fileStatus)}${stuck ? `<span class="badge b-red" title="Stuck since ${L.fmtDate(stuck.since)}">${stuck.days}d</span>` : ""}${L.isReadyForPickup(r) ? '<span class="badge b-brand">Ready</span>' : ""}</div><div style="margin-top:6px">${stepsBar(r)}</div></td>
    ${compact ? "" : `<td class="num">${L.fmtRs(p.fee)}<div class="cell-sub">${p.due > 0 ? "Due " + L.fmtRs(p.due) : "Paid"}</div></td>
    <td>${payBadge(p)}</td>`}
  </tr>`;
}

export function recordTable(list, opts = {}) {
  if (!list.length) return `<div class="empty"><b>${opts.emptyTitle || "No files here"}</b>${opts.emptyText || ""}</div>`;
  return `<div class="table-wrap"><table class="t"><thead><tr>
    <th>File</th><th>Owner / vehicle</th>${opts.showDealer === false ? "" : "<th>Dealer</th>"}<th>Status</th>${opts.compact ? "" : '<th class="num">Fee</th><th>Payment</th>'}
  </tr></thead><tbody>${list.map((r) => recordRow(r, opts)).join("")}</tbody></table></div>`;
}

// Clicking any row with data-open shows the record drawer.
export function bindRowOpen(root) {
  root.addEventListener("click", (e) => {
    const tr = e.target.closest("[data-open]");
    if (tr && !e.target.closest("button, a, input")) openRecordDrawer(tr.dataset.open);
  });
}

// ---------- Record detail drawer ----------
export function openRecordDrawer(id) {
  const r = getRecord(id);
  if (!r) return;
  const t = L.tracking(r);
  const p = L.payment(r);
  const pr = L.profitBreakdown(r);
  const next = L.nextFileStatus(r);
  const docs = r.docs || {};
  const docList = [["cnic", "CNIC copy"], ["invoice", "Invoice"], ["saleLetter", "Sale letter"], ["challan", "Challan"], ["formF", "Form F"], ["smartCard", "Smart card"]];
  const link = L.trackLink(r, S().settings);
  const wa = r.waLog || {};

  const d = openDrawer({
    title: `${esc(r.fileId)} · ${esc(r.ownerName)}`,
    body: `
      <div class="row wrap" style="margin-bottom:14px">${fileBadge(t.fileStatus)} ${payBadge(p)} ${r.submittedBySelf ? '<span class="badge b-violet">Self submitted</span>' : ""} ${r.hasChoiceNo ? '<span class="badge b-violet">Choice no.</span>' : ""} ${L.isReadyForPickup(r) ? '<span class="badge b-brand">Ready for pickup</span>' : ""}</div>
      ${next ? `<div class="alert blue" style="margin-bottom:14px;align-items:center"><span>Next step: <b>${esc(next)}</b></span><span class="spacer"></span><button class="btn btn-primary btn-sm" data-advance>${icon("arrow")} Move to ${esc(next)}</button></div>` : ""}
      <div class="money-box" style="margin-bottom:14px">
        <div><div class="l">Fee</div><div class="v">${L.fmtRs(p.fee)}</div></div>
        <div><div class="l">Received</div><div class="v">${L.fmtRs(p.paid)}</div></div>
        <div><div class="l">Balance due</div><div class="v" style="color:${p.due ? "#fbbf24" : "#4ade80"}">${L.fmtRs(p.due)}</div></div>
        ${can("money") ? `<div><div class="l">Govt cost</div><div class="v">${priv(L.totalCost(r))}</div></div>
        <div><div class="l">Paid partner</div><div class="v">${priv(pr.partnerPaid)}</div></div>
        <div><div class="l">Profit</div><div class="v">${priv(pr.finalProfit)}</div></div>` : ""}
      </div>
      <div class="section"><div class="section-t">Owner & vehicle</div><dl class="kv">
        <dt>Owner</dt><dd>${esc(r.ownerName)} ${r.fatherName ? `<span class="faint">s/o ${esc(r.fatherName)}</span>` : ""}</dd>
        <dt>CNIC</dt><dd>${r.cnicPending ? '<span class="badge b-amber">Pending</span>' : esc(r.cnic || "—")}</dd>
        <dt>Mobile</dt><dd>${esc(r.mobile || "—")}</dd>
        <dt>Make / model</dt><dd>${esc(r.makeModel || "—")}${r.motorWatts ? ` · ${esc(r.motorWatts)}W` : ""}</dd>
        <dt>Plate</dt><dd>${esc(r.plateNo || "—")}</dd>
        <dt>Engine / chassis</dt><dd>${esc(r.engineNo || "—")} / ${esc(r.chassisNo || "—")}</dd>
        <dt>Invoice / challan</dt><dd>${esc(r.invoiceNo || "—")} / ${esc(r.challanNo || "—")}</dd>
        <dt>Received</dt><dd>${L.fmtDate(r.receivingDate)} · ${r.docsMode === "physical" ? "Physical file" : "Photo only"}</dd>
        ${r.hasChoiceNo ? `<dt>Choice no.</dt><dd>${esc(r.choiceNoNote || "—")}</dd>` : ""}
      </dl></div>
      ${r.hasDealer ? `<div class="section"><div class="section-t">Dealer</div><dl class="kv">
        <dt>Dealer</dt><dd><a href="#/dealers/${encodeURIComponent(r.dealerName)}" data-close>${esc(r.dealerName)}</a></dd>
        <dt>Mobile</dt><dd>${esc(r.dealerMobile || "—")}</dd><dt>City</dt><dd>${esc(r.dealerCity || "—")}</dd>
      </dl>
      <div class="section-t" style="margin:14px 0 8px">WhatsApp updates ${S().settings.waAuto ? '<span class="badge b-green">Automatic</span>' : '<span class="badge b-gray">One-tap</span>'}</div>
      <div class="grid g2" style="gap:6px">
        ${Object.entries(EVENTS).map(([k, ev]) => `<button class="btn btn-sm" style="justify-content:flex-start" data-wa="${k}" title="${wa[k] ? "Sent " + esc(wa[k]) : "Not sent yet"}">
          <span style="color:${wa[k] ? "#15803d" : "#98a2b3"}">${wa[k] ? "✓" : "○"}</span> ${ev.group}: ${esc(ev.label.replace(/^(File|Card) /, ""))}</button>`).join("")}
      </div></div>` : ""}
      <div class="section"><div class="section-t">Tracking</div><dl class="kv">
        <dt>File</dt><dd>${esc(t.fileStatus)}</dd>
        <dt>Smart card</dt><dd><select class="input" data-card style="height:32px;max-width:240px">${L.CARD_STATUSES.map((c) => `<option ${c === t.cardStatus ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></dd>
        <dt>Number plates</dt><dd>${esc(t.platesStatus)}</dd>
        <dt>Documents</dt><dd>${docList.map(([k, l]) => `<span class="badge ${docs[k] ? "b-green" : "b-gray"}" style="margin:0 4px 4px 0">${docs[k] ? "✓" : "✗"} ${l}</span>`).join("")}</dd>
      </dl></div>
      <div class="section"><div class="section-t">Customer tracking link</div>
        ${link ? `<div class="row"><input class="input" readonly value="${esc(link)}" style="font-size:12px"><button class="btn btn-icon" data-copy title="Copy">${icon("copy")}</button></div>
        <div class="row wrap" style="margin-top:10px"><button class="btn btn-sm btn-wa" data-wa-client>${icon("whatsapp")} Send link to customer</button><a class="btn btn-sm" href="${esc(link)}" target="_blank" rel="noopener">${icon("eye")} Preview</a></div>`
        : '<p class="faint" style="margin:0">Link is created when the file is saved.</p>'}
      </div>
      <div class="section"><div class="section-t">History</div>
        ${(r.statusHistory || []).length ? `<ul class="timeline">${r.statusHistory.slice(0, 25).map((h) => `<li><div>${esc(h.text)}</div><div class="at">${esc(h.at)}</div></li>`).join("")}</ul>` : '<p class="faint" style="margin:0">No changes logged yet.</p>'}
        <p class="faint" style="font-size:11.5px;margin:8px 0 0">Created by ${esc(r.createdBy || "—")} · last edit by ${esc(r.updatedBy || "—")}</p>
      </div>`,
    footer: `${can("delete") ? `<button class="btn btn-danger" data-del>${icon("trash")} Delete</button>` : ""}<span class="spacer"></span>
      <button class="btn" data-print>${icon("print")} Receipt</button><button class="btn btn-primary" data-edit>${icon("edit")} Edit</button>`,
  });

  const el = d.el;
  el.querySelector("[data-advance]")?.addEventListener("click", async (e) => {
    e.target.disabled = true;
    const { events } = await setFileStatus(r, next);
    toast(`${r.fileId} → ${next}`);
    d.close(); openRecordDrawer(id);
    notifyEvents(events, id);
  });
  el.querySelector("[data-card]")?.addEventListener("change", async (e) => {
    const { events } = await setCardStatus(getRecord(id), e.target.value);
    toast(`Smart card → ${e.target.value}`);
    d.close(); openRecordDrawer(id);
    notifyEvents(events, id);
  });
  el.querySelector("[data-edit]").onclick = async () => {
    d.close();
    const { openRecordForm } = await import("./record-form.js");
    openRecordForm(id);
  };
  el.querySelector("[data-print]").onclick = () => printReceipt(r);
  el.querySelector("[data-del]")?.addEventListener("click", async () => {
    if (await confirmBox({ title: "Delete file?", text: `Delete <b>${esc(r.fileId)}</b> (${esc(r.ownerName)})? This cannot be undone.`, okLabel: "Delete", danger: true })) {
      await deleteRecord(id); d.close(); toast(`Deleted ${r.fileId}`);
    }
  });
  el.querySelector("[data-copy]")?.addEventListener("click", () => { navigator.clipboard?.writeText(link); toast("Link copied"); });
  el.querySelectorAll("[data-wa]").forEach((b) => (b.onclick = () => sendEventMessage(b.dataset.wa, getRecord(id))));
  el.querySelector("[data-wa-client]")?.addEventListener("click", () => {
    composeWhatsApp({
      to: r.mobile, toName: r.ownerName, kind: "client",
      text: L.fillTemplate(S().settings.waTemplateClient, r, S().settings), recordIds: [],
    });
  });
}

// ---------- WhatsApp ----------
// Opens an editable preview; "Open WhatsApp" launches wa.me and logs the message.
export function composeWhatsApp({ to, toName, kind, text, recordIds = [], onSent }) {
  const m = openModal({
    title: `${icon("whatsapp")} WhatsApp to ${esc(toName || to)}`.replace("<svg", '<svg style="width:18px;height:18px;vertical-align:-3px;color:#1fa855"'),
    body: `<label class="field"><span>Mobile number</span><input class="input" name="to" value="${esc(to || "")}" placeholder="03xxxxxxxxx"></label>
      <label class="field" style="margin-top:12px"><span>Message (you can edit before sending)</span><textarea class="input" name="text" rows="10">${esc(text)}</textarea></label>
      <p class="hint">Opens WhatsApp (app or web) with this message ready. Press send there.</p>`,
    footer: `<button class="btn" data-close>Cancel</button><button class="btn btn-wa" data-send>${icon("whatsapp")} Open WhatsApp</button>`,
  });
  m.el.querySelector("[data-send]").onclick = async () => {
    const num = m.el.querySelector("[name=to]").value;
    const msg = m.el.querySelector("[name=text]").value;
    if (L.digitsOnly(num).length < 10) return toast("Enter a valid mobile number", true);
    window.open(`https://wa.me/${L.waNumber(num)}?text=${encodeURIComponent(msg)}`, "_blank", "noopener");
    await logMessage({ kind, to: num, toName, text: msg, recordIds });
    m.close();
    toast("Message opened in WhatsApp and logged");
    onSent?.();
  };
}

export function dealerMobile(name, fallbackRecs = []) {
  const d = S().dealers.find((x) => String(x.name).toLowerCase() === String(name).toLowerCase());
  return d?.mobile || fallbackRecs.find((r) => r.dealerMobile)?.dealerMobile || "";
}

export function sendDealerMessage(kind, dealerName, recs, onSent) {
  const cfg = L.DEALER_MSG[kind];
  composeWhatsApp({
    to: dealerMobile(dealerName, recs), toName: dealerName, kind,
    text: L.fillDealerTemplate(S().settings[cfg.tpl] || L.DEFAULT_SETTINGS[cfg.tpl], dealerName, recs, S().settings),
    recordIds: recs.map((r) => r.id), onSent,
  });
}

// Send one file/card stage message to the dealer (manual one-tap).
export function sendEventMessage(eventKey, rec, onSent) {
  composeWhatsApp({
    to: dealerMobile(rec.dealerName, [rec]), toName: rec.dealerName, kind: eventKey,
    text: eventMessage(eventKey, rec, S().settings), recordIds: [rec.id], onSent,
  });
}

// Called after a save: in automatic mode the Cloud Function sends the messages;
// in one-tap mode we offer the matching messages right away.
export function notifyEvents(events, recId) {
  if (!events?.length) return;
  const rec = getRecord(recId);
  if (!rec?.hasDealer) return;
  if (S().settings.waAuto) {
    toast(`WhatsApp to ${rec.dealerName}: ${events.map((e) => EVENTS[e].label).join(", ")} (sending automatically)`);
    return;
  }
  const m = openModal({
    title: "Notify the dealer",
    body: `<p class="muted" style="margin-top:0">This change should be sent to <b>${esc(rec.dealerName)}</b>:</p>
      <div class="stack">${events.map((e) => `<div class="row"><span>${esc(EVENTS[e].label)}</span><span class="spacer"></span><button class="btn btn-wa btn-sm" data-ev="${e}">${icon("whatsapp")} Send</button></div>`).join("")}</div>`,
    footer: `<button class="btn" data-close>Not now</button>`,
  });
  m.el.querySelectorAll("[data-ev]").forEach((b) => (b.onclick = () => {
    b.disabled = true; b.textContent = "Opened";
    sendEventMessage(b.dataset.ev, getRecord(recId) || rec);
  }));
}

// After a batch action: one message per dealer per stage (files listed together).
export function notifyBatch(events) {
  if (!events?.length) return;
  if (S().settings.waAuto) { toast(`${events.length} WhatsApp update(s) will be sent automatically`); return; }
  const groups = new Map();
  events.forEach(({ e, id }) => {
    const r = getRecord(id);
    if (!r?.hasDealer) return;
    const k = `${r.dealerName}|${e}`;
    if (!groups.has(k)) groups.set(k, { dealer: r.dealerName, e, recs: [] });
    groups.get(k).recs.push(r);
  });
  if (!groups.size) return;
  const list = [...groups.values()];
  const m = openModal({
    title: "Notify dealers",
    body: `<p class="muted" style="margin-top:0">These dealers should be told about this update:</p><div class="stack">${list.map((g, i) => `<div class="row"><div><b>${esc(g.dealer)}</b><div class="faint" style="font-size:12px">${esc(EVENTS[g.e].label)} · ${g.recs.length} file(s)</div></div><span class="spacer"></span><button class="btn btn-wa btn-sm" data-g="${i}">${icon("whatsapp")} Send</button></div>`).join("")}</div>`,
    footer: `<button class="btn" data-close>Done</button>`,
  });
  m.el.querySelectorAll("[data-g]").forEach((b) => (b.onclick = () => {
    const g = list[Number(b.dataset.g)];
    b.disabled = true; b.textContent = "Opened";
    const s = S().settings;
    const text = g.recs.length === 1 ? eventMessage(g.e, g.recs[0], s)
      : `Assalam o Alaikum ${g.dealer},\n${EVENTS[g.e].label} — ${g.recs.length} files:\n${g.recs.map((r) => `• ${r.fileId} — ${r.ownerName} (${r.makeModel || "vehicle"})`).join("\n")}\n${s.agencyTitle} ${s.contact}`;
    composeWhatsApp({ to: dealerMobile(g.dealer, g.recs), toName: g.dealer, kind: g.e, text, recordIds: g.recs.map((r) => r.id) });
  }));
}

// ---------- Printing ----------
export function docHead(title) {
  const s = S().settings;
  return `<div class="head"><div><h1>${esc(s.agencyTitle)}</h1><div>${esc(s.region)} · ${esc(s.contact)}</div></div>
    <div style="text-align:right"><b>${esc(title)}</b><div>${L.fmtDate(L.todayISO())}</div></div></div>`;
}

export function printReceipt(r) {
  const p = L.payment(r);
  const t = L.tracking(r);
  printHtml(`${docHead("File Receipt")}
    <table><tbody>
      <tr><th>File no.</th><td>${esc(r.fileId)}</td><th>Received</th><td>${L.fmtDate(r.receivingDate)}</td></tr>
      <tr><th>Owner</th><td>${esc(r.ownerName)}</td><th>Father name</th><td>${esc(r.fatherName || "")}</td></tr>
      <tr><th>CNIC</th><td>${esc(r.cnicPending ? "Pending" : r.cnic)}</td><th>Mobile</th><td>${esc(r.mobile)}</td></tr>
      <tr><th>Make / model</th><td>${esc(r.makeModel)}</td><th>Plate</th><td>${esc(r.plateNo)}</td></tr>
      <tr><th>Engine no.</th><td>${esc(r.engineNo)}</td><th>Chassis no.</th><td>${esc(r.chassisNo)}</td></tr>
      <tr><th>Dealer</th><td>${esc(r.hasDealer ? r.dealerName : "Direct client")}</td><th>Status</th><td>${esc(t.fileStatus)}</td></tr>
      <tr><th>Total fee</th><td>${L.fmtRs(p.fee)}</td><th>Received</th><td>${L.fmtRs(p.paid)}</td></tr>
      <tr><th>Balance due</th><td colspan="3"><b>${L.fmtRs(p.due)}</b></td></tr>
    </tbody></table>
    ${r.trackToken ? `<p style="margin-top:14px">Track your file online: ${esc(L.trackLink(r, S().settings))}</p>` : ""}
    <div class="sign"><div>Customer signature</div><div>For ${esc(S().settings.providerName || "")}</div></div>`);
}
