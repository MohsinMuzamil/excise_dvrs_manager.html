// Collection & receiving: the five working lists for moving files between
// Excise, the office and dealers. Each list has a one-click batch action that
// updates every ticked file and writes the batch to the movement log.
import * as L from "../logic.js";
import { recordMovement } from "../store.js";
import { esc, icon, toast, openModal } from "../ui.js";
import { S, bindRowOpen, fileBadge, notifyBatch, composeWhatsApp, dealerMobile } from "./common.js";
import { printMovement } from "./movements.js";

export const title = "Collection & receiving";

const at = (r) => L.tracking(r);
const waitingDays = (iso) => (iso ? L.daysBetween(iso) : 0);

const TABS = {
  collect: {
    label: "To collect from Excise",
    help: "Files currently at the Excise office. Tick the ones you picked up and mark them collected — they become “received at office”.",
    list: (rs) => rs.filter((r) => at(r).fileStatus === "In Excise"),
    action: { type: "collected_excise", label: "Mark collected from Excise", person: "Collected by" },
    since: (r) => at(r).fileDate || r.receivingDate,
  },
  received: {
    label: "Received from Excise",
    help: "Files you collected from Excise / got back from the partner, newest first.",
    list: (rs, from, to) => rs.filter((r) => r.receivedFromExciseOn && L.inRange(r.receivedFromExciseOn, from, to))
      .sort((a, b) => String(b.receivedFromExciseOn).localeCompare(String(a.receivedFromExciseOn))),
    since: (r) => r.receivedFromExciseOn,
    range: true,
  },
  send: {
    label: "To send to dealers",
    help: "Dealer files ready at the office. Tick the ones handed over and mark them delivered.",
    list: (rs) => rs.filter((r) => r.hasDealer && at(r).fileStatus === "Back from Partner"),
    action: { type: "returned_dealer", label: "Mark delivered to dealer", person: "Received by (dealer's person)" },
    since: (r) => r.receivedFromExciseOn || at(r).fileDate,
    remind: true,
  },
  delivered: {
    label: "Delivered to dealers",
    help: "Dealer files already handed over.",
    list: (rs, from, to) => rs.filter((r) => r.hasDealer && L.isCompleted(r) && L.inRange(r.fileRecovery?.date || "", from, to))
      .sort((a, b) => String(b.fileRecovery?.date || "").localeCompare(String(a.fileRecovery?.date || ""))),
    since: (r) => r.fileRecovery?.date,
    range: true,
  },
  pending: {
    label: "Pending collections",
    help: "Everything sitting at the office waiting for a dealer or customer to collect — files, smart cards and number plates. Send reminders from here.",
    list: (rs) => rs.filter((r) => { const t = at(r); return t.fileStatus === "Back from Partner" || t.cardStatus === "Received at Office" || t.platesStatus === "Received at Office"; })
      .sort((a, b) => String(a.receivedFromExciseOn || at(a).fileDate || "").localeCompare(String(b.receivedFromExciseOn || at(b).fileDate || ""))),
    since: (r) => r.receivedFromExciseOn || at(r).fileDate,
    remind: true,
    what: true,
  },
};

const picked = new Set();
let lastTab = "";

export function render(el, params) {
  const tab = TABS[params.get("tab")] ? params.get("tab") : "collect";
  if (tab !== lastTab) { picked.clear(); lastTab = tab; }
  const T = TABS[tab];
  const from = params.get("from") || "", to = params.get("to") || "";
  const recs = S().records;
  const list = T.list(recs, from, to);
  const counts = Object.fromEntries(Object.entries(TABS).map(([k, t]) => [k, t.list(recs, "", "").length]));

  el.innerHTML = `
    <div class="grid g5" style="gap:10px;margin-bottom:14px" data-tiles>
      ${Object.entries(TABS).map(([k, t]) => `<a class="stat click" href="#/collection?tab=${k}" style="text-decoration:none;color:inherit;${k === tab ? "border-color:var(--brand);box-shadow:0 0 0 3px var(--brand-50)" : ""}">
        <div class="label">${esc(t.label)}</div><div class="value" style="font-size:22px">${counts[k]}</div></a>`).join("")}
    </div>
    <div class="card"><div class="card-h"><div><h3>${esc(T.label)}</h3><div class="faint" style="font-size:12.5px;margin-top:2px">${esc(T.help)}</div></div><span class="spacer"></span>
      ${T.range ? `<input class="input" type="date" data-from value="${from}" style="width:150px"><span class="faint">to</span><input class="input" type="date" data-to value="${to}" style="width:150px">` : ""}
    </div>
    <div class="card-b flush" data-rows>${list.length ? `<div class="table-wrap"><table class="t"><thead><tr>
      ${T.action || T.remind ? `<th><input type="checkbox" data-all></th>` : ""}<th>File</th><th>Owner / vehicle</th><th>Dealer</th>${T.what ? "<th>Waiting at office</th>" : "<th>Status</th>"}<th class="num">${T.range ? "Date" : "Days"}</th></tr></thead><tbody>
      ${list.map((r) => { const t = at(r); const since = T.since(r); return `<tr class="click" data-open="${esc(r.id)}">
        ${T.action || T.remind ? `<td><input type="checkbox" data-chk="${esc(r.id)}" ${picked.has(r.id) ? "checked" : ""}></td>` : ""}
        <td><div class="cell-main">${esc(r.fileId)}</div><div class="cell-sub">${L.fmtDate(r.receivingDate)}</div></td>
        <td><div class="cell-main">${esc(r.ownerName)}</div><div class="cell-sub">${esc(r.makeModel || "")}${r.plateNo && r.plateNo !== "PENDING ALLOTMENT" ? " · " + esc(r.plateNo) : ""}</div></td>
        <td>${esc(r.hasDealer ? r.dealerName : "Direct")}</td>
        <td>${T.what ? [t.fileStatus === "Back from Partner" ? '<span class="badge b-brand">File</span>' : "", t.cardStatus === "Received at Office" ? '<span class="badge b-violet">Smart card</span>' : "", t.platesStatus === "Received at Office" ? '<span class="badge b-blue">Plates</span>' : ""].join(" ") : fileBadge(t.fileStatus)}</td>
        <td class="num">${T.range ? L.fmtDate(since) : since ? `<span class="badge ${waitingDays(since) > 7 ? "b-red" : "b-gray"}">${waitingDays(since)}d</span>` : "—"}</td></tr>`; }).join("")}
      </tbody></table></div>` : `<div class="empty"><b>Nothing in this list</b></div>`}</div>
    ${list.length && (T.action || T.remind) ? `<div class="modal-f" style="border-radius:0 0 14px 14px;flex-wrap:wrap">
      <span class="faint" data-n style="margin-right:auto;font-size:12.5px">${picked.size} selected</span>
      ${T.remind ? `<button class="btn btn-wa" data-remind>${icon("whatsapp")} Remind to collect</button>` : ""}
      ${T.action ? `<button class="btn btn-primary" data-act>${icon("check")} ${esc(T.action.label)}</button>` : ""}
      ${tab === "pending" ? `<button class="btn" data-hand>Hand over…</button>` : ""}</div>` : ""}
    </div>`;

  bindRowOpen(el.querySelector("[data-rows]"));
  const go = () => (location.hash = `#/collection?tab=${tab}&from=${el.querySelector("[data-from]").value}&to=${el.querySelector("[data-to]").value}`);
  el.querySelector("[data-from]")?.addEventListener("change", go);
  el.querySelector("[data-to]")?.addEventListener("change", go);
  const count = () => { const n = el.querySelector("[data-n]"); if (n) n.textContent = `${picked.size} selected`; };
  el.querySelectorAll("[data-chk]").forEach((c) => (c.onchange = () => { c.checked ? picked.add(c.dataset.chk) : picked.delete(c.dataset.chk); count(); }));
  el.querySelector("[data-all]")?.addEventListener("change", (e) => { el.querySelectorAll("[data-chk]").forEach((c) => { c.checked = e.target.checked; c.onchange(); }); });
  const selected = () => list.filter((r) => picked.has(r.id));

  const runMovement = (type, label, personLabel, ids) => {
    const m = openModal({
      title: label,
      body: `<p style="margin-top:0"><b>${ids.length}</b> file(s) will be updated.</p><div class="grid g2">
        <label class="field"><span>Date</span><input class="input" type="date" name="date" value="${L.todayISO()}"></label>
        <label class="field"><span>${esc(personLabel)}</span><input class="input" name="person"></label>
        <label class="field" style="grid-column:1/-1"><span>Notes</span><input class="input" name="notes"></label></div>`,
      footer: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-ok>${icon("check")} Confirm</button>`,
    });
    m.el.querySelector("[data-ok]").onclick = async (e) => {
      e.currentTarget.disabled = true;
      const v = (n) => m.el.querySelector(`[name=${n}]`).value;
      const { movement, events } = await recordMovement({ type, date: v("date"), person: v("person"), notes: v("notes"), recordIds: ids });
      picked.clear(); m.close();
      toast(`${movement.count} file(s): ${movement.label}`);
      const done = openModal({ title: "Done", body: `<p style="margin-top:0">${movement.count} file(s) — ${esc(movement.label)}. Saved in the movement log.</p>`, footer: `<button class="btn" data-close>Close</button><button class="btn btn-primary" data-print>${icon("print")} Print sheet</button>`, onClose: () => notifyBatch(events) });
      done.el.querySelector("[data-print]").onclick = () => printMovement(movement);
    };
  };

  el.querySelector("[data-act]")?.addEventListener("click", () => {
    const ids = selected().map((r) => r.id);
    if (!ids.length) return toast("Tick at least one file", true);
    runMovement(T.action.type, T.action.label, T.action.person, ids);
  });
  el.querySelector("[data-hand]")?.addEventListener("click", () => {
    const sel = selected();
    if (!sel.length) return toast("Tick at least one file", true);
    const m = openModal({
      title: "Hand over to dealer / customer",
      body: `<p style="margin-top:0">What was handed over for the ${sel.length} ticked file(s)?</p><div class="stack">
        <button class="btn" data-t="returned_dealer" style="width:100%">Files</button><button class="btn" data-t="cards_handed" style="width:100%">Smart cards</button><button class="btn" data-t="plates_handed" style="width:100%">Number plates</button></div>`,
    });
    m.el.querySelectorAll("[data-t]").forEach((b) => (b.onclick = () => {
      m.close();
      const type = b.dataset.t;
      const ids = sel.filter((r) => type === "returned_dealer" ? at(r).fileStatus === "Back from Partner" : type === "cards_handed" ? at(r).cardStatus === "Received at Office" : at(r).platesStatus === "Received at Office").map((r) => r.id);
      if (!ids.length) return toast("None of the ticked files have that item waiting", true);
      runMovement(type, b.textContent + " handed over", "Received by", ids);
    }));
  });
  el.querySelector("[data-remind]")?.addEventListener("click", () => {
    const sel = selected();
    if (!sel.length) return toast("Tick at least one file", true);
    const byDealer = new Map();
    sel.forEach((r) => { const k = r.hasDealer ? r.dealerName : `__${r.id}`; if (!byDealer.has(k)) byDealer.set(k, []); byDealer.get(k).push(r); });
    const groups = [...byDealer.entries()];
    const s = S().settings;
    const m = openModal({
      title: "Remind to collect",
      body: `<div class="stack">${groups.map(([k, rs], i) => `<div class="row"><div><b>${esc(rs[0].hasDealer ? rs[0].dealerName : rs[0].ownerName)}</b><div class="faint" style="font-size:12px">${rs.length} item(s)</div></div><span class="spacer"></span><button class="btn btn-wa btn-sm" data-g="${i}">${icon("whatsapp")} Send</button></div>`).join("")}</div>`,
      footer: `<button class="btn" data-close>Done</button>`,
    });
    m.el.querySelectorAll("[data-g]").forEach((b) => (b.onclick = () => {
      const rs = groups[Number(b.dataset.g)][1];
      const dealer = rs[0].hasDealer;
      const items = rs.map((r) => { const t = at(r); const w = [t.fileStatus === "Back from Partner" && "file", t.cardStatus === "Received at Office" && "smart card", t.platesStatus === "Received at Office" && "number plates"].filter(Boolean).join(", "); return `• ${r.fileId} — ${r.ownerName} (${r.makeModel || "vehicle"}): ${w}`; }).join("\n");
      const due = rs.reduce((a, r) => a + L.payment(r).due, 0);
      b.disabled = true; b.textContent = "Opened";
      composeWhatsApp({
        to: dealer ? dealerMobile(rs[0].dealerName, rs) : rs[0].mobile, toName: dealer ? rs[0].dealerName : rs[0].ownerName, kind: "reminder",
        text: `Assalam o Alaikum ${dealer ? rs[0].dealerName : rs[0].ownerName},\nReminder: the following are READY at our office. Please collect them:\n${items}${due ? `\nBalance due: ${L.fmtRs(due)}` : ""}\n${s.agencyTitle} ${s.contact}`,
        recordIds: [],
      });
    }));
  });
}
