// Business rules, ported from the v4 single-file system so existing records
// keep exactly the same meaning (statuses, balances, partner khata, rates).
// Pure functions only — no DOM, no database.

export const DEFAULT_SETTINGS = {
  agencyTitle: "Mohsin Muzamil - Excise DVR Services",
  providerName: "Mohsin Muzamil",
  contact: "0306-3301608",
  region: "Bahawalpur / Punjab",
  urduName: "موحسن مزمل",
  rateUnder2000W: 12000,
  rateAbove2000W: 16000,
  choiceNoCostDefault: 1500, // govt cost of a choice (special) number
  partnerName: "",
  partnerMobile: "",
  partnerOwedTrigger: "on_handover",
  stuckDaysThreshold: 7,
  privacyPin: "1234",
  portalBaseUrl: "",
  waTemplateClient:
    "Assalam o Alaikum {owner},\nYour vehicle file {fileId} ({makeModel}) status: {status}.\nBalance due: {due}.\nTrack your file: {trackLink}\n— {agency} {contact}",
  waTemplateReceived:
    "Assalam o Alaikum {dealer},\nWe have received the following file(s) from you:\n{fileList}\nWe will update you when they are ready.\n— {agency} {contact}",
  waTemplatePickup:
    "Assalam o Alaikum {dealer},\nThe following file(s) are READY. Please come and collect them from our office:\n{fileList}\nBalance due: {due}\n— {agency} {contact}",
  waTemplateCollected:
    "Assalam o Alaikum {dealer},\nThis is to confirm that you have collected the following file(s) on {date}:\n{fileList}\nThank you!\n— {agency} {contact}",
};

// Dealer WhatsApp message kinds (one-tap wa.me links; each send is logged).
export const DEALER_MSG = {
  received: { label: "File received", tpl: "waTemplateReceived" },
  pickup: { label: "Ready — come & collect", tpl: "waTemplatePickup" },
  collected: { label: "Collected — confirmation", tpl: "waTemplateCollected" },
};

// A file is "ready for pickup" once it is back from the partner / at the office
// and not yet delivered.
export function isReadyForPickup(rec) {
  const t = tracking(rec);
  return !isCompleted(rec) && (t.fileStatus === "Back from Partner" || t.cardStatus === "Received at Office");
}

export const DEFAULT_PRICE_LIST = [
  { id: "cat-1000cc", label: "1000cc", actualCost: 3865, govtCharges: 4365, serviceCharges: 500 },
  { id: "cat-1200cc", label: "1200cc", actualCost: 3865, govtCharges: 4365, serviceCharges: 500 },
  { id: "cat-1500cc", label: "1500cc", actualCost: 3865, govtCharges: 4365, serviceCharges: 500 },
  { id: "cat-2000cc", label: "2000cc", actualCost: 3865, govtCharges: 4365, serviceCharges: 500 },
  { id: "cat-china70", label: "China 70cc", actualCost: 4815, govtCharges: 5315, serviceCharges: 500 },
  { id: "cat-china72", label: "China 72cc", actualCost: 5315, govtCharges: 5815, serviceCharges: 500 },
  { id: "cat-china100", label: "China 100cc", actualCost: 5815, govtCharges: 6315, serviceCharges: 500 },
  { id: "cat-honda70", label: "Honda CD70/Dream/Pridor", actualCost: 5315, govtCharges: 5815, serviceCharges: 500 },
  { id: "cat-honda125", label: "Honda CG125", actualCost: 5815, govtCharges: 6315, serviceCharges: 500 },
];

// ---------- File workflow ----------
export const FILE_STEPS = [
  "Pic Received", "Sent to Partner", "Challan Received", "In Excise",
  "Back from Partner", "Delivered", "Completed",
];
export const FILE_ORDER = {
  "Pic Received": 0, "Sent to Partner": 1, "Challan Received": 2, "In Excise": 3,
  "Back from Partner": 4, "Delivered": 5, "Completed": 6,
  // legacy aliases from older versions
  "Awaiting Physical File": 0, "In Shop": 0, "With Partner": 1,
  "Done (at Main Office)": 4, "Delivered to Client": 5,
};
export const CARD_STATUSES = ["Not Yet Issued", "In Excise", "In Transit (Post)", "Received at Office", "Delivered to Client"];
export const PLATE_STATUSES = ["Not Yet Issued", "In Excise", "Received at Office", "Delivered to Client", "N/A"];
export const PAY_METHODS = ["Cash", "Bank Transfer", "JazzCash", "EasyPaisa", "Cheque", "Other"];

export function normalizeFileStatus(s) {
  switch (s) {
    case "Awaiting Physical File": case "In Shop": case "Pic Received": return "Pic Received";
    case "With Partner": case "Sent to Partner": return "Sent to Partner";
    case "Challan Received": return "Challan Received";
    case "In Excise": return "In Excise";
    case "Done (at Main Office)": case "Back from Partner": return "Back from Partner";
    case "Delivered to Client": case "Delivered": return "Delivered";
    case "Completed": return "Completed";
    default: return "Pic Received";
  }
}

export function tracking(rec) {
  const t = (rec && rec.tracking) || {};
  let file = "Pic Received", card = "Not Yet Issued", plates = "N/A";
  if (rec) {
    if (rec.status === "Card Delivered" || rec.cardDelivery?.date) {
      file = "Delivered"; card = "Delivered to Client"; plates = "Delivered to Client";
    } else if (rec.status === "File Recovered" || rec.fileRecovery?.date) {
      file = "Delivered"; card = "In Excise"; plates = "In Excise";
    }
  }
  let cardStatus = t.cardStatus || card;
  if (cardStatus === "In Shop") cardStatus = "Not Yet Issued";
  let platesStatus = t.platesStatus !== undefined ? t.platesStatus : plates;
  if (platesStatus === "In Shop") platesStatus = "Not Yet Issued";
  return {
    fileStatus: normalizeFileStatus(t.fileStatus || file),
    fileDate: t.fileDate || rec?.fileRecovery?.date || "",
    cardStatus,
    platesStatus,
  };
}

export function normalizeTrackingInput(file, card, plates) {
  file = normalizeFileStatus(file);
  if ((FILE_ORDER[file] ?? 0) < FILE_ORDER["Back from Partner"]) {
    card = "Not Yet Issued";
    if (plates !== "N/A") plates = "Not Yet Issued";
  }
  return { file, card, plates };
}

export function stageFromTracking(file, card) {
  const f = normalizeFileStatus(file);
  if (f === "Completed" || card === "Delivered to Client") return "Card Delivered";
  if (f === "Delivered") return "File Recovered";
  return "Intake";
}

export function stage(rec) {
  if (!rec.tracking) {
    if (rec.cardDelivery?.date) return "Card Delivered";
    if (rec.fileRecovery?.date) return "File Recovered";
  }
  const t = tracking(rec);
  return stageFromTracking(t.fileStatus, t.cardStatus);
}

export const isCompletedStatus = (s) => ["Delivered", "Completed"].includes(normalizeFileStatus(s));
export const isCompleted = (rec) => !!rec && isCompletedStatus(tracking(rec).fileStatus);

export function nextFileStatus(rec) {
  const cur = tracking(rec).fileStatus;
  const i = FILE_STEPS.indexOf(cur);
  return i >= 0 && i < FILE_STEPS.length - 1 ? FILE_STEPS[i + 1] : null;
}

// ---------- Dates ----------
export const localIso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const todayISO = () => localIso(new Date());
export function nowStamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  let h = d.getHours();
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(h)}:${p(d.getMinutes())} ${ap}`;
}
export function fmtDate(iso) {
  if (!iso) return "—";
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso;
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1];
  return `${Number(m[3])} ${mon} ${m[1]}`;
}
export function daysBetween(fromIso, toIso = todayISO()) {
  const a = new Date(fromIso + "T00:00:00"), b = new Date(toIso + "T00:00:00");
  if (isNaN(a) || isNaN(b)) return 0;
  return Math.round((b - a) / 86400000);
}

export function logStatus(rec, text, by = "") {
  if (!Array.isArray(rec.statusHistory)) rec.statusHistory = [];
  rec.statusHistory.unshift({ at: nowStamp(), text: by ? `${text} (by ${by})` : text });
  if (rec.statusHistory.length > 60) rec.statusHistory.length = 60;
}

export function logTrackingDiff(rec, oldT, newT, by) {
  [["File", "fileStatus"], ["Smart Card", "cardStatus"], ["Number Plates", "platesStatus"]].forEach(([label, k]) => {
    if (oldT[k] !== newT[k]) logStatus(rec, `${label}: ${oldT[k]} → ${newT[k]}`, by);
  });
}

// ---------- Stuck files ----------
export function stuckInfo(rec, settings) {
  if (!rec || isCompleted(rec)) return null;
  const t = tracking(rec);
  const pic = t.fileStatus === "Pic Received", exc = t.fileStatus === "In Excise";
  if (!pic && !exc) return null;
  const raw = Number(settings?.stuckDaysThreshold);
  const threshold = !isNaN(raw) && raw >= 0 ? raw : DEFAULT_SETTINGS.stuckDaysThreshold;
  let since = rec.receivingDate || "";
  if (Array.isArray(rec.statusHistory)) {
    const hit = rec.statusHistory.find((h) => {
      const txt = String(h?.text || "");
      if (exc) return txt.includes("→ In Excise");
      return txt.toLowerCase().includes("pic only") || txt.includes("Pic Received") || txt.includes("Awaiting Physical File");
    });
    const m = hit && String(hit.at).match(/^(\d{2})-(\d{2})-(\d{4})/);
    if (m) since = `${m[3]}-${m[2]}-${m[1]}`;
  }
  if (!/^\d{4}-\d{2}-\d{2}/.test(since)) return null;
  const days = daysBetween(since.slice(0, 10));
  return days > threshold ? { days, threshold, status: t.fileStatus, since } : null;
}

// ---------- Money ----------
export const num = (v) => Number(v) || 0;
export const fmtRs = (n) => `Rs. ${Math.round(num(n)).toLocaleString("en-PK")}`;

export function payment(rec) {
  const fee = num(rec.totalFee);
  const paid = Math.min(fee, num(rec.advancePaid) + num(rec.cardDelivery?.balanceSettled));
  const due = Math.max(0, fee - paid);
  let payStatus = "Unpaid";
  if (fee > 0 && due === 0) payStatus = "Paid";
  else if (paid > 0 && due > 0) payStatus = "Partial";
  return { fee, paid, due, payStatus };
}

export const totalCost = (rec) => num(rec.govtCost) + (rec.hasChoiceNo ? num(rec.choiceNoCost) : 0);

export function profitBreakdown(rec) {
  const fee = num(rec.totalFee);
  const expectedCost = totalCost(rec);
  const self = !!rec.submittedBySelf;
  const partnerPaid = self ? 0 : Math.max(0, num(rec.partnerPaid));
  const costUsed = self ? expectedCost : partnerPaid;
  return {
    fee, expectedCost, self, partnerPaid, costUsed,
    stillOwedToPartner: self ? 0 : Math.max(0, expectedCost - partnerPaid),
    profitUsingPartnerPaid: fee - costUsed, // kept for old screens; NOT real profit
    finalProfit: fee - expectedCost,
  };
}

export function summarize(list) {
  const s = { count: list.length, totalFee: 0, totalPaid: 0, totalDue: 0, paid: 0, partial: 0, unpaid: 0 };
  list.forEach((r) => {
    const b = payment(r);
    s.totalFee += b.fee; s.totalPaid += b.paid; s.totalDue += b.due;
    if (b.payStatus === "Paid") s.paid++; else if (b.payStatus === "Partial") s.partial++; else s.unpaid++;
  });
  return s;
}

export const inRange = (iso, from, to) => !((from && iso && iso < from) || (to && iso && iso > to));

export function dealerRecords(records, dealerName, from = "", to = "") {
  const key = String(dealerName || "").trim().toLowerCase();
  if (!key) return [];
  return records.filter((r) => r.hasDealer && String(r.dealerName || "").trim().toLowerCase() === key && inRange(r.receivingDate, from, to));
}

// Oldest-first allocation of a dealer payment across unpaid files.
export function planDealerAllocation(records, dealerName, amount) {
  let remaining = num(amount);
  const plan = [];
  dealerRecords(records, dealerName)
    .filter((r) => payment(r).due > 0)
    .sort((a, b) => String(a.receivingDate || "").localeCompare(String(b.receivingDate || "")))
    .forEach((r) => {
      if (remaining <= 0) return;
      const due = payment(r).due;
      const add = Math.min(remaining, due);
      plan.push({ recordId: r.id, fileId: r.fileId, ownerName: r.ownerName, amount: add, outcome: add >= due ? "Paid" : "Partial" });
      remaining -= add;
    });
  return { plan, applied: num(amount) - remaining, extra: remaining };
}

// ---------- Partner khata ----------
export function isOwedToPartner(rec, settings) {
  if (!rec || rec.submittedBySelf) return false;
  const order = FILE_ORDER[tracking(rec).fileStatus] ?? 0;
  return (settings?.partnerOwedTrigger || "on_handover") === "on_receive"
    ? order >= FILE_ORDER["Pic Received"]
    : order >= FILE_ORDER["Sent to Partner"];
}

export function partnerBreakdown(rec) {
  const owed = totalCost(rec);
  const paid = Math.min(owed, Math.max(0, num(rec.partnerPaid)));
  const due = Math.max(0, owed - paid);
  let payStatus = "Unpaid";
  if (owed === 0 || due === 0) payStatus = "Paid";
  else if (paid > 0) payStatus = "Partial";
  return { owed, paid, due, payStatus };
}

// Advance credit with the partner. Every payment stores how much it added to
// (+) or used from (−) the advance, so this is just the running total.
export function partnerAdvance(partnerPayments) {
  return Math.max(0, Math.round((partnerPayments || []).reduce((s, p) => s + num(p?.advanceDelta), 0)));
}

// Whole partner account in one place. Money paid on a file beyond its govt cost
// (e.g. the cost was lowered after paying) is NOT lost: it counts as credit.
export function partnerAccount(records, partnerPayments, settings, from = "", to = "") {
  const owedFiles = records.filter((r) => isOwedToPartner(r, settings) && inRange(r.receivingDate, from, to));
  let owed = 0, paidOnFiles = 0, due = 0;
  owedFiles.forEach((r) => { const b = partnerBreakdown(r); owed += b.owed; paidOnFiles += b.paid; due += b.due; });
  const extraFiles = records.map((r) => {
    const counted = isOwedToPartner(r, settings) ? totalCost(r) : 0;
    const extra = Math.max(0, num(r.partnerPaid) - counted);
    return { rec: r, paid: num(r.partnerPaid), cost: counted, extra, why: counted ? "paid more than govt cost" : r.submittedBySelf ? "file is marked self-submitted" : "file is not sent to partner (status)" };
  }).filter((x) => x.extra > 0);
  const extra = extraFiles.reduce((s, x) => s + x.extra, 0);
  const advance = partnerAdvance(partnerPayments);
  const totalPaid = (partnerPayments || []).reduce((s, p) => s + num(p?.amount), 0);
  const credit = advance + extra;
  return { owedFiles, owed, paidOnFiles, due, extraFiles, extra, advance, credit, totalPaid, net: due - credit };
}

// Day-by-day partner khata: govt fees added (by file date) and payments made.
export function partnerDaily(records, partnerPayments, settings) {
  const days = new Map();
  const day = (d) => { if (!days.has(d)) days.set(d, { date: d, files: [], added: 0, payments: [], paid: 0 }); return days.get(d); };
  records.filter((r) => isOwedToPartner(r, settings)).forEach((r) => { const d = day(r.receivingDate || "—"); d.files.push(r); d.added += totalCost(r); });
  (partnerPayments || []).forEach((p) => { if (!num(p?.amount)) return; const d = day(p.date || "—"); d.payments.push(p); d.paid += num(p.amount); });
  let bal = 0;
  return [...days.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)) || 0)
    .map((d) => { const open = bal; bal += d.added - d.paid; return { ...d, open, close: bal }; });
}

// A dealer's unused credit (overpayments), same idea as partnerAdvance.
export function dealerCredit(dealerPayments, dealerName) {
  const key = String(dealerName || "").trim().toLowerCase();
  return Math.round((dealerPayments || [])
    .filter((p) => String(p?.dealerName || "").trim().toLowerCase() === key)
    .reduce((s, p) => s + num(p?.creditDelta), 0));
}

// ---------- Cash book ----------
// Every rupee that came in or went out, by the day it happened:
//  in  — advance taken at intake (file date), dealer payments (payment date),
//        balance collected at handover (delivery date)
//  out — payments to the partner (payment date)
// Govt fees for self-submitted files are not included (their payment date isn't recorded).
export function cashEntries(records, dealerPayments, partnerPayments) {
  const fromDealer = new Map(); // record id → part of advancePaid that came from dealer payments
  const out = [];
  (dealerPayments || []).forEach((p) => {
    if (p?.source !== "manual_note") {
      (p.allocations || []).forEach((a) => fromDealer.set(a.recordId, (fromDealer.get(a.recordId) || 0) + num(a.amount)));
      (p.reversedAllocations || []).forEach((a) => fromDealer.set(a.recordId, (fromDealer.get(a.recordId) || 0) - num(a.amount)));
    }
    const amt = num(p?.amount);
    if (amt && p.date) out.push({ date: p.date, kind: "dealer", label: `Dealer payment — ${p.dealerName || ""}${p.method ? ` (${p.method})` : ""}${amt < 0 ? " · reversal" : ""}`, in: amt, out: 0 });
  });
  (records || []).forEach((r) => {
    const own = Math.max(0, num(r.advancePaid) - Math.max(0, fromDealer.get(r.id) || 0));
    if (own && r.receivingDate) out.push({ date: r.receivingDate, kind: "intake", label: `Advance — ${r.fileId || ""} ${r.ownerName || ""}`.trim(), in: own, out: 0, recordId: r.id });
    const settled = num(r.cardDelivery?.balanceSettled);
    if (settled && r.cardDelivery?.date) out.push({ date: r.cardDelivery.date, kind: "handover", label: `Balance at handover — ${r.fileId || ""} ${r.ownerName || ""}`.trim(), in: settled, out: 0, recordId: r.id });
  });
  (partnerPayments || []).forEach((p) => {
    const amt = num(p?.amount);
    if (p?.source === "opening") return; // khata restart: past money, not cash paid that day
    if (amt && p.date) out.push({ date: p.date, kind: "partner", label: `Paid to partner${p.method ? ` (${p.method})` : ""}${p.note ? ` — ${p.note}` : ""}`, in: 0, out: amt });
  });
  return out.sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

// Day-by-day book from..to with running balance.
// opening = { date, amount }: cash in the drawer at the start of that date.
export function cashBook(entries, from, to, opening = {}) {
  const openDate = opening?.date || "";
  const counted = entries.filter((e) => !openDate || e.date >= openDate);
  let bal = openDate ? num(opening.amount) : 0;
  counted.filter((e) => from && e.date < from).forEach((e) => (bal += e.in - e.out));
  const days = new Map();
  counted.filter((e) => inRange(e.date, from, to) && !(from && e.date < from)).forEach((e) => {
    if (!days.has(e.date)) days.set(e.date, { date: e.date, in: 0, out: 0, items: [] });
    const d = days.get(e.date); d.in += e.in; d.out += e.out; d.items.push(e);
  });
  const startBalance = bal;
  const list = [...days.values()].sort((a, b) => a.date.localeCompare(b.date)).map((d) => {
    const open = bal; bal += d.in - d.out;
    return { ...d, open, close: bal };
  });
  return { days: list, startBalance, endBalance: bal, totalIn: list.reduce((s, d) => s + d.in, 0), totalOut: list.reduce((s, d) => s + d.out, 0) };
}

// Money received in a period (used on the Earnings page).
export function cashReceived(records, dealerPayments, from = "", to = "") {
  const e = cashEntries(records, dealerPayments, []).filter((x) => inRange(x.date, from, to));
  const sum = (k) => e.filter((x) => x.kind === k).reduce((s, x) => s + x.in, 0);
  const intake = sum("intake"), dealer = sum("dealer"), handover = sum("handover");
  return { intake, dealer, handover, total: intake + dealer + handover };
}

// ---------- Check totals ----------
// Files whose money figures look wrong. Each problem: { level: "error"|"warn", text }.
export function fileChecks(records, settings) {
  const dups = new Set(duplicateFileIds(records));
  const out = [];
  records.forEach((r) => {
    const probs = [];
    const fee = num(r.totalFee), cost = totalCost(r);
    const rawPaid = num(r.advancePaid) + num(r.cardDelivery?.balanceSettled);
    if (dups.has(String(r.fileId || "").trim().toUpperCase())) probs.push({ level: "error", text: "File no. used on another file too" });
    if (fee <= 0) probs.push({ level: "error", text: "Fee is 0" });
    if (num(r.govtCost) <= 0) probs.push({ level: "error", text: "Govt cost is 0" });
    if (fee > 0 && rawPaid > fee) probs.push({ level: "error", text: `Paid ${fmtRs(rawPaid - fee)} more than the fee` });
    if (fee > 0 && cost > 0 && fee < cost) probs.push({ level: "warn", text: `Loss: fee is ${fmtRs(cost - fee)} below govt cost` });
    if (!r.submittedBySelf && num(r.partnerPaid) > cost && cost > 0) probs.push({ level: "warn", text: `Partner paid ${fmtRs(num(r.partnerPaid) - cost)} more than govt cost` });
    const w = motorWatts(r.makeModel, r.motorWatts);
    if (w > 2000) {
      const want = rateFromWatts(wattTier(w, settings), r.hasDealer);
      if (num(r.govtCost) < want.govtCost) probs.push({ level: "warn", text: `Electric bike (${w}W) — govt cost ${fmtRs(r.govtCost)}, the "2000W & above" rate says ${fmtRs(want.govtCost)}` });
    }
    if (r.hasDealer && !String(r.dealerName || "").trim()) probs.push({ level: "warn", text: "Marked as dealer file but no dealer name" });
    else if (r.hasDealer && !r.dealerId) probs.push({ level: "warn", text: "Dealer not linked — file won't show in the Dealer Portal (open and save it)" });
    if (isCompleted(r) && payment(r).due > 0) probs.push({ level: "warn", text: `Delivered with ${fmtRs(payment(r).due)} still due` });
    if (probs.length) out.push({ rec: r, probs });
  });
  return out.sort((a, b) => b.probs.filter((p) => p.level === "error").length - a.probs.filter((p) => p.level === "error").length || compareFiles(a.rec, b.rec));
}

export function planPartnerAllocation(selected, amount) {
  let remaining = Math.max(0, num(amount));
  const plan = [];
  [...selected]
    .filter((r) => partnerBreakdown(r).due > 0)
    .sort((a, b) => String(a.receivingDate || "").localeCompare(String(b.receivingDate || "")) || String(a.fileId).localeCompare(String(b.fileId)))
    .forEach((r) => {
      if (remaining <= 0) return;
      const b = partnerBreakdown(r);
      const add = Math.min(remaining, b.due);
      plan.push({ recordId: r.id, fileId: r.fileId, ownerName: r.ownerName, amount: add, outcome: add >= b.due ? "Paid" : "Partial" });
      remaining -= add;
    });
  return { plan, applied: num(amount) - remaining, surplus: remaining };
}

// ---------- Rates ----------
export function wattTier(watts, settings) {
  const w = Number(watts);
  if (!watts || isNaN(w) || w <= 0) return null;
  return w >= 2000
    ? { watts: w, label: "2000W & above", rate: num(settings.rateAbove2000W) }
    : { watts: w, label: "Under 2000W", rate: num(settings.rateUnder2000W) };
}

export function rateFromCategory(cat, isDealer) {
  const govt = num(cat.govtCharges), srv = num(cat.serviceCharges);
  const actualCost = cat.actualCost !== undefined ? num(cat.actualCost) : Math.max(0, govt - 500);
  const service = isDealer ? 0 : srv;
  return { baseRate: govt + service, govtCost: actualCost, service };
}

// One rule for every vehicle (same as the original system):
//  • electric bike up to 2000W → the matching cc price-list category (1000/1200/1500/2000)
//  • above 2000W               → the "2000W & above" watt rate in Settings
//  • petrol / no watts         → price-list category from the make/model
export function rateForVehicle(makeText, wattsVal, priceList, settings, isDealer) {
  const watts = motorWatts(makeText, wattsVal);
  if (watts > 0 && watts <= 2000) {
    const key = [1000, 1200, 1500, 2000].find((t) => watts <= t);
    const cat = priceList.find((c) => c.label.toLowerCase().includes(String(key)) || c.id.toLowerCase().includes(String(key)));
    if (cat) return { kind: "category", cat, ...rateFromCategory(cat, isDealer) };
  }
  const tier = watts > 2000 ? wattTier(watts, settings) : null;
  if (tier) return { kind: "watts", tier, ...rateFromWatts(tier, isDealer) };
  const cat = inferCategory(makeText, 0, priceList);
  if (cat) return { kind: "category", cat, ...rateFromCategory(cat, isDealer) };
  if (watts > 0) { const t = wattTier(watts, settings); if (t) return { kind: "watts", tier: t, ...rateFromWatts(t, isDealer) }; }
  return null;
}

export function rateFromWatts(tier, isDealer) {
  const baseRate = isDealer ? Math.max(0, tier.rate - 500) : tier.rate;
  return { baseRate, govtCost: Math.max(0, baseRate - (isDealer ? 0 : 500)) };
}

// Motor watts for an electric bike: the Watts field, or "1500W" written in the make/model.
export function motorWatts(makeText, wattsVal) {
  const w = num(wattsVal);
  if (w > 0) return w;
  const m = String(makeText || "").match(/\b(\d{3,5})\s*w(att)?s?\b/i);
  return m ? Number(m[1]) : 0;
}

// Price-list category for a PETROL vehicle. Electric bikes (watts known) use the
// watt rates in Settings instead — see rateForVehicle().
export function inferCategory(makeText, wattsVal, priceList) {
  const make = String(makeText || "").trim().toLowerCase();
  if (make) {
    const exact = priceList.find((c) => c.label.toLowerCase() === make);
    if (exact) return exact;
  }
  if (!make) return null;
  const cc = make.match(/\b(1000|1200|1500|2000)\s*cc\b/i);
  if (cc) {
    const cat = priceList.find((c) => c.label.toLowerCase().includes(cc[1]) || c.id.toLowerCase().includes(cc[1]));
    if (cat) return cat;
  }
  const find = (id, kws) => priceList.find((c) => c.id.toLowerCase() === id) || priceList.find((c) => kws.some((k) => c.label.toLowerCase().includes(k)));
  if (/(cg\s*125|honda\s*125|\b125\b)/.test(make)) return find("cat-honda125", ["125"]);
  if (/(honda|cd\s*70|cd70|dream|pridor)/.test(make)) return find("cat-honda70", ["honda", "cd70", "pridor", "dream"]);
  if (/(china\s*100|\b100\s*cc\b|united\s*100|road\s*prince\s*100|super\s*power\s*100|unique\s*100)/.test(make)) return find("cat-china100", ["100cc", "china 100"]);
  if (/(china\s*72|\b72\s*cc\b)/.test(make)) return find("cat-china72", ["72cc", "china 72"]);
  if (/(china|70\s*cc|us-?70|united|road\s*prince|super\s*power|super\s*star|unique|crown|hi\s*speed|metro|ravi|\b70\b)/.test(make)) return find("cat-china70", ["china 70", "70cc"]);
  return priceList.find((c) => { const l = c.label.toLowerCase(); return make.includes(l) || l.includes(make); }) || null;
}

// ---------- Validation ----------
export const digitsOnly = (v) => String(v || "").replace(/\D/g, "");
export function checkMobile(v) {
  const d = digitsOnly(v);
  if (!d) return { valid: false, digits: d, error: "Mobile number is required (11 digits starting with 03)" };
  if (!d.startsWith("03")) return { valid: false, digits: d, error: "Mobile must start with 03" };
  if (d.length !== 11) return { valid: false, digits: d, error: `Mobile has ${d.length} digits, 11 needed` };
  return { valid: true, digits: d, error: "" };
}
export const formatCnic = (d) => (d.length === 13 ? `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}` : d);
export function checkCnic(v) {
  const d = digitsOnly(v);
  if (!d) return { valid: false, digits: d, formatted: "", error: "CNIC is empty — enter 13 digits or tick 'CNIC pending'" };
  if (d.length !== 13) return { valid: false, digits: d, formatted: d, error: `CNIC has ${d.length} digits, 13 needed` };
  return { valid: true, digits: d, formatted: formatCnic(d), error: "" };
}
export function dataIssues(rec) {
  const issues = [];
  if (!rec.cnicPending && !checkCnic(rec.cnic).valid) issues.push(rec.cnic ? "Wrong CNIC" : "CNIC missing");
  if (!checkMobile(rec.mobile).valid) issues.push(rec.mobile ? "Wrong mobile" : "Mobile missing");
  return issues;
}

// ---------- File order ----------
// Number at the end of a file no. ("DVR-2026-045" → 2026045, "123" → 123).
export function fileNoValue(fileId) {
  const s = String(fileId || "");
  const m = s.match(/(\d{4})\D+(\d+)\s*$/);
  if (m) return Number(m[1]) * 1e6 + Number(m[2]);
  const n = s.match(/(\d+)\s*$/);
  return n ? Number(n[1]) : 0;
}
// Newest first: receiving date, then file number, then time created.
export function compareFiles(a, b) {
  return String(b.receivingDate || "").localeCompare(String(a.receivingDate || ""))
    || fileNoValue(b.fileId) - fileNoValue(a.fileId)
    || String(b.fileId || "").localeCompare(String(a.fileId || ""))
    || (num(b.createdAt) - num(a.createdAt));
}
// File numbers used on more than one record.
export function duplicateFileIds(records) {
  const seen = new Map();
  records.forEach((r) => { const k = String(r.fileId || "").trim().toUpperCase(); if (k) seen.set(k, (seen.get(k) || 0) + 1); });
  return [...seen].filter(([, n]) => n > 1).map(([k]) => k);
}

// ---------- IDs & misc ----------
export function nextFileId(records) {
  const year = new Date().getFullYear();
  let max = 0;
  records.forEach((r) => {
    const m = String(r.fileId || "").match(new RegExp(`^DVR-${year}-(\\d+)$`));
    if (m) max = Math.max(max, Number(m[1]));
  });
  return `DVR-${year}-${String(max + 1).padStart(3, "0")}`;
}

export function nextBillNo(bills) {
  const year = new Date().getFullYear();
  let max = 0;
  bills.forEach((b) => { const m = String(b.billNumber || "").match(/(\d+)$/); if (m) max = Math.max(max, Number(m[1])); });
  return `BILL-${year}-${String(max + 1).padStart(3, "0")}`;
}

export const uid = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

export function waNumber(mobile) {
  const d = digitsOnly(mobile);
  if (d.startsWith("03") && d.length === 11) return "92" + d.slice(1);
  if (d.startsWith("92")) return d;
  return d;
}

const applyTpl = (tpl, vals) => String(tpl || "").replace(/\{(\w+)\}/g, (m, k) => (k in vals ? vals[k] : m));

export function trackLink(rec, settings) {
  if (!rec.trackToken) return "";
  const base = settings.portalBaseUrl || new URL("track.html", location.href).href.split("?")[0];
  return `${base}?t=${rec.trackToken}`;
}

export function fillTemplate(tpl, rec, settings) {
  const t = tracking(rec);
  return applyTpl(tpl, {
    owner: rec.ownerName || "", dealer: rec.dealerName || "", fileId: rec.fileId || "",
    makeModel: rec.makeModel || "", plate: rec.plateNo || "", status: t.fileStatus,
    card: t.cardStatus, due: fmtRs(payment(rec).due), fee: fmtRs(rec.totalFee),
    agency: settings.agencyTitle || "", contact: settings.contact || "",
    trackLink: trackLink(rec, settings), date: fmtDate(todayISO()),
    fileList: `• ${rec.fileId} — ${rec.ownerName} (${rec.makeModel || "vehicle"})`,
  });
}

// One message for a dealer covering several files.
export function fillDealerTemplate(tpl, dealerName, recs, settings) {
  return applyTpl(tpl, {
    dealer: dealerName, agency: settings.agencyTitle || "", contact: settings.contact || "",
    date: fmtDate(todayISO()),
    due: fmtRs(recs.reduce((s, r) => s + payment(r).due, 0)),
    fileList: recs.map((r) => `• ${r.fileId} — ${r.ownerName} (${r.makeModel || "vehicle"}${r.plateNo && r.plateNo !== "PENDING ALLOTMENT" ? ", " + r.plateNo : ""})`).join("\n"),
  });
}

// ---------- Customer portal ----------
// Random, unguessable token used in each file's private tracking link.
export function makeToken() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 24);
}

const maskName = (n) => String(n || "").split(/\s+/).filter(Boolean)
  .map((w, i) => (i === 0 ? w : w[0] + ".")).join(" ");

// The ONLY data a customer can see. Stored in the public `tracking` collection.
export function portalDoc(rec, settings) {
  const t = tracking(rec);
  const p = payment(rec);
  return {
    id: rec.trackToken,
    fileId: rec.fileId || "",
    ownerName: maskName(rec.ownerName),
    makeModel: rec.makeModel || "",
    plateNo: rec.plateNo || "",
    receivingDate: rec.receivingDate || "",
    fileStatus: t.fileStatus,
    cardStatus: t.cardStatus,
    platesStatus: t.platesStatus,
    step: FILE_STEPS.indexOf(t.fileStatus),
    ready: isReadyForPickup(rec),
    completed: isCompleted(rec),
    deliveredOn: rec.fileRecovery?.date || rec.cardDelivery?.date || "",
    fee: p.fee, paid: p.paid, due: p.due,
    agency: settings.agencyTitle || "", contact: settings.contact || "", region: settings.region || "",
    updatedAt: Date.now(),
  };
}

export function toCsv(rows) {
  const esc = (v) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(esc).join(",")).join("\n");
}

// ---------- Dealer status summary & daily WhatsApp report ----------
export const hasPlateNo = (r) => !!String(r.plateNo || "").trim() && String(r.plateNo).trim().toUpperCase() !== "PENDING ALLOTMENT";

// statusHistory "at" is "DD-MM-YYYY hh:mm AM" → "YYYY-MM-DD"
const historyIso = (at) => { const m = String(at || "").match(/^(\d{2})-(\d{2})-(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ""; };

// What happened to a record between from..to (inclusive). Returns short texts.
export function updatesInRange(rec, from, to) {
  const out = [];
  if (rec.receivingDate && inRange(rec.receivingDate, from, to)) out.push("File received");
  (rec.statusHistory || []).forEach((h) => {
    const d = historyIso(h.at);
    if (d && inRange(d, from, to)) {
      const t = String(h.text || "").replace(/\s*\(by [^)]*\)$/, "");
      if (!/partner paid|profit|cost|whatsapp sent/i.test(t) && !/^File created/.test(t)) out.push(t);
    }
  });
  return [...new Set(out)];
}

export function dealerSummary(recs, from = todayISO(), to = from) {
  const t = (r) => tracking(r);
  const pend = recs.filter((r) => !isCompleted(r));
  const cardCounts = {};
  recs.forEach((r) => { const c = t(r).cardStatus; cardCounts[c] = (cardCounts[c] || 0) + 1; });
  const updated = recs.map((r) => ({ r, ups: updatesInRange(r, from, to) })).filter((x) => x.ups.length);
  return {
    total: recs.length,
    pending: pend.length,
    pendingByStage: FILE_STEPS.slice(0, 4).map((s) => [s, pend.filter((r) => t(r).fileStatus === s).length]),
    receivedFromExcise: recs.filter((r) => (FILE_ORDER[t(r).fileStatus] ?? 0) >= 4).length,
    ready: recs.filter((r) => t(r).fileStatus === "Back from Partner"),
    delivered: recs.filter(isCompleted).length,
    noPlate: recs.filter((r) => !hasPlateNo(r)).length,
    withPlate: recs.filter(hasPlateNo).length,
    cardsReady: recs.filter((r) => t(r).cardStatus === "Received at Office"),
    cardCounts,
    updated,
    due: recs.reduce((s, r) => s + payment(r).due, 0),
  };
}

const STAGE_NAME = { "Pic Received": "Received (docs)", "Sent to Partner": "Processing", "Challan Received": "Challan paid", "In Excise": "At Excise office" };
const CARD_NAME = { "Not Yet Issued": "Not issued yet", "In Excise": "At Excise", "In Transit (Post)": "In post", "Received at Office": "Ready at office", "Delivered to Client": "Collected" };

export function dealerReportText(dealerName, recs, settings, from = todayISO(), to = from) {
  const s = dealerSummary(recs, from, to);
  const period = from === to ? fmtDate(from) : `${fmtDate(from)} – ${fmtDate(to)}`;
  const isToday = from === to && from === todayISO();
  const line = (r) => `${r.fileId} — ${r.ownerName}${hasPlateNo(r) ? ` (${r.plateNo})` : ""}`;
  const L = [];
  L.push(`Assalam o Alaikum ${dealerName},`);
  L.push(`*${isToday ? "Daily status report" : "Status report"} — ${period}*`);
  L.push("");
  L.push(`*FILES* (total ${s.total})`);
  L.push(`✅ Delivered to you: ${s.delivered}`);
  L.push(`📦 Ready for collection: ${s.ready.length}`);
  L.push(`🏢 Received from Excise: ${s.receivedFromExcise}`);
  L.push(`⏳ Pending: ${s.pending}`);
  s.pendingByStage.filter(([, n]) => n).forEach(([st, n]) => L.push(`   • ${STAGE_NAME[st]}: ${n}`));
  L.push("");
  L.push(`*PLATE NUMBERS*`);
  L.push(`🔢 Assigned: ${s.withPlate}   •   Waiting: ${s.noPlate}`);
  L.push("");
  L.push(`*SMART CARDS* (${s.total})`);
  Object.keys(CARD_NAME).filter((k) => s.cardCounts[k]).forEach((k) => L.push(`   • ${CARD_NAME[k]}: ${s.cardCounts[k]}`));
  if (s.ready.length || s.cardsReady.length) {
    L.push("");
    L.push(`*PLEASE COLLECT*`);
    s.ready.slice(0, 25).forEach((r) => L.push(`📁 ${line(r)}`));
    s.cardsReady.slice(0, 25).forEach((r) => L.push(`💳 Card: ${line(r)}`));
  }
  L.push("");
  L.push(`*UPDATES ${isToday ? "TODAY" : "IN THIS PERIOD"}* (${s.updated.length})`);
  if (!s.updated.length) L.push("No changes.");
  s.updated.slice(0, 30).forEach(({ r, ups }) => L.push(`• ${line(r)}: ${ups.slice(0, 3).join("; ")}`));
  if (s.updated.length > 30) L.push(`…and ${s.updated.length - 30} more`);
  if (s.due > 0) { L.push(""); L.push(`💰 Balance due: ${fmtRs(s.due)}`); }
  L.push("");
  L.push(`${settings.agencyTitle || ""} ${settings.contact || ""}`.trim());
  return L.join("\n");
}
