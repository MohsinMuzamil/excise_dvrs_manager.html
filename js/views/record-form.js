// New / edit file form. Mirrors every field and rule of the v4 record modal.
import * as L from "../logic.js";
import { store, can, getRecord, saveRecord, ensureDealer } from "../store.js";
import { esc, icon, openModal, toast, priv, confirmBox, $ } from "../ui.js";
import { openRecordDrawer, notifyEvents } from "./common.js";

const S = () => store.state;
const opt = (list, cur) => list.map((v) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(v)}</option>`).join("");

export function openRecordForm(id = null, preset = {}) {
  const existing = id ? getRecord(id) : null;
  const r = existing ? structuredClone(existing) : {
    fileId: L.nextFileId(S().records), receivingDate: L.todayISO(), docsMode: "pic_only",
    tracking: { fileStatus: "Pic Received", cardStatus: "Not Yet Issued", platesStatus: "N/A" },
    docs: {}, fileRecovery: {}, cardDelivery: {}, ...preset,
  };
  const t = L.tracking(r);
  const money = can("money");
  const docs = r.docs || {};

  const body = `<form id="recForm" autocomplete="off" novalidate>
  <div class="section"><div class="section-t">1 · File</div>
    <div class="grid g4">
      <label class="field"><span>File no.</span><input class="input" name="fileId" value="${esc(r.fileId)}" required></label>
      <label class="field"><span>Receiving date</span><input class="input" type="date" name="receivingDate" value="${esc(r.receivingDate)}"></label>
      <label class="field"><span>Documents received as</span><select class="input" name="docsMode">
        <option value="pic_only" ${r.docsMode !== "physical" ? "selected" : ""}>Photo / WhatsApp only</option>
        <option value="physical" ${r.docsMode === "physical" ? "selected" : ""}>Physical original file</option></select></label>
      <label class="field" data-physwrap><span>Physical file received on</span><input class="input" type="date" name="physicalReceivedDate" value="${esc(r.physicalReceivedDate || "")}"></label>
    </div>
    <label class="check" style="margin-top:12px"><input type="checkbox" name="submittedBySelf" ${r.submittedBySelf ? "checked" : ""}> Submitted by me directly to Excise (not through partner)</label>
  </div>

  <div class="section"><div class="section-t">2 · Owner</div>
    <div class="grid g4">
      <label class="field"><span>Owner name *</span><input class="input" name="ownerName" value="${esc(r.ownerName || "")}" required></label>
      <label class="field"><span>Father name</span><input class="input" name="fatherName" value="${esc(r.fatherName || "")}"></label>
      <label class="field"><span>Mobile *</span><input class="input" name="mobile" inputmode="numeric" value="${esc(r.mobile || "")}" placeholder="03xxxxxxxxx"><div class="hint" data-mobhint></div></label>
      <label class="field"><span>CNIC *</span><input class="input" name="cnic" inputmode="numeric" value="${esc(r.cnic || "")}" placeholder="xxxxx-xxxxxxx-x"><div class="hint" data-cnichint></div></label>
    </div>
    <label class="check" style="margin-top:10px"><input type="checkbox" name="cnicPending" ${r.cnicPending ? "checked" : ""}> CNIC pending (add later)</label>
    <div class="alert amber hidden" data-cnicdup style="margin-top:10px"></div>
  </div>

  <div class="section"><div class="section-t">3 · Dealer <label class="check" style="margin-left:auto;text-transform:none;letter-spacing:0"><input type="checkbox" name="hasDealer" ${r.hasDealer ? "checked" : ""}> Came through a dealer</label></div>
    <div data-dealerbox class="${r.hasDealer ? "" : "hidden"}">
      <div class="grid g4">
        <label class="field"><span>Dealer / showroom</span><input class="input" name="dealerName" list="dealerList" value="${esc(r.dealerName || "")}" placeholder="Type or pick saved dealer"></label>
        <label class="field"><span>Dealer mobile</span><input class="input" name="dealerMobile" value="${esc(r.dealerMobile || "")}"></label>
        <label class="field"><span>City</span><input class="input" name="dealerCity" value="${esc(r.dealerCity || "")}"></label>
        <label class="field"><span>Notes</span><input class="input" name="dealerNotes" value="${esc(r.dealerNotes || "")}"></label>
      </div>
      <datalist id="dealerList">${S().dealers.map((d) => `<option value="${esc(d.name)}">`).join("")}</datalist>
    </div>
  </div>

  <div class="section"><div class="section-t">4 · Vehicle & rate</div>
    <div class="grid g4">
      <label class="field"><span>Make / model</span><input class="input" name="makeModel" list="makeList" value="${esc(r.makeModel || "")}" placeholder="e.g. Honda CD70, E-bike 1500W"></label>
      <label class="field"><span>Motor watts (e-bikes)</span><input class="input" name="motorWatts" inputmode="numeric" value="${esc(r.motorWatts || "")}"></label>
      <label class="field"><span>Rate category</span><select class="input" name="rateCategoryId"><option value="">— none —</option>${S().priceList.map((c) => `<option value="${esc(c.id)}" ${c.id === r.rateCategoryId ? "selected" : ""}>${esc(c.label)}</option>`).join("")}</select></label>
      <label class="field"><span>Plate no.</span><input class="input" name="plateNo" value="${esc(r.plateNo && r.plateNo !== "PENDING ALLOTMENT" ? r.plateNo : "")}" placeholder="Pending allotment"></label>
      <label class="field"><span>Engine no.</span><input class="input" name="engineNo" value="${esc(r.engineNo || "")}"></label>
      <label class="field"><span>Chassis no.</span><input class="input" name="chassisNo" value="${esc(r.chassisNo || "")}"></label>
      <label class="field"><span>Invoice no.</span><input class="input" name="invoiceNo" value="${esc(r.invoiceNo && r.invoiceNo !== "-" ? r.invoiceNo : "")}"></label>
      <label class="field"><span>Challan no.</span><input class="input" name="challanNo" value="${esc(r.challanNo || "")}"></label>
    </div>
    <datalist id="makeList">${S().priceList.map((c) => `<option value="${esc(c.label)}">`).join("")}</datalist>
    <div class="hint" data-ratehint style="margin-top:8px"></div>
    <div class="alert red hidden" data-dup style="margin-top:10px"></div>
    <label class="check" style="margin-top:12px"><input type="checkbox" name="hasChoiceNo" ${r.hasChoiceNo ? "checked" : ""}> Choice (special) number</label>
    <div data-choicebox class="grid g3 ${r.hasChoiceNo ? "" : "hidden"}" style="margin-top:10px">
      <label class="field"><span>Choice number / note</span><input class="input" name="choiceNoNote" value="${esc(r.choiceNoNote || "")}"></label>
      <label class="field"><span>Choice fee (charged)</span><input class="input" type="number" min="0" name="choiceNoFee" value="${esc(r.choiceNoFee || "")}"></label>
      <label class="field ${money ? "" : "hidden"}"><span>Choice govt cost</span><input class="input" type="number" min="0" name="choiceNoCost" value="${esc(r.choiceNoCost || "")}"></label>
    </div>
  </div>

  <div class="section"><div class="section-t">5 · Fee & payment</div>
    <div class="grid g4">
      <label class="field"><span>Base rate</span><input class="input" type="number" min="0" name="baseRate" value="${esc(r.baseRate ?? "")}"></label>
      <label class="field"><span>Discount</span><input class="input" type="number" min="0" name="discount" value="${esc(r.discount || "")}"></label>
      <label class="field"><span>Total fee</span><input class="input" type="number" min="0" name="totalFee" value="${esc(r.totalFee ?? "")}"></label>
      <label class="field"><span>Advance received</span><input class="input" type="number" min="0" name="advancePaid" value="${esc(r.advancePaid || "")}"></label>
      <label class="field ${money ? "" : "hidden"}"><span>Govt cost (to partner/Excise)</span><input class="input" type="number" min="0" name="govtCost" value="${esc(r.govtCost ?? "")}"></label>
    </div>
    <div class="money-box" style="margin-top:12px;grid-template-columns:repeat(${money ? 3 : 2},1fr)">
      <div><div class="l">Total fee</div><div class="v" data-livefee>—</div></div>
      <div><div class="l">Balance after advance</div><div class="v" data-livebal>—</div></div>
      ${money ? '<div><div class="l">Expected profit</div><div class="v" data-liveprofit>—</div></div>' : ""}
    </div>
  </div>

  <div class="section"><div class="section-t">6 · Tracking</div>
    <div class="grid g4">
      <label class="field"><span>File status</span><select class="input" name="fileStatus">${opt(L.FILE_STEPS, t.fileStatus)}</select></label>
      <label class="field"><span>Status date</span><input class="input" type="date" name="fileDate" value="${esc(t.fileDate || "")}"></label>
      <label class="field"><span>Smart card</span><select class="input" name="cardStatus">${opt(L.CARD_STATUSES, t.cardStatus)}</select></label>
      <label class="field"><span>Number plates</span><select class="input" name="platesStatus">${opt(L.PLATE_STATUSES, t.platesStatus)}</select></label>
    </div>
    <div class="row wrap" style="margin-top:12px;gap:16px">
      ${[["cnic", "CNIC copy"], ["invoice", "Invoice"], ["saleLetter", "Sale letter"], ["challan", "Challan"], ["formF", "Form F"], ["smartCard", "Smart card"]]
        .map(([k, l]) => `<label class="check"><input type="checkbox" name="doc_${k}" ${docs[k] ? "checked" : ""}> ${l}</label>`).join("")}
    </div>
  </div>

  <div class="section"><div class="section-t">7 · Handover to customer / dealer</div>
    <div class="grid g3">
      <label class="field"><span>File handed over on</span><input class="input" type="date" name="fileHandoverDate" value="${esc(r.fileRecovery?.date || "")}"></label>
      <label class="field"><span>Received by</span><input class="input" name="fileReceivedBy" value="${esc(r.fileRecovery?.receivedBy || "")}"></label>
      <label class="field"><span>Remarks</span><input class="input" name="fileRemarks" value="${esc(r.fileRecovery?.remarks || "")}"></label>
      <label class="field"><span>Card handed over on</span><input class="input" type="date" name="cardHandoverDate" value="${esc(r.cardDelivery?.date || "")}"></label>
      <label class="field"><span>Balance collected at handover</span><input class="input" type="number" min="0" name="cardBalanceSettled" value="${esc(r.cardDelivery?.balanceSettled || "")}"></label>
      <label class="field"><span>Remarks</span><input class="input" name="cardRemarks" value="${esc(r.cardDelivery?.remarks || "")}"></label>
    </div>
  </div>
  </form>`;

  const m = openModal({
    title: existing ? `Edit ${esc(r.fileId)}` : "New file",
    size: "wide",
    body,
    footer: `<label class="check hidden" data-overridewrap style="margin-right:auto"><input type="checkbox" data-override> Save duplicate anyway</label>
      <button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-save>${icon("check")} ${existing ? "Save changes" : "Create file"}</button>`,
  });
  const f = m.el.querySelector("#recForm");
  const F = (n) => f.elements[n];
  const val = (n) => (F(n)?.value ?? "").trim();
  const isDealer = () => F("hasDealer").checked;

  // ---- live helpers ----
  const recalcFee = () => {
    const choice = F("hasChoiceNo").checked ? L.num(val("choiceNoFee")) : 0;
    F("totalFee").value = Math.max(0, L.num(val("baseRate")) + choice - L.num(val("discount")));
    updateLive();
  };
  const updateLive = () => {
    const fee = L.num(val("totalFee"));
    const choiceCost = F("hasChoiceNo").checked ? L.num(val("choiceNoCost")) : 0;
    $("[data-livefee]", f).textContent = L.fmtRs(fee);
    $("[data-livebal]", f).textContent = L.fmtRs(Math.max(0, fee - L.num(val("advancePaid")) - L.num(val("cardBalanceSettled"))));
    const pEl = $("[data-liveprofit]", f);
    if (pEl) pEl.textContent = priv(fee - L.num(val("govtCost")) - choiceCost);
  };
  const applyCategory = (cat, source) => {
    F("rateCategoryId").value = cat.id;
    const rr = L.rateFromCategory(cat, isDealer());
    F("baseRate").value = rr.baseRate;
    F("govtCost").value = rr.govtCost;
    $("[data-ratehint]", f).innerHTML = `${esc(source)} → <b>${esc(cat.label)}</b> · ${isDealer() ? "dealer rate (no service charge)" : `govt ${L.fmtRs(cat.govtCharges)} + service ${L.fmtRs(rr.service)}`} = <b>${L.fmtRs(rr.baseRate)}</b>`;
    recalcFee();
  };
  // Electric bike (watts known) → watt rates from Settings; petrol → price list.
  const autoRate = (source) => {
    const rate = L.rateForVehicle(val("makeModel"), val("motorWatts"), S().priceList, S().settings, isDealer());
    if (!rate) return;
    if (rate.kind === "category") return applyCategory(rate.cat, source);
    {
      const tier = rate.tier, rr = rate;
      F("rateCategoryId").value = "";
      F("baseRate").value = rr.baseRate;
      F("govtCost").value = rr.govtCost;
      $("[data-ratehint]", f).innerHTML = `${tier.watts}W (${tier.label}) → <b>${L.fmtRs(rr.baseRate)}</b> from motor-watt rates in Settings`;
      recalcFee();
    }
  };
  const applyDealerDefaults = () => {
    const d = S().dealers.find((x) => x.name.toLowerCase() === val("dealerName").toLowerCase());
    if (!d) return;
    if (!val("dealerMobile")) F("dealerMobile").value = d.mobile || "";
    if (!val("dealerCity")) F("dealerCity").value = d.city || "";
    if (!val("discount") && d.defaultDiscount) { F("discount").value = d.defaultDiscount; recalcFee(); }
  };
  const checkFields = () => {
    const mob = L.checkMobile(val("mobile"));
    const mh = $("[data-mobhint]", f);
    F("mobile").classList.toggle("bad", !!val("mobile") && !mob.valid);
    F("mobile").classList.toggle("good", mob.valid);
    mh.className = `hint ${val("mobile") ? (mob.valid ? "good" : "bad") : ""}`;
    mh.textContent = val("mobile") ? (mob.valid ? "✓ Valid mobile" : mob.error) : "";

    const pending = F("cnicPending").checked;
    const cn = L.checkCnic(val("cnic"));
    const ch = $("[data-cnichint]", f);
    F("cnic").disabled = pending;
    F("cnic").classList.toggle("bad", !pending && !!val("cnic") && !cn.valid);
    F("cnic").classList.toggle("good", !pending && cn.valid);
    ch.className = `hint ${pending ? "" : val("cnic") ? (cn.valid ? "good" : "bad") : ""}`;
    ch.textContent = pending ? "Saved as CNIC pending" : val("cnic") ? (cn.valid ? "✓ Valid CNIC" : cn.error) : "";

    const dupC = cn.valid && !pending ? S().records.filter((x) => x.id !== id && !x.cnicPending && L.digitsOnly(x.cnic) === cn.digits) : [];
    const dc = $("[data-cnicdup]", f);
    dc.classList.toggle("hidden", !dupC.length);
    dc.innerHTML = dupC.length ? `This CNIC already has ${dupC.length} file(s): ${dupC.map((x) => `<b>${esc(x.fileId)}</b> (${esc(x.makeModel || "")})`).join(", ")}. That's fine if the same person owns several vehicles.` : "";

    const eng = val("engineNo").toLowerCase(), chs = val("chassisNo").toLowerCase();
    const dup = S().records.filter((x) => x.id !== id && ((eng && String(x.engineNo || "").toLowerCase() === eng) || (chs && String(x.chassisNo || "").toLowerCase() === chs)));
    const de = $("[data-dup]", f);
    de.classList.toggle("hidden", !dup.length);
    de.innerHTML = dup.length ? `${icon("alert")}<span>Engine/chassis already used in ${dup.map((x) => `<b>${esc(x.fileId)}</b> — ${esc(x.ownerName)}`).join(", ")}. Probably a double entry.</span>` : "";
    m.el.querySelector("[data-overridewrap]").classList.toggle("hidden", !dup.length);
    return { mob, cn, pending, dup };
  };

  f.addEventListener("input", (e) => {
    const n = e.target.name;
    if (["baseRate", "discount", "choiceNoFee"].includes(n)) recalcFee();
    else if (["totalFee", "advancePaid", "govtCost", "choiceNoCost", "cardBalanceSettled"].includes(n)) updateLive();
    if (["mobile", "cnic", "engineNo", "chassisNo"].includes(n)) checkFields();
  });
  f.addEventListener("change", (e) => {
    const n = e.target.name;
    if (n === "makeModel") {
      const w = L.motorWatts(val("makeModel"), 0);
      if (w && !val("motorWatts")) F("motorWatts").value = w;
      autoRate("Make/model");
    }
    if (n === "motorWatts") autoRate("Motor watts");
    if (n === "rateCategoryId") {
      const cat = S().priceList.find((c) => c.id === val("rateCategoryId"));
      if (cat) applyCategory(cat, "Category");
    }
    if (n === "hasDealer") {
      $("[data-dealerbox]", f).classList.toggle("hidden", !isDealer());
      const cat = S().priceList.find((c) => c.id === val("rateCategoryId"));
      if (val("motorWatts")) autoRate("Motor watts"); else if (cat) applyCategory(cat, isDealer() ? "Dealer rate" : "Client rate");
    }
    if (n === "dealerName") applyDealerDefaults();
    if (n === "hasChoiceNo") {
      $("[data-choicebox]", f).classList.toggle("hidden", !F("hasChoiceNo").checked);
      if (F("hasChoiceNo").checked && !val("choiceNoCost")) F("choiceNoCost").value = L.num(S().settings.choiceNoCostDefault ?? L.DEFAULT_SETTINGS.choiceNoCostDefault);
      recalcFee();
    }
    if (n === "docsMode") $("[data-physwrap]", f).classList.toggle("hidden", val("docsMode") !== "physical");
    if (n === "cnicPending") checkFields();
  });
  $("[data-physwrap]", f).classList.toggle("hidden", val("docsMode") !== "physical");
  updateLive();
  checkFields();

  // ---- save ----
  m.el.querySelector("[data-save]").onclick = async (ev) => {
    const btn = ev.currentTarget;
    if (!val("ownerName")) { F("ownerName").focus(); return toast("Owner name is required", true); }
    if (!val("fileId")) return toast("File no. is required", true);
    const sameNo = (x) => String(x.fileId || "").trim().toUpperCase() === val("fileId").toUpperCase();
    if (S().records.some((x) => x.id !== id && sameNo(x))) {
      const taken = val("fileId");
      if (!existing) F("fileId").value = L.nextFileId(S().records); // another staff member took it — offer the next one
      return toast(`File no. ${taken} already exists${existing ? "" : ` — changed to ${F("fileId").value}, press Save again`}`, true);
    }
    const { mob, cn, pending, dup } = checkFields();
    if (!mob.valid) { F("mobile").focus(); return toast(mob.error, true); }
    if (!pending && !cn.valid) { F("cnic").focus(); return toast(cn.error, true); }
    if (dup.length && !m.el.querySelector("[data-override]").checked) return toast('Duplicate engine/chassis — tick "Save duplicate anyway" to continue', true);
    if (isDealer() && !val("dealerName")) { F("dealerName").focus(); return toast("Enter the dealer name", true); }

    const oldChallan = String(existing?.challanNo || "").trim();
    const cardDate = val("cardHandoverDate"), fileDate = val("fileHandoverDate");
    let file = L.normalizeFileStatus(val("fileStatus"));
    let card = val("cardStatus");
    if (!oldChallan && val("challanNo") && ["Pic Received", "Sent to Partner"].includes(file)) file = "Challan Received";
    if (cardDate && (L.FILE_ORDER[file] ?? 0) < L.FILE_ORDER["Back from Partner"]) file = "Back from Partner";
    if (fileDate && (L.FILE_ORDER[file] ?? 0) < L.FILE_ORDER["Delivered"]) file = "Delivered";
    if (cardDate) card = "Delivered to Client";
    const tn = L.normalizeTrackingInput(file, card, val("platesStatus"));
    const hasChoice = F("hasChoiceNo").checked;

    const rec = Object.assign(existing ? structuredClone(existing) : {}, {
      id: id || L.uid("rec"),
      fileId: val("fileId"),
      receivingDate: val("receivingDate"),
      submittedBySelf: F("submittedBySelf").checked,
      tracking: { ...(existing?.tracking || {}), fileStatus: tn.file, fileDate: val("fileDate"), cardStatus: tn.card, platesStatus: tn.plates },
      ownerName: val("ownerName"), fatherName: val("fatherName"),
      mobile: mob.digits, cnic: pending ? "" : cn.formatted, cnicPending: pending,
      hasDealer: isDealer(),
      dealerName: isDealer() ? val("dealerName") : "", dealerMobile: isDealer() ? val("dealerMobile") : "",
      dealerCity: isDealer() ? val("dealerCity") : "", dealerNotes: isDealer() ? val("dealerNotes") : "",
      rateCategoryId: val("rateCategoryId"), makeModel: val("makeModel"),
      plateNo: val("plateNo") || "PENDING ALLOTMENT", engineNo: val("engineNo"), chassisNo: val("chassisNo"),
      invoiceNo: val("invoiceNo") || "-", challanNo: val("challanNo"), motorWatts: val("motorWatts"),
      hasChoiceNo: hasChoice, choiceNoNote: hasChoice ? val("choiceNoNote") : "",
      choiceNoFee: hasChoice ? L.num(val("choiceNoFee")) : 0, choiceNoCost: hasChoice ? L.num(val("choiceNoCost")) : 0,
      docsMode: val("docsMode") || "pic_only",
      physicalReceivedDate: val("docsMode") === "physical" ? val("physicalReceivedDate") : "",
      docs: Object.fromEntries(["cnic", "invoice", "saleLetter", "challan", "formF", "smartCard"].map((k) => [k, F(`doc_${k}`).checked])),
      baseRate: L.num(val("baseRate")) || L.num(val("totalFee")),
      discount: L.num(val("discount")), totalFee: L.num(val("totalFee")),
      govtCost: L.num(val("govtCost")), advancePaid: L.num(val("advancePaid")),
      partnerPaid: L.num(existing?.partnerPaid),
      fileRecovery: { date: fileDate, receivedBy: val("fileReceivedBy"), remarks: val("fileRemarks") },
      cardDelivery: { date: cardDate, balanceSettled: val("cardBalanceSettled"), remarks: val("cardRemarks") },
    });
    if (!Array.isArray(rec.statusHistory)) rec.statusHistory = [];
    if (L.isCompletedStatus(tn.file) && !rec.fileRecovery.date) rec.fileRecovery.date = L.todayISO();
    const by = store.user?.profile?.name || "";
    if (existing) L.logTrackingDiff(rec, L.tracking(existing), L.tracking(rec), by);
    else L.logStatus(rec, rec.docsMode === "pic_only" ? "File created — Pic Received (pic only)" : "File created — physical file received", by);

    const nowDone = L.isCompleted(rec) && !(existing && L.isCompleted(existing));
    const due = L.payment(rec).due;
    if (nowDone && due > 0 && !(await confirmBox({
      title: "Balance still due",
      text: `<b>${L.fmtRs(due)}</b> is still unpaid on ${esc(rec.fileId)}. Mark as delivered anyway?`,
      okLabel: "Deliver anyway",
    }))) return;

    btn.disabled = true;
    try {
      if (rec.hasDealer) rec.dealerId = await ensureDealer({ name: rec.dealerName, mobile: rec.dealerMobile, city: rec.dealerCity });
      const { events } = await saveRecord(rec, { isNew: !existing });
      m.close();
      toast(existing ? `Saved ${rec.fileId}` : `Created ${rec.fileId}`);
      if (!existing) openRecordDrawer(rec.id);
      notifyEvents(events, rec.id);
    } catch (e) {
      console.error(e);
      toast("Could not save: " + (e.message || e), true);
      btn.disabled = false;
    }
  };
}
