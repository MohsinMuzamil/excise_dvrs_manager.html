// Customer tracking page: track.html?t=<private token>. Reads ONE document from
// the public `tracking` collection — never the full record.
import { DEMO_MODE } from "./config.js";
import { esc, icon } from "./ui.js";
import { fmtDate, fmtRs, FILE_STEPS, waNumber } from "./logic.js";

const { backend } = DEMO_MODE ? await import("./backend-demo.js") : await import("./backend-supabase.js");
const root = document.getElementById("app");
const token = new URLSearchParams(location.search).get("t") || "";

const FILE_TEXT = {
  "Pic Received": ["File received", "We have your documents and are preparing the file."],
  "Sent to Partner": ["Processing", "Your file is being processed for registration."],
  "Challan Received": ["Challan paid", "The government challan has been issued."],
  "In Excise": ["At Excise office", "Your file is at the Excise & Taxation office."],
  "Back from Partner": ["Ready for collection", "Your registration is complete. Please collect your documents."],
  Delivered: ["Completed", "Your documents have been handed over. Thank you!"],
  Completed: ["Completed", "Your documents have been handed over. Thank you!"],
};
const LABELS = { "Pic Received": "Received", "Sent to Partner": "Processing", "Challan Received": "Challan", "In Excise": "At Excise", "Back from Partner": "Ready", Delivered: "Done" };
const CARD = { "Not Yet Issued": "Not issued yet", "In Excise": "Being printed at Excise", "In Transit (Post)": "On the way by post", "Received at Office": "Ready at our office", "Delivered to Client": "Collected" };

function page(inner, agency = "") {
  root.innerHTML = `<div class="p-hero"><div class="p-wrap" style="padding-bottom:80px"><div class="brand" style="padding:0"><div class="brand-mark">DVR</div><div><div class="brand-name">${esc(agency || "Vehicle file tracking")}</div><div class="brand-sub">Track your registration</div></div></div></div></div>
    <div class="p-wrap p-lift"><div class="track-card">${inner}</div></div>`;
}

async function load() {
  if (!/^[a-z0-9]{12,40}$/.test(token)) return page(`<div class="card"><div class="card-b"><h2>Link not valid</h2><p class="muted">Please use the full tracking link you received on WhatsApp or on your receipt.</p></div></div>`);
  let d = null;
  try { d = await backend.get("tracking", token); } catch (e) { console.warn(e); }
  if (!d) return page(`<div class="card"><div class="card-b"><h2>File not found</h2><p class="muted">This tracking link is not active. Please contact the office.</p></div></div>`);
  const [head, sub] = FILE_TEXT[d.fileStatus] || [d.fileStatus, ""];
  const steps = FILE_STEPS.slice(0, 6);
  const cur = d.fileStatus === "Completed" ? "Delivered" : d.fileStatus;
  const i = steps.indexOf(cur);
  page(`<div class="card"><div class="card-b">
      <div class="faint" style="font-size:12.5px">File ${esc(d.fileId)} · ${esc(d.ownerName)}</div>
      <div class="big-status" style="margin-top:4px;color:${d.ready ? "var(--brand)" : d.completed ? "var(--green)" : "var(--text)"}">${esc(head)}</div>
      <p class="muted" style="margin:4px 0 0">${esc(sub)}</p>
      <div class="stepper" style="--n:${steps.length};margin-top:20px">${steps.map((s, k) => `<div class="s ${k <= i ? "done" : ""} ${k === i ? "cur" : ""}">${LABELS[s]}</div>`).join("")}</div>
    </div></div>
    <div class="card" style="margin-top:14px"><div class="card-b"><dl class="kv">
      <dt>Vehicle</dt><dd>${esc(d.makeModel || "—")}</dd>
      <dt>Registration no.</dt><dd>${esc(d.plateNo && d.plateNo !== "PENDING ALLOTMENT" ? d.plateNo : "Not allotted yet")}</dd>
      <dt>Smart card</dt><dd>${esc(CARD[d.cardStatus] || d.cardStatus)}</dd>
      ${d.platesStatus && d.platesStatus !== "N/A" ? `<dt>Number plates</dt><dd>${esc(CARD[d.platesStatus] || d.platesStatus)}</dd>` : ""}
      <dt>File received</dt><dd>${fmtDate(d.receivingDate)}</dd>
      ${d.deliveredOn ? `<dt>Handed over</dt><dd>${fmtDate(d.deliveredOn)}</dd>` : ""}
      <dt>Balance due</dt><dd style="font-weight:700;color:${d.due > 0 ? "var(--amber)" : "var(--green)"}">${d.due > 0 ? fmtRs(d.due) : "Fully paid"}</dd>
    </dl></div></div>
    <div class="card" style="margin-top:14px"><div class="card-b row wrap">
      <div><b>${esc(d.agency)}</b><div class="faint" style="font-size:12.5px">${esc(d.region || "")} · ${esc(d.contact || "")}</div></div><span class="spacer"></span>
      ${d.contact ? `<a class="btn btn-wa" href="https://wa.me/${waNumber(d.contact)}?text=${encodeURIComponent(`Assalam o Alaikum, I am asking about file ${d.fileId}.`)}" target="_blank" rel="noopener">${icon("whatsapp")} WhatsApp us</a><a class="btn" href="tel:${esc(d.contact)}">Call</a>` : ""}
    </div></div>
    <p class="hint" style="text-align:center;margin-top:14px">Last updated ${new Date(d.updatedAt || Date.now()).toLocaleString("en-PK")} · <a href="#" data-refresh>Refresh</a></p>`, d.agency);
  root.querySelector("[data-refresh]").onclick = (e) => { e.preventDefault(); load(); };
}
load();
