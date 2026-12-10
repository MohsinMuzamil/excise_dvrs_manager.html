import * as L from "../logic.js";
import { can, savePriceList } from "../store.js";
import { esc, icon, toast, busy } from "../ui.js";
import { S } from "./common.js";

export const title = "Price list";

export function render(el) {
  const items = S().priceList.map((p) => ({ ...p }));
  const editable = can("admin");
  el.innerHTML = `
    <div class="alert blue" style="margin-bottom:14px">Client rate = Govt charges + Service charge. Dealer rate = Govt charges only (no service charge). Actual cost is what you pay Excise / the partner.</div>
    <div class="card"><div class="card-b flush"><div class="table-wrap"><table class="t"><thead><tr>
      <th>Category</th><th class="num">Actual cost</th><th class="num">Govt charges</th><th class="num">Service</th><th class="num">Client rate</th><th class="num">Dealer rate</th>${editable ? "<th></th>" : ""}</tr></thead>
      <tbody data-body>${items.map((p, i) => `<tr data-i="${i}">
        <td>${editable ? `<input class="input" data-k="label" value="${esc(p.label)}">` : esc(p.label)}</td>
        ${["actualCost", "govtCharges", "serviceCharges"].map((k) => `<td class="num">${editable ? `<input class="input" type="number" min="0" data-k="${k}" value="${esc(p[k])}" style="width:110px;text-align:right">` : L.fmtRs(p[k])}</td>`).join("")}
        <td class="num" data-client>${L.fmtRs(L.num(p.govtCharges) + L.num(p.serviceCharges))}</td><td class="num">${L.fmtRs(p.govtCharges)}</td>
        ${editable ? `<td><button class="btn btn-sm btn-ghost" data-rm="${i}">${icon("trash")}</button></td>` : ""}</tr>`).join("")}</tbody></table></div></div>
      ${editable ? `<div class="card-b row" style="border-top:1px solid var(--border)"><button class="btn" data-add>${icon("plus")} Add category</button><span class="spacer"></span><button class="btn btn-primary" data-save>Save price list</button></div>` : ""}</div>
    <p class="hint">E-bike motor-watt rates (under / above 2000W) are in Settings.</p>`;
  if (!editable) return;
  const body = el.querySelector("[data-body]");
  body.oninput = (e) => {
    const tr = e.target.closest("tr"); const i = Number(tr.dataset.i); const k = e.target.dataset.k;
    items[i][k] = k === "label" ? e.target.value : L.num(e.target.value);
  };
  body.onclick = (e) => { const b = e.target.closest("[data-rm]"); if (b) { items.splice(Number(b.dataset.rm), 1); savePriceList(items); } };
  el.querySelector("[data-add]").onclick = () => savePriceList([...items, { id: L.uid("cat"), label: "New category", actualCost: 0, govtCharges: 0, serviceCharges: 500 }]);
  el.querySelector("[data-save]").onclick = async (e) => {
    if (items.some((p) => !String(p.label).trim())) return toast("Every category needs a name", true);
    await busy(e.currentTarget, () => savePriceList(items)); toast("Price list saved");
  };
}
