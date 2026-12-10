// WhatsApp centre: grouped "ready for pickup" lists per dealer, pending stage
// notifications not yet sent, and the full message log.
import * as L from "../logic.js";
import { EVENTS, detectEvents } from "../events.js";
import { esc, icon } from "../ui.js";
import { S, sendDealerMessage, sendEventMessage } from "./common.js";

export const title = "WhatsApp";
const KIND_LABEL = { daily_report: "Daily report", reminder: "Collect reminder", client: "Customer update", partner: "Partner statement", pickup: "Pickup list" };

// Stages a dealer file has reached but whose message was never sent.
function unsent(rec) {
  if (!rec.hasDealer) return [];
  const t = L.tracking(rec);
  const order = L.FILE_ORDER[t.fileStatus] ?? 0;
  const reached = [];
  if (rec.docsMode === "physical") reached.push("file_received");
  if (order === 4) reached.push("file_ready");
  if (order >= 5 && rec.fileRecovery?.date === L.todayISO()) reached.push("file_collected");
  if (t.cardStatus === "In Transit (Post)") reached.push("card_in_transit");
  if (t.cardStatus === "Received at Office") reached.push("card_ready");
  if (t.cardStatus === "Delivered to Client" && rec.cardDelivery?.date === L.todayISO()) reached.push("card_collected");
  const log = rec.waLog || {};
  return reached.filter((e) => !log[e]);
}

export function render(el) {
  const { records, messageHistory, settings } = S();
  const auto = !!settings.waAuto;
  const readyByDealer = new Map();
  records.filter((r) => r.hasDealer && L.isReadyForPickup(r)).forEach((r) => {
    const k = r.dealerName;
    if (!readyByDealer.has(k)) readyByDealer.set(k, []);
    readyByDealer.get(k).push(r);
  });
  const pending = records.flatMap((r) => unsent(r).map((e) => ({ r, e })));
  const today = L.todayISO();
  const todayStamp = today.split("-").reverse().join("-");
  const dealerRows = [...new Set(records.filter((r) => r.hasDealer).map((r) => r.dealerName))].sort().map((name) => {
    const recs = L.dealerRecords(records, name);
    const sm = L.dealerSummary(recs, today, today);
    return { name, recs, pending: sm.pending, ready: sm.ready.length, today: sm.updated.length,
      sentToday: messageHistory.some((m) => m.kind === "daily_report" && m.toName === name && String(m.sentAt || "").startsWith(todayStamp)) };
  }).filter((d) => d.pending || d.today);

  el.innerHTML = `
    <div class="alert ${auto ? "green" : "amber"}" style="margin-bottom:14px">${icon("whatsapp")}<span>${auto
      ? "<b>Automatic mode is ON.</b> Dealers get file and card updates from the WhatsApp Business API the moment a status changes. Failed sends show below as “not sent”."
      : "<b>One-tap mode.</b> When a file or card changes stage you get a ready-made WhatsApp message to send. Turn on automatic sending in Settings once the WhatsApp Business API is connected."}</span></div>
    <div class="grid g2" style="align-items:start">
      <div class="card"><div class="card-h"><h3>Ready for pickup — by dealer</h3></div><div class="card-b flush">
        ${readyByDealer.size ? `<table class="t"><tbody>${[...readyByDealer].map(([d, list]) => `<tr><td><div class="cell-main">${esc(d)}</div><div class="cell-sub">${list.map((r) => esc(r.fileId)).join(", ")}</div></td>
          <td class="right"><button class="btn btn-sm btn-wa" data-pick="${esc(d)}">${icon("whatsapp")} Send list (${list.length})</button></td></tr>`).join("")}</tbody></table>`
          : `<div class="empty"><b>No files ready</b></div>`}</div></div>
      <div class="card"><div class="card-h"><h3>Stage messages not sent</h3><span class="badge ${pending.length ? "b-amber" : "b-green"}">${pending.length}</span></div><div class="card-b flush">
        ${pending.length ? `<table class="t"><tbody>${pending.slice(0, 40).map(({ r, e }, i) => `<tr><td><div class="cell-main">${esc(r.dealerName)} · ${esc(r.fileId)}</div><div class="cell-sub">${esc(EVENTS[e].label)} — ${esc(r.ownerName)}</div></td>
          <td class="right"><button class="btn btn-sm btn-wa" data-ev="${i}">${icon("whatsapp")} Send</button></td></tr>`).join("")}</tbody></table>`
          : `<div class="empty"><b>All caught up</b>Every reached stage has been messaged.</div>`}</div></div>
    </div>
    <div class="card" style="margin-top:16px"><div class="card-h"><h3>Daily dealer reports</h3><span class="faint" style="font-size:12.5px">Full file & card status + today's updates, one message per dealer</span></div><div class="card-b flush">
      ${dealerRows.length ? `<table class="t"><tbody>${dealerRows.map((d, i) => `<tr><td><div class="cell-main">${esc(d.name)}</div><div class="cell-sub">${d.pending} pending · ${d.ready} ready · ${d.today} updated today</div></td>
        <td class="nowrap">${d.sentToday ? '<span class="badge b-green">Sent today</span>' : ""}</td>
        <td class="right"><button class="btn btn-sm btn-wa" data-rep="${i}">${icon("whatsapp")} Daily report</button></td></tr>`).join("")}</tbody></table>`
        : `<div class="empty">No dealers with files.</div>`}</div></div>
    <div class="card" style="margin-top:16px"><div class="card-h"><h3>Message log</h3><span class="faint">${messageHistory.length} sent</span></div><div class="card-b flush">
      ${messageHistory.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>When</th><th>To</th><th>Type</th><th>Message</th><th>By</th></tr></thead><tbody>
      ${messageHistory.slice(0, 100).map((m) => `<tr><td class="nowrap">${esc(m.sentAt || "")}</td><td>${esc(m.toName || "")}<div class="cell-sub">${esc(m.to || "")}</div></td>
        <td><span class="badge ${m.auto ? "b-green" : "b-gray"}">${esc(EVENTS[m.kind]?.label || L.DEALER_MSG[m.kind]?.label || KIND_LABEL[m.kind] || m.kind || "")}</span>${m.error ? `<div class="cell-sub" style="color:var(--red)">${esc(m.error)}</div>` : ""}</td>
        <td style="max-width:420px;white-space:pre-wrap;font-size:12px">${esc(String(m.text || "").slice(0, 220))}</td><td>${m.auto ? "Automatic" : esc(m.createdBy || "")}</td></tr>`).join("")}
      </tbody></table></div>` : `<div class="empty">No messages yet.</div>`}</div></div>`;

  el.querySelectorAll("[data-rep]").forEach((b) => (b.onclick = async () => {
    const d = dealerRows[Number(b.dataset.rep)];
    (await import("./dealers.js")).sendDailyReport(d.name, d.recs, today, today);
  }));
  el.querySelectorAll("[data-pick]").forEach((b) => (b.onclick = () => sendDealerMessage("pickup", b.dataset.pick, readyByDealer.get(b.dataset.pick))));
  el.querySelectorAll("[data-ev]").forEach((b) => (b.onclick = () => { const { r, e } = pending[Number(b.dataset.ev)]; sendEventMessage(e, r); }));
}
export { detectEvents };
