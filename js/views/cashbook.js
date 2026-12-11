// Daily cash book: money in, money paid to the partner, and the closing
// balance for each day, so the office can match the cash drawer.
import * as L from "../logic.js";
import { can, saveSettings } from "../store.js";
import { esc, icon, openModal, toast, printHtml, busy, download } from "../ui.js";
import { S, docHead } from "./common.js";

export const title = "Cash book";

function monthStart() { const d = new Date(); d.setDate(1); return L.localIso(d); }

export function render(el, params) {
  const { records, dealerPayments, partnerPayments, settings } = S();
  const from = params.get("from") ?? monthStart(), to = params.get("to") ?? L.todayISO();
  const opening = settings.cashOpening || {};
  const book = L.cashBook(L.cashEntries(records, dealerPayments, partnerPayments), from, to, opening);
  const quick = [["Today", L.todayISO(), L.todayISO()], ["This month", monthStart(), L.todayISO()], ["All", "", ""]];

  el.innerHTML = `
    <div class="row wrap" style="margin-bottom:14px">
      ${quick.map(([l, a, b]) => `<a class="tab ${a === from && b === to ? "active" : ""}" href="#/cashbook?from=${a}&to=${b}">${l}</a>`).join("")}
      <span class="spacer"></span>
      <input class="input" type="date" data-from value="${from}" style="width:150px"><span class="faint">to</span><input class="input" type="date" data-to value="${to}" style="width:150px">
      <button class="btn" data-print>${icon("print")} Print</button><button class="btn" data-csv>CSV</button>
    </div>
    ${opening.date ? "" : `<div class="alert amber" style="margin-bottom:14px">${icon("alert")}<span>Set the <b>opening cash</b> (what was in the drawer on the day you start) so the balance matches your drawer.${can("admin") ? ` <a href="#" data-open-set>Set opening cash</a>` : " Ask the Admin to set it."}</span></div>`}
    <div class="grid g4">
      <div class="stat"><div class="label">Opening balance</div><div class="value">${L.fmtRs(book.startBalance)}</div><div class="foot">${opening.date ? `Counting from ${L.fmtDate(opening.date)} (${L.fmtRs(opening.amount)})` : "No opening cash set"}${can("admin") ? ` · <a href="#" data-open-set>change</a>` : ""}</div></div>
      <div class="stat"><div class="label">Cash in</div><div class="value" style="color:var(--green)">${L.fmtRs(book.totalIn)}</div><div class="foot">Advances, dealer payments, handover</div></div>
      <div class="stat"><div class="label">Paid to partner</div><div class="value" style="color:var(--red)">${L.fmtRs(book.totalOut)}</div><div class="foot">Govt fees paid out</div></div>
      <div class="stat"><div class="label">Closing balance</div><div class="value">${L.fmtRs(book.endBalance)}</div><div class="foot">Should match the cash in hand</div></div>
    </div>
    <div class="card" style="margin-top:16px"><div class="card-h"><h3>Day by day</h3><span class="spacer"></span><span class="faint" style="font-size:12.5px">Click a day to see each entry</span></div>
      <div class="card-b flush">${book.days.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Date</th><th class="num">Opening</th><th class="num">Cash in</th><th class="num">Paid out</th><th class="num">Closing</th><th class="num">Entries</th></tr></thead><tbody>
      ${book.days.slice().reverse().map((d) => `<tr class="click" data-day="${esc(d.date)}"><td class="cell-main">${L.fmtDate(d.date)}</td><td class="num">${L.fmtRs(d.open)}</td>
        <td class="num" style="color:var(--green)">${d.in ? L.fmtRs(d.in) : "—"}</td><td class="num" style="color:var(--red)">${d.out ? L.fmtRs(d.out) : "—"}</td><td class="num"><b>${L.fmtRs(d.close)}</b></td><td class="num">${d.items.length}</td></tr>`).join("")}
      </tbody></table></div>` : `<div class="empty"><b>No cash entries in this period</b></div>`}</div></div>
    <p class="hint">Cash in = advance taken when a file is received + dealer payments + balance collected at handover. Paid out = payments recorded in Partner khata. Govt fees you pay yourself for self-submitted files are not included.</p>`;

  const go = () => { location.hash = `#/cashbook?from=${el.querySelector("[data-from]").value}&to=${el.querySelector("[data-to]").value}`; };
  el.querySelector("[data-from]").onchange = go;
  el.querySelector("[data-to]").onchange = go;
  el.querySelectorAll("[data-open-set]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); openingModal(settings); }));
  el.querySelectorAll("[data-day]").forEach((tr) => (tr.onclick = () => dayModal(book.days.find((d) => d.date === tr.dataset.day))));
  el.querySelector("[data-print]").onclick = () => printBook(book, from, to);
  el.querySelector("[data-csv]").onclick = () => {
    const rows = [["Date", "Entry", "Cash in", "Paid out"]];
    book.days.forEach((d) => d.items.forEach((x) => rows.push([d.date, x.label, x.in || "", x.out || ""])));
    download(`cash_book_${from || "all"}_${to || ""}.csv`, "﻿" + L.toCsv(rows), "text/csv");
  };
}

function dayModal(d) {
  openModal({
    title: `Cash book — ${L.fmtDate(d.date)}`,
    body: `<dl class="kv" style="margin-bottom:12px"><dt>Opening</dt><dd>${L.fmtRs(d.open)}</dd><dt>Cash in</dt><dd style="color:var(--green)">${L.fmtRs(d.in)}</dd><dt>Paid out</dt><dd style="color:var(--red)">${L.fmtRs(d.out)}</dd><dt>Closing</dt><dd><b>${L.fmtRs(d.close)}</b></dd></dl>
      <table class="t"><thead><tr><th>Entry</th><th class="num">In</th><th class="num">Out</th></tr></thead><tbody>
      ${d.items.map((x) => `<tr><td>${esc(x.label)}</td><td class="num">${x.in ? L.fmtRs(x.in) : ""}</td><td class="num">${x.out ? L.fmtRs(x.out) : ""}</td></tr>`).join("")}</tbody></table>`,
    footer: `<button class="btn" data-close>Close</button>`,
  });
}

function openingModal(settings) {
  const o = settings.cashOpening || {};
  const m = openModal({
    title: "Opening cash",
    body: `<p class="muted" style="margin-top:0">Count the cash in the drawer at the start of a day and enter it here. The cash book counts from that day onwards.</p>
      <form class="grid g2" data-f><label class="field"><span>Date</span><input class="input" type="date" name="date" value="${esc(o.date || L.todayISO())}"></label>
      <label class="field"><span>Cash in drawer (Rs.)</span><input class="input" type="number" min="0" name="amount" value="${esc(o.amount ?? "")}"></label></form>`,
    footer: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-save>Save</button>`,
  });
  m.el.querySelector("[data-save]").onclick = async (e) => {
    const f = m.el.querySelector("[data-f]");
    if (!f.date.value) return toast("Pick a date", true);
    await busy(e.currentTarget, () => saveSettings({ ...settings, cashOpening: { date: f.date.value, amount: L.num(f.amount.value) } }));
    m.close(); toast("Opening cash saved");
  };
}

function printBook(book, from, to) {
  printHtml(`${docHead("Cash Book")}
    <p>Period: ${from ? L.fmtDate(from) : "start"} – ${to ? L.fmtDate(to) : "today"} · Opening ${L.fmtRs(book.startBalance)} · Closing <b>${L.fmtRs(book.endBalance)}</b></p>
    <table><thead><tr><th>Date</th><th>Entry</th><th>In</th><th>Out</th><th>Balance</th></tr></thead><tbody>
    ${book.days.map((d) => d.items.map((x, i) => `<tr><td>${i ? "" : L.fmtDate(d.date)}</td><td>${esc(x.label)}</td><td>${x.in ? L.fmtRs(x.in) : ""}</td><td>${x.out ? L.fmtRs(x.out) : ""}</td><td>${i === d.items.length - 1 ? `<b>${L.fmtRs(d.close)}</b>` : ""}</td></tr>`).join("")).join("")}
    </tbody><tfoot><tr><th colspan="2">Total</th><th>${L.fmtRs(book.totalIn)}</th><th>${L.fmtRs(book.totalOut)}</th><th>${L.fmtRs(book.endBalance)}</th></tr></tfoot></table>
    <div class="sign"><div>Counted by</div><div>Checked by</div></div>`);
}
