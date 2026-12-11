// Central app state + all write actions. Views read `store.state` and call
// these actions; the backend's live listeners push changes back into state.
import * as L from "./logic.js";
import { detectEvents, dealerViewDoc, reachedEvents, EVENTS } from "./events.js";

const ROLE_COLLECTIONS = {
  admin: ["config", "records", "dealers", "dealerPayments", "partnerPayments", "dealerBills", "messageHistory", "movements", "users"],
  officer: ["config", "records", "dealers", "dealerPayments", "partnerPayments", "dealerBills", "messageHistory", "movements"],
  dataentry: ["config", "records", "dealers", "messageHistory", "movements"],
};

export const ROLES = {
  admin: { label: "Admin", desc: "Everything, incl. users, settings, deleting" },
  officer: { label: "Officer", desc: "Records, dealers, payments, reports" },
  dataentry: { label: "Data entry", desc: "Add & update files only — no money reports" },
};

const listeners = new Set();
let backend = null;
let unlisten = null;

export const store = {
  user: null, // { uid, email, profile: { name, role, active } }
  ready: false,
  state: {
    settings: { ...L.DEFAULT_SETTINGS },
    priceList: L.DEFAULT_PRICE_LIST.map((p) => ({ ...p })),
    records: [], dealers: [], dealerPayments: [], partnerPayments: [],
    dealerBills: [], messageHistory: [], movements: [], users: [],
  },
  loaded: new Set(),
};

export const subscribe = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const notify = (what) => listeners.forEach((fn) => fn(what));

export const role = () => store.user?.profile?.role || "dataentry";
export const can = (perm) => {
  const r = role();
  if (perm === "admin") return r === "admin";
  if (perm === "money") return r === "admin" || r === "officer";
  if (perm === "delete") return r === "admin";
  return true;
};
const who = () => store.user?.profile?.name || store.user?.email || "";

export function start(be, user) {
  backend = be;
  store.user = user;
  unlisten?.();
  store.loaded.clear();
  const cols = ROLE_COLLECTIONS[role()] || ROLE_COLLECTIONS.dataentry;
  unlisten = backend.listen(cols, (col, data) => {
    if (col === "config") {
      store.state.settings = { ...L.DEFAULT_SETTINGS, ...(data.settings || {}) };
      store.state.priceList = data.priceList?.items?.length ? data.priceList.items : L.DEFAULT_PRICE_LIST.map((p) => ({ ...p }));
      if (!data.settings && can("admin")) seedConfig();
    } else if (col === "records") {
      store.state.records = data.sort(L.compareFiles); // newest date, then highest file no.
    } else if (col === "dealers") {
      store.state.dealers = data.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    } else {
      store.state[col] = data.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }
    store.loaded.add(col);
    store.ready = cols.every((c) => store.loaded.has(c));
    notify(col);
  }, (col, err) => console.warn(`Listener for ${col} failed:`, err));
}

export function stop() { unlisten?.(); unlisten = null; }

async function seedConfig() {
  await backend.put("config", { id: "settings", ...L.DEFAULT_SETTINGS });
  await backend.put("config", { id: "priceList", items: L.DEFAULT_PRICE_LIST });
}

const S = () => store.state;
const stamp = (obj, isNew) => {
  obj.updatedAt = Date.now();
  obj.updatedBy = who();
  if (isNew) { obj.createdAt = obj.createdAt || Date.now(); obj.createdBy = obj.createdBy || who(); }
  return obj;
};

// ---------- Records ----------
export const getRecord = (id) => S().records.find((r) => r.id === id);

export const dealerByName = (name) => {
  const key = String(name || "").trim().toLowerCase();
  return key ? S().dealers.find((d) => String(d.name).trim().toLowerCase() === key) : null;
};

// Every record save also refreshes the customer-portal copy and, for dealer
// files, the dealer-portal copy (sanitised — no costs or profit).
function recordWrites(rec) {
  if (!rec.trackToken) rec.trackToken = L.makeToken();
  if (rec.hasDealer) rec.dealerId = rec.dealerId && S().dealers.some((d) => d.id === rec.dealerId && d.name.toLowerCase() === String(rec.dealerName).toLowerCase())
    ? rec.dealerId : dealerByName(rec.dealerName)?.id || "";
  else rec.dealerId = "";
  rec.status = L.stage(rec);
  const w = [["records", rec], ["tracking", L.portalDoc(rec, S().settings)]];
  if (rec.dealerId) w.push(["dealerView", dealerViewDoc(rec)]);
  return w;
}

// Returns the notification events this change triggers (file/card stages).
export async function saveRecord(rec, { isNew = false } = {}) {
  const prev = isNew ? null : getRecord(rec.id) || null;
  stamp(rec, isNew);
  const writes = recordWrites(rec);
  const events = detectEvents(prev, rec);
  if (prev?.dealerId && prev.dealerId !== rec.dealerId) await backend.remove("dealerView", rec.id).catch(() => {});
  await backend.putMany(writes);
  return { rec, events };
}

export async function deleteRecord(id) {
  const rec = getRecord(id);
  await backend.remove("records", id);
  if (rec?.trackToken) await backend.remove("tracking", rec.trackToken);
  if (rec?.dealerId) await backend.remove("dealerView", id).catch(() => {});
}

export async function setFileStatus(rec, newStatus) {
  const copy = structuredClone(rec);
  const oldT = L.tracking(copy);
  const n = L.normalizeTrackingInput(newStatus, oldT.cardStatus, oldT.platesStatus);
  copy.tracking = { ...(copy.tracking || {}), fileStatus: n.file, cardStatus: n.card, platesStatus: n.plates };
  if (L.isCompletedStatus(n.file) && !copy.fileRecovery?.date) {
    copy.fileRecovery = { ...(copy.fileRecovery || {}), date: L.todayISO() };
  }
  L.logTrackingDiff(copy, oldT, L.tracking(copy), who());
  return saveRecord(copy);
}

export async function setCardStatus(rec, newCard) {
  const copy = structuredClone(rec);
  const oldT = L.tracking(copy);
  copy.tracking = { ...(copy.tracking || {}), fileStatus: oldT.fileStatus, cardStatus: newCard, platesStatus: oldT.platesStatus };
  if (newCard === "Delivered to Client" && !copy.cardDelivery?.date) copy.cardDelivery = { ...(copy.cardDelivery || {}), date: L.todayISO() };
  L.logTrackingDiff(copy, oldT, L.tracking(copy), who());
  return saveRecord(copy);
}

// ---------- File movements (batch collect / receive / hand over) ----------
// Each type says what happens to every file in the batch.
export const MOVEMENTS = {
  received_physical: { label: "Physical files received (from dealer / client)", dir: "in", apply: (r, d) => { r.docsMode = "physical"; r.physicalReceivedDate = d; } },
  sent_partner: { label: "Files sent to partner", dir: "out", file: "Sent to Partner" },
  sent_excise: { label: "Files submitted to Excise", dir: "out", file: "In Excise" },
  collected_excise: { label: "Files collected from Excise", dir: "in", file: "Back from Partner", apply: (r, d) => { r.receivedFromExciseOn = d; } },
  back_partner: { label: "Files received back from partner", dir: "in", file: "Back from Partner", apply: (r, d) => { r.receivedFromExciseOn = d; } },
  returned_dealer: { label: "Files returned to dealer / customer", dir: "out", file: "Delivered", apply: (r, d, m) => { r.fileRecovery = { ...(r.fileRecovery || {}), date: d, receivedBy: m.person || r.fileRecovery?.receivedBy || "" }; } },
  cards_collected: { label: "Smart cards collected from Excise / post", dir: "in", card: "Received at Office" },
  cards_handed: { label: "Smart cards handed to dealer / customer", dir: "out", card: "Delivered to Client", apply: (r, d) => { r.cardDelivery = { ...(r.cardDelivery || {}), date: d }; } },
  plates_collected: { label: "Number plates collected", dir: "in", plates: "Received at Office" },
  plates_handed: { label: "Number plates handed over", dir: "out", plates: "Delivered to Client" },
};

// Fields a movement can change — saved before the change so it can be undone exactly.
const MOVE_FIELDS = ["tracking", "fileRecovery", "cardDelivery", "docsMode", "physicalReceivedDate", "receivedFromExciseOn"];

export async function recordMovement({ type, date, person, notes, recordIds }) {
  const M = MOVEMENTS[type];
  const writes = [];
  const events = [];
  const before = {};
  recordIds.forEach((rid) => {
    const prev = getRecord(rid);
    if (!prev) return;
    before[rid] = Object.fromEntries(MOVE_FIELDS.map((k) => [k, prev[k] === undefined ? null : structuredClone(prev[k])]));
    const r = structuredClone(prev);
    const oldT = L.tracking(r);
    let file = oldT.fileStatus, card = oldT.cardStatus, plates = oldT.platesStatus;
    // Never move a file backwards by accident.
    if (M.file && (L.FILE_ORDER[M.file] ?? 0) > (L.FILE_ORDER[file] ?? 0)) file = M.file;
    if (M.card) card = M.card;
    if (M.plates) plates = M.plates;
    r.tracking = { ...(r.tracking || {}), fileStatus: file, cardStatus: card, platesStatus: plates, fileDate: date };
    M.apply?.(r, date, { person });
    L.logTrackingDiff(r, oldT, L.tracking(r), who());
    L.logStatus(r, `${M.label}${person ? ` — ${person}` : ""}`, who());
    stamp(r);
    writes.push(...recordWrites(r));
    detectEvents(prev, r).forEach((e) => events.push({ e, id: rid }));
  });
  const mv = stamp({ id: L.uid("mv"), type, label: M.label, dir: M.dir, date: date || L.todayISO(), person: person || "", notes: notes || "", recordIds, count: recordIds.length, before }, true);
  writes.push(["movements", mv]);
  await backend.putMany(writes);
  return { movement: mv, events };
}

// Undo a movement saved by mistake: every file goes back to how it was before.
// The movement stays in the log, marked "Undone". No WhatsApp messages are sent.
export async function undoMovement(mv) {
  if (mv.undone) throw new Error("This movement was already undone.");
  const M = MOVEMENTS[mv.type] || {};
  const writes = [], skipped = [];
  mv.recordIds.forEach((rid) => {
    const cur = getRecord(rid);
    if (!cur) return;
    const r = structuredClone(cur);
    const oldT = L.tracking(r);
    const snap = mv.before?.[rid];
    if (snap) {
      MOVE_FIELDS.forEach((k) => { if (snap[k] === null) delete r[k]; else r[k] = structuredClone(snap[k]); });
    } else {
      // Older movement (saved before undo existed): read the change back from the file's history.
      const back = (label) => {
        const hit = (r.statusHistory || []).find((h) => String(h.text || "").startsWith(`${label}: `) && String(h.text).includes(" → "));
        const m = hit && String(hit.text).replace(/\s*\(by [^)]*\)$/, "").match(new RegExp(`^${label}: (.+?) → (.+)$`));
        return m ? { from: m[1], to: m[2] } : null;
      };
      const t = { ...(r.tracking || {}) };
      if (M.file) { const b = back("File"); if (b && b.to === oldT.fileStatus) t.fileStatus = b.from; else skipped.push(r.fileId); }
      if (M.card) { const b = back("Smart Card"); if (b && b.to === oldT.cardStatus) t.cardStatus = b.from; }
      if (M.plates) { const b = back("Number Plates"); if (b && b.to === oldT.platesStatus) t.platesStatus = b.from; }
      r.tracking = t;
      if (mv.type === "returned_dealer" && r.fileRecovery?.date === mv.date) { r.fileRecovery = { ...r.fileRecovery }; delete r.fileRecovery.date; delete r.fileRecovery.receivedBy; }
      if (mv.type === "cards_handed" && r.cardDelivery?.date === mv.date) { r.cardDelivery = { ...r.cardDelivery }; delete r.cardDelivery.date; }
      if (["back_partner", "collected_excise"].includes(mv.type) && r.receivedFromExciseOn === mv.date) delete r.receivedFromExciseOn;
      if (mv.type === "received_physical" && r.physicalReceivedDate === mv.date) { r.docsMode = "pic_only"; delete r.physicalReceivedDate; }
    }
    L.logTrackingDiff(r, oldT, L.tracking(r), who());
    L.logStatus(r, `Undone: ${mv.label} (${L.fmtDate(mv.date)}) — recorded by mistake`, who());
    writes.push(...recordWrites(stamp(r)));
  });
  writes.push(["movements", stamp({ ...mv, undone: true, undoneAt: Date.now(), undoneBy: who() })]);
  await backend.putMany(writes);
  return { files: mv.recordIds.length, skipped };
}

// ---------- Plate numbers ----------
export const hasPlate = (r) => !!String(r.plateNo || "").trim() && String(r.plateNo).trim().toUpperCase() !== "PENDING ALLOTMENT";

export async function assignPlates(entries) {
  const writes = [];
  entries.forEach(({ id, plateNo }) => {
    const r = structuredClone(getRecord(id));
    const old = hasPlate(r) ? r.plateNo : "";
    r.plateNo = plateNo.trim().toUpperCase();
    r.plateAssignedOn = L.todayISO();
    L.logStatus(r, old ? `Plate number changed ${old} → ${r.plateNo}` : `Plate number assigned: ${r.plateNo}`, who());
    writes.push(...recordWrites(stamp(r)));
  });
  await backend.putMany(writes);
}

// ---------- Dealers ----------
export const saveDealer = (d) => backend.put("dealers", stamp(d, !d.createdAt));
export const deleteDealer = (id) => backend.remove("dealers", id);

// Returns the dealer's id, creating the dealer if it is new.
export async function ensureDealer({ name, mobile, city }) {
  if (!String(name || "").trim()) return "";
  const existing = dealerByName(name);
  if (existing) {
    if ((!existing.mobile && mobile) || (!existing.city && city)) {
      await saveDealer({ ...existing, mobile: existing.mobile || mobile, city: existing.city || city });
    }
    return existing.id;
  }
  const d = { id: L.uid("dlr"), name: name.trim(), mobile: mobile || "", city: city || "", defaultDiscount: 0, notes: "" };
  await saveDealer(d);
  S().dealers.push(d); // available immediately for dealerId lookup
  return d.id;
}

export async function createDealerLogin({ dealer, email, password }) {
  const uid = await backend.createStaff({ name: dealer.name, email, password, role: "dealer", dealerId: dealer.id });
  await saveDealer({ ...dealer, portalEmail: email, portalUid: uid });
  return uid;
}

// Change the email (and optionally password) of a dealer's portal login.
export async function changeDealerLogin({ dealer, email, password = "" }) {
  const uid = dealer.portalUid
    || S().users.find((u) => u.role === "dealer" && u.dealerId === dealer.id)?.id
    || S().users.find((u) => u.role === "dealer" && String(u.email || "").toLowerCase() === String(dealer.portalEmail || "").toLowerCase())?.id;
  if (!uid) throw new Error("Couldn't find this dealer's login under Users & access.");
  const em = String(email || "").trim().toLowerCase();
  await backend.updateLogin({ uid, email: em, password });
  await saveDealer({ ...dealer, portalEmail: em, portalUid: uid });
  return uid;
}

// ---------- Dealer payments ----------
// What the dealer sees in the portal about their account: credit and payment
// history (dates, amounts, files paid). Staff notes are not included.
export function dealerAccountDoc(dealerName, payments = S().dealerPayments) {
  const d = dealerByName(dealerName);
  if (!d?.id) return null;
  const key = String(dealerName).trim().toLowerCase();
  const mine = payments.filter((p) => String(p.dealerName || "").trim().toLowerCase() === key && p.source !== "manual_note")
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || L.num(b.createdAt) - L.num(a.createdAt));
  return {
    id: `acct-${d.id}`, dealerKey: d.id, kind: "account",
    credit: L.dealerCredit(payments, dealerName),
    payments: mine.slice(0, 200).map((p) => ({
      date: p.date, amount: L.num(p.amount), method: p.method || "",
      files: (p.allocations || []).map((a) => ({ fileId: a.fileId, amount: L.num(a.amount) })),
      reversed: !!p.reversed, reversal: p.source === "reversal",
    })),
    updatedAt: Date.now(),
  };
}
const accountWrite = (name, payments) => { const doc = dealerAccountDoc(name, payments); return doc ? [["dealerView", doc]] : []; };

// Refresh a dealer's portal account copy (e.g. for payments made before this feature).
const synced = new Set();
export async function syncDealerAccount(dealerName) {
  const key = String(dealerName || "").trim().toLowerCase();
  if (!key || synced.has(key)) return;
  synced.add(key);
  const w = accountWrite(dealerName, S().dealerPayments);
  if (w.length) await backend.putMany(w).catch((e) => { synced.delete(key); console.warn("Portal account sync failed", e); });
}
export async function receiveDealerPayment({ dealerName, amount, date, method, note, autoAllocate = true }) {
  amount = L.num(amount);
  const writes = [];
  let allocations = [];
  let extraNote = "";
  let creditDelta = 0;
  if (autoAllocate) {
    // Unused credit from earlier overpayments is used first, then the new money.
    const credit = Math.max(0, L.dealerCredit(S().dealerPayments, dealerName));
    const { plan, applied, extra } = L.planDealerAllocation(S().records, dealerName, amount + credit);
    allocations = plan;
    const creditUsed = Math.min(credit, applied);
    creditDelta = extra - credit; // + new credit kept, − credit used up
    if (creditUsed > 0) extraNote += ` (credit ${L.fmtRs(creditUsed)} used)`;
    plan.forEach((a) => {
      const rec = structuredClone(getRecord(a.recordId));
      rec.advancePaid = L.num(rec.advancePaid) + a.amount;
      L.logStatus(rec, `Dealer payment ${L.fmtRs(a.amount)} applied (${a.outcome})`, who());
      writes.push(...recordWrites(stamp(rec)));
    });
    if (extra > 0) extraNote += ` (${L.fmtRs(extra)} kept as credit)`;
  } else {
    extraNote = " [note only — balances unchanged]";
  }
  const entry = stamp({
    id: L.uid("pay"), dealerName, date: date || L.todayISO(), amount, method: method || "Cash",
    note: (note || (amount ? "Payment received" : "Credit applied")) + extraNote, source: autoAllocate ? "manual" : "manual_note", allocations, creditDelta,
  }, true);
  writes.push(["dealerPayments", entry]);
  writes.push(...accountWrite(dealerName, [...S().dealerPayments, entry]));
  await backend.putMany(writes);
  return entry;
}

export async function reverseDealerPayment(entry) {
  const writes = [];
  (entry.allocations || []).forEach((a) => {
    const r = getRecord(a.recordId);
    if (!r) return;
    const rec = structuredClone(r);
    rec.advancePaid = Math.max(0, L.num(rec.advancePaid) - L.num(a.amount));
    L.logStatus(rec, `Dealer payment ${L.fmtRs(a.amount)} reversed`, who());
    writes.push(...recordWrites(stamp(rec)));
  });
  writes.push(["dealerPayments", stamp({
    id: L.uid("pay"), dealerName: entry.dealerName, date: L.todayISO(), amount: -L.num(entry.amount),
    method: entry.method, note: `Reversal of payment on ${L.fmtDate(entry.date)}`, source: "reversal",
    reversalOf: entry.id, allocations: [], reversedAllocations: entry.allocations || [],
    creditDelta: -L.num(entry.creditDelta), // undo the credit this payment added or used
  }, true)]);
  writes.push(["dealerPayments", { ...entry, reversed: true }]);
  const after = S().dealerPayments.map((p) => (p.id === entry.id ? { ...entry, reversed: true } : p)).concat(writes.filter(([c, o]) => c === "dealerPayments" && o.source === "reversal").map(([, o]) => o));
  writes.push(...accountWrite(entry.dealerName, after));
  await backend.putMany(writes);
}

// ---------- Partner payments ----------
export async function payPartner({ recordIds, amount, date, method, note, source }) {
  const selected = recordIds.map(getRecord).filter(Boolean);
  amount = L.num(amount);
  // Advance already with the partner is used first, then the new money.
  const advance = L.partnerAdvance(S().partnerPayments);
  const { plan, applied, surplus } = L.planPartnerAllocation(selected, amount + advance);
  const advanceUsed = Math.min(advance, applied);
  const writes = [];
  plan.forEach((a) => {
    const rec = structuredClone(getRecord(a.recordId));
    rec.partnerPaid = L.num(rec.partnerPaid) + a.amount;
    L.logStatus(rec, `Partner paid ${L.fmtRs(a.amount)} (${a.outcome})`, who());
    writes.push(...recordWrites(stamp(rec)));
  });
  const paidN = plan.filter((p) => p.outcome === "Paid").length;
  const partN = plan.length - paidN;
  const auto = applied > 0
    ? `Payment for ${paidN} file(s)${partN ? `, ${partN} partial` : ""}${advanceUsed > 0 ? ` (advance ${L.fmtRs(advanceUsed)} used)` : ""}${surplus > 0 ? ` + ${L.fmtRs(surplus)} advance` : ""}`
    : "Advance payment to partner";
  writes.push(["partnerPayments", stamp({
    id: L.uid("ppay"), partnerName: S().settings.partnerName || "Partner", date: date || L.todayISO(),
    amount, appliedAmount: applied, advanceDelta: surplus - advance, advanceUsed, method: method || "Cash",
    note: note || auto, source: source || (applied > 0 ? "bulk" : "advance"), allocations: plan,
  }, true)]);
  await backend.putMany(writes);
  return { plan, applied, surplus, advanceUsed };
}

// ---------- Edit / delete a recorded payment ----------
// Takes a payment's effect off its files (returns updated copies by id).
function undoAllocations(entry, field, byId = new Map()) {
  (entry.allocations || []).forEach((al) => {
    const cur = byId.get(al.recordId) || (getRecord(al.recordId) && structuredClone(getRecord(al.recordId)));
    if (!cur) return;
    cur[field] = Math.max(0, L.num(cur[field]) - L.num(al.amount));
    byId.set(al.recordId, cur);
  });
  return byId;
}

// Partner payment: change amount / date / method / note and which files it pays.
export async function editPartnerPayment(entry, { amount, date, method, note, recordIds }) {
  amount = L.num(amount);
  const byId = undoAllocations(entry, "partnerPaid");
  const selected = (recordIds || []).map((id) => byId.get(id) || structuredClone(getRecord(id))).filter(Boolean);
  const { plan, applied, surplus } = L.planPartnerAllocation(selected, amount);
  plan.forEach((al) => { const r = byId.get(al.recordId) || selected.find((x) => x.id === al.recordId); r.partnerPaid = L.num(r.partnerPaid) + al.amount; byId.set(r.id, r); });
  const writes = [];
  byId.forEach((rec) => {
    L.logStatus(rec, `Partner payment of ${L.fmtDate(entry.date)} edited`, who());
    writes.push(...recordWrites(stamp(rec)));
  });
  writes.push(["partnerPayments", stamp({
    ...entry, amount, date: date || entry.date, method: method || entry.method, note: note ?? entry.note,
    appliedAmount: applied, advanceDelta: surplus, advanceUsed: 0, allocations: plan, editedAt: Date.now(), editedBy: who(),
  })]);
  await backend.putMany(writes);
  return { applied, surplus };
}

export async function deletePartnerPayment(entry) {
  const writes = [];
  undoAllocations(entry, "partnerPaid").forEach((rec) => {
    L.logStatus(rec, `Partner payment of ${L.fmtDate(entry.date)} (${L.fmtRs(entry.amount)}) deleted`, who());
    writes.push(...recordWrites(stamp(rec)));
  });
  if (writes.length) await backend.putMany(writes);
  await backend.remove("partnerPayments", entry.id);
}

// Dealer payment: change amount / date / method / note; re-applied to the
// dealer's unpaid files oldest first, anything extra kept as credit.
export async function editDealerPayment(entry, { amount, date, method, note }) {
  amount = L.num(amount);
  const byId = undoAllocations(entry, "advancePaid");
  const recs = S().records.map((r) => byId.get(r.id) || r);
  const { plan, extra } = entry.source === "manual_note" ? { plan: [], extra: 0 } : L.planDealerAllocation(recs, entry.dealerName, amount);
  plan.forEach((al) => { const r = byId.get(al.recordId) || structuredClone(getRecord(al.recordId)); r.advancePaid = L.num(r.advancePaid) + al.amount; byId.set(r.id, r); });
  const writes = [];
  byId.forEach((rec) => {
    L.logStatus(rec, `Dealer payment of ${L.fmtDate(entry.date)} edited`, who());
    writes.push(...recordWrites(stamp(rec)));
  });
  const updated = stamp({ ...entry, amount, date: date || entry.date, method: method || entry.method, note: note ?? entry.note, allocations: plan, creditDelta: extra, editedAt: Date.now(), editedBy: who() });
  writes.push(["dealerPayments", updated]);
  writes.push(...accountWrite(entry.dealerName, S().dealerPayments.map((p) => (p.id === entry.id ? updated : p))));
  await backend.putMany(writes);
  return { extra };
}

export async function deleteDealerPayment(entry) {
  const writes = [];
  undoAllocations(entry, "advancePaid").forEach((rec) => {
    L.logStatus(rec, `Dealer payment of ${L.fmtDate(entry.date)} (${L.fmtRs(entry.amount)}) deleted`, who());
    writes.push(...recordWrites(stamp(rec)));
  });
  writes.push(...accountWrite(entry.dealerName, S().dealerPayments.filter((p) => p.id !== entry.id)));
  if (writes.length) await backend.putMany(writes);
  await backend.remove("dealerPayments", entry.id);
}

// Money paid on files beyond their govt cost → move it to advance credit so the
// next partner payment uses it up.
export async function movePartnerExtraToAdvance(recordIds) {
  const acct = L.partnerAccount(S().records, S().partnerPayments, S().settings);
  const list = acct.extraFiles.filter((x) => recordIds.includes(x.rec.id));
  if (!list.length) return 0;
  const writes = [];
  list.forEach(({ rec: r, extra }) => {
    const rec = structuredClone(r);
    rec.partnerPaid = Math.max(0, L.num(rec.partnerPaid) - extra);
    L.logStatus(rec, `Partner: extra ${L.fmtRs(extra)} paid on this file moved to advance credit`, who());
    writes.push(...recordWrites(stamp(rec)));
  });
  const total = list.reduce((s, x) => s + x.extra, 0);
  writes.push(["partnerPayments", stamp({
    id: L.uid("ppay"), partnerName: S().settings.partnerName || "Partner", date: L.todayISO(),
    amount: 0, appliedAmount: 0, advanceDelta: total, method: "Adjustment", source: "adjust",
    note: `Extra paid moved to advance: ${list.map((x) => `${x.rec.fileId} ${L.fmtRs(x.extra)}`).join(", ")}`,
    allocations: list.map((x) => ({ recordId: x.rec.id, fileId: x.rec.fileId, ownerName: x.rec.ownerName, amount: -x.extra, outcome: "Moved to advance" })),
  }, true)]);
  await backend.putMany(writes);
  return total;
}

// ---------- Messages ----------
export async function logMessage({ kind, to, toName, text, recordIds = [] }) {
  const writes = [["messageHistory", stamp({ id: L.uid("msg"), kind, to, toName, text, recordIds, sentAt: L.nowStamp() }, true)]];
  recordIds.forEach((id) => {
    const r = getRecord(id);
    if (!r) return;
    const rec = structuredClone(r);
    rec.waLog = { ...(rec.waLog || {}), [kind]: L.todayISO() };
    L.logStatus(rec, `WhatsApp sent: ${EVENTS[kind]?.label || L.DEALER_MSG[kind]?.label || kind}`, who());
    writes.push(...recordWrites(stamp(rec)));
  });
  await backend.putMany(writes);
}

// ---------- Config ----------
export const saveSettings = (s) => backend.put("config", { ...s, id: "settings" });
export const savePriceList = (items) => backend.put("config", { id: "priceList", items });

// ---------- Users ----------
export const createStaff = (data) => backend.createStaff(data);
export const updateUser = (u) => backend.put("users", u);

// ---------- Backup ----------
export function exportBackup() {
  const s = S();
  return {
    exportedAt: new Date().toISOString(), version: "5",
    settings: s.settings, priceList: s.priceList, dealers: s.dealers,
    dealerPayments: s.dealerPayments, partnerPayments: s.partnerPayments,
    messageHistory: s.messageHistory, dealerBills: s.dealerBills, records: s.records,
  };
}

// Accepts backups from the old v4 system ("Backup JSON" button) and from v5.
export async function importBackup(data, onProgress) {
  if (!data || !Array.isArray(data.records)) throw new Error("This file is not an Excise DVRS backup (no records list found).");
  const settings = { ...L.DEFAULT_SETTINGS, ...S().settings, ...(data.settings || {}) };
  delete settings.privacyRequirePin;
  const writes = [["config", { ...settings, id: "settings" }]];
  if (Array.isArray(data.priceList) && data.priceList.length) writes.push(["config", { id: "priceList", items: data.priceList }]);
  const add = (col, list, prefix) => (list || []).forEach((o) => {
    if (!o || typeof o !== "object") return;
    writes.push([col, { ...o, id: String(o.id || L.uid(prefix)) }]);
  });
  // Dealers: keep existing ids, and create a dealer for any name only used on records.
  const dealers = new Map();
  [...S().dealers, ...(data.dealers || [])].forEach((d) => {
    if (d?.name) dealers.set(String(d.name).trim().toLowerCase(), { ...d, id: String(d.id || L.uid("dlr")) });
  });
  data.records.forEach((r) => {
    const key = String(r?.dealerName || "").trim().toLowerCase();
    if (r?.hasDealer && key && !dealers.has(key)) {
      dealers.set(key, { id: L.uid("dlr"), name: r.dealerName.trim(), mobile: r.dealerMobile || "", city: r.dealerCity || "", defaultDiscount: 0, notes: "" });
    }
  });
  dealers.forEach((d) => writes.push(["dealers", d]));
  data.records.forEach((r) => {
    if (!r) return;
    const rec = { ...r, id: String(r.id || L.uid("rec")) };
    if (!rec.trackToken) rec.trackToken = L.makeToken();
    rec.importedAt = Date.now();
    rec.waLog = { ...Object.fromEntries(reachedEvents(rec).map((e) => [e, "before import"])), ...(rec.waLog || {}) };
    rec.dealerId = rec.hasDealer ? dealers.get(String(rec.dealerName || "").trim().toLowerCase())?.id || "" : "";
    writes.push(["records", rec], ["tracking", L.portalDoc(rec, settings)]);
    if (rec.dealerId) writes.push(["dealerView", dealerViewDoc(rec)]);
  });
  add("dealerPayments", data.dealerPayments, "pay");
  add("partnerPayments", data.partnerPayments, "ppay");
  add("dealerBills", data.dealerBills, "dbill");
  add("messageHistory", data.messageHistory, "msg");
  await backend.putMany(writes, onProgress);
  return {
    records: data.records.length, dealers: dealers.size,
    payments: (data.dealerPayments || []).length + (data.partnerPayments || []).length,
  };
}
