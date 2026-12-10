// Notification events for files & smart cards. This file has NO imports so it
// can be shared by the website AND the Cloud Function (functions/events.js is
// a copy made automatically on deploy).

export const EVENTS = {
  file_submitted: {
    group: "File", label: "File submitted",
    tpl: "Assalam o Alaikum {dealer},\nYour file {fileId} for {owner} ({vehicle}) has been SUBMITTED to {agency}. We will update you at every step.\n{agency} {contact}",
  },
  file_received: {
    group: "File", label: "File received at office",
    tpl: "Assalam o Alaikum {dealer},\nWe have RECEIVED the physical file {fileId} for {owner} ({vehicle}) at our office.\n{agency} {contact}",
  },
  file_ready: {
    group: "File", label: "File ready for collection",
    tpl: "Assalam o Alaikum {dealer},\nFile {fileId} for {owner} ({vehicle}) is READY. Please come and collect it from our office.\nBalance due: {due}\n{agency} {contact}",
  },
  file_collected: {
    group: "File", label: "File collected",
    tpl: "Assalam o Alaikum {dealer},\nThis confirms you COLLECTED file {fileId} for {owner} ({vehicle}) on {date}. Thank you!\n{agency} {contact}",
  },
  card_in_transit: {
    group: "Card", label: "Card dispatched (post)",
    tpl: "Assalam o Alaikum {dealer},\nThe smart card for {owner} ({vehicle}, file {fileId}) has been DISPATCHED by post.\n{agency} {contact}",
  },
  card_ready: {
    group: "Card", label: "Card ready for collection",
    tpl: "Assalam o Alaikum {dealer},\nThe smart card for {owner} ({vehicle}, file {fileId}) is READY at our office. Please come and collect it.\n{agency} {contact}",
  },
  card_collected: {
    group: "Card", label: "Card collected",
    tpl: "Assalam o Alaikum {dealer},\nThis confirms you COLLECTED the smart card for {owner} ({vehicle}, file {fileId}) on {date}. Thank you!\n{agency} {contact}",
  },
};

const ORDER = {
  "Pic Received": 0, "Sent to Partner": 1, "Challan Received": 2, "In Excise": 3,
  "Back from Partner": 4, "Delivered": 5, "Completed": 6,
  "Awaiting Physical File": 0, "In Shop": 0, "With Partner": 1, "Done (at Main Office)": 4, "Delivered to Client": 5,
};
const fileOrder = (r) => {
  if (r?.tracking?.fileStatus) return ORDER[r.tracking.fileStatus] ?? 0;
  if (r?.cardDelivery?.date || r?.fileRecovery?.date) return 5;
  return 0;
};
const cardStatus = (r) => {
  const c = r?.tracking?.cardStatus || (r?.cardDelivery?.date ? "Delivered to Client" : "Not Yet Issued");
  return c === "In Shop" ? "Not Yet Issued" : c;
};
const STEP_NAMES = ["Pic Received", "Sent to Partner", "Challan Received", "In Excise", "Back from Partner", "Delivered", "Completed"];
const fileStatusName = (r) => STEP_NAMES[fileOrder(r)] || "Pic Received";

// Which events happened between the previous and the new version of a record?
// `prev` is null for a brand-new record. Events already sent (rec.waLog) are skipped.
export function detectEvents(prev, next) {
  if (!next || !next.hasDealer) return [];
  // Records arriving through a backup import never trigger messages.
  if (!prev && next.importedAt) return [];
  const out = [];
  const physical = (r) => r?.docsMode === "physical";
  if (!prev) {
    if (physical(next)) out.push("file_received");
    else out.push("file_submitted");
  } else if (!physical(prev) && physical(next)) {
    out.push("file_received");
  }
  const a = prev ? fileOrder(prev) : -1, b = fileOrder(next);
  if (a < 4 && b === 4) out.push("file_ready");
  if (a < 5 && b >= 5) out.push("file_collected");
  const ca = prev ? cardStatus(prev) : "", cb = cardStatus(next);
  if (ca !== cb) {
    if (cb === "In Transit (Post)") out.push("card_in_transit");
    if (cb === "Received at Office") out.push("card_ready");
    if (cb === "Delivered to Client") out.push("card_collected");
  }
  const sent = next.waLog || {};
  return out.filter((e) => !sent[e]);
}

// Stages this record has already reached (used to mark old stages as done
// when importing, so nothing old is announced).
export function reachedEvents(rec) {
  if (!rec?.hasDealer) return [];
  const out = [];
  const o = fileOrder(rec), c = cardStatus(rec);
  out.push("file_submitted");
  if (rec.docsMode === "physical" || o >= 4) out.push("file_received");
  if (o >= 4) out.push("file_ready");
  if (o >= 5) out.push("file_collected");
  if (["In Transit (Post)", "Received at Office", "Delivered to Client"].includes(c)) out.push("card_in_transit");
  if (["Received at Office", "Delivered to Client"].includes(c)) out.push("card_ready");
  if (c === "Delivered to Client") out.push("card_collected");
  return out;
}

export function eventMessage(eventKey, rec, settings) {
  const tpl = (settings?.waTemplates || {})[eventKey] || EVENTS[eventKey]?.tpl || "";
  const fee = Number(rec.totalFee) || 0;
  const paid = Math.min(fee, (Number(rec.advancePaid) || 0) + (Number(rec.cardDelivery?.balanceSettled) || 0));
  const d = new Date();
  const vals = {
    dealer: rec.dealerName || "", owner: rec.ownerName || "", fileId: rec.fileId || "",
    vehicle: [rec.makeModel, rec.plateNo && rec.plateNo !== "PENDING ALLOTMENT" ? rec.plateNo : ""].filter(Boolean).join(", ") || "vehicle",
    due: `Rs. ${Math.max(0, fee - paid).toLocaleString("en-PK")}`,
    date: `${d.getDate()}-${d.getMonth() + 1}-${d.getFullYear()}`,
    agency: settings?.agencyTitle || "", contact: settings?.contact || "",
  };
  return tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vals ? vals[k] : m));
}

// Sanitised copy of a record that a dealer is allowed to see in the Dealer Portal.
export function dealerViewDoc(rec) {
  const fee = Number(rec.totalFee) || 0;
  const paid = Math.min(fee, (Number(rec.advancePaid) || 0) + (Number(rec.cardDelivery?.balanceSettled) || 0));
  return {
    id: rec.id,
    dealerKey: rec.dealerId,
    fileId: rec.fileId || "", ownerName: rec.ownerName || "", fatherName: rec.fatherName || "", cnic: rec.cnic || "",
    plateAssigned: !!String(rec.plateNo || "").trim() && String(rec.plateNo).trim().toUpperCase() !== "PENDING ALLOTMENT",
    plateAssignedOn: rec.plateAssignedOn || "",
    makeModel: rec.makeModel || "", plateNo: rec.plateNo || "", engineNo: rec.engineNo || "", chassisNo: rec.chassisNo || "",
    receivingDate: rec.receivingDate || "", docsMode: rec.docsMode || "pic_only",
    fileStatus: fileStatusName(rec),
    cardStatus: cardStatus(rec),
    platesStatus: rec.tracking?.platesStatus === "In Shop" ? "Not Yet Issued" : rec.tracking?.platesStatus || "N/A",
    fileCollectedOn: rec.fileRecovery?.date || "", cardCollectedOn: rec.cardDelivery?.date || "",
    fee, paid, due: Math.max(0, fee - paid),
    history: (rec.statusHistory || []).slice(0, 15).map((h) => ({ at: h.at, text: String(h.text || "").replace(/\s*\(by [^)]*\)$/, "") }))
      .filter((h) => !/partner|profit|cost/i.test(h.text)),
    updatedAt: Date.now(),
  };
}
