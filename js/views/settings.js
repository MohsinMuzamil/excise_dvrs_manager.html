import * as L from "../logic.js";
import { EVENTS } from "../events.js";
import { saveSettings } from "../store.js";
import { esc, toast, busy } from "../ui.js";
import { S } from "./common.js";

export const title = "Settings";

export function render(el) {
  const s = S().settings;
  const tpl = s.waTemplates || {};
  const f = (name, label, type = "text", extra = "") =>
    `<label class="field"><span>${label}</span><input class="input" type="${type}" name="${name}" value="${esc(s[name] ?? "")}" ${extra}></label>`;

  el.innerHTML = `<form data-f style="max-width:920px">
    <div class="card"><div class="card-h"><h3>Agency</h3></div><div class="card-b grid g2">
      ${f("agencyTitle", "Agency title")}${f("providerName", "Owner / provider name")}
      ${f("contact", "Contact number")}${f("region", "Region / city")}
      <label class="field"><span>Urdu name</span><input class="input urdu" name="urduName" value="${esc(s.urduName || "")}"></label>
    </div></div>

    <div class="card" style="margin-top:16px"><div class="card-h"><h3>Partner & workflow</h3></div><div class="card-b grid g2">
      ${f("partnerName", "Partner (DVR system owner) name")}${f("partnerMobile", "Partner mobile")}
      <label class="field"><span>Govt fee counts as owed to partner</span><select class="input" name="partnerOwedTrigger">
        <option value="on_handover" ${s.partnerOwedTrigger !== "on_receive" ? "selected" : ""}>When file is sent to partner</option>
        <option value="on_receive" ${s.partnerOwedTrigger === "on_receive" ? "selected" : ""}>As soon as file is received</option></select></label>
      ${f("stuckDaysThreshold", "Mark file as stuck after (days)", "number", 'min="0"')}
      ${f("rateUnder2000W", "E-bike rate under 2000W (client)", "number", 'min="0"')}${f("rateAbove2000W", "E-bike rate 2000W & above (client)", "number", 'min="0"')}${f("choiceNoCostDefault", "Choice number govt cost (default)", "number", 'min="0"')}
      ${f("privacyPin", "PIN to show money figures (blank = no PIN)", "password", 'inputmode="numeric" autocomplete="new-password"')}
      ${f("portalBaseUrl", "Customer tracking page address (optional)", "url", 'placeholder="https://yourname.github.io/excise-dvrs/track.html"')}
    </div></div>

    <div class="card" style="margin-top:16px"><div class="card-h"><h3>WhatsApp</h3></div><div class="card-b">
      <label class="check"><input type="checkbox" name="waAuto" disabled> <b>Send dealer updates automatically</b> (not available in the free Supabase setup — one-tap WhatsApp is used)</label>
      <p class="hint">Off = staff get a one-tap WhatsApp button at each stage. On = messages go out by themselves.</p>
      <div class="grid g2" style="margin-top:14px">
        ${Object.entries(EVENTS).map(([k, ev]) => `<label class="field"><span>${ev.group}: ${esc(ev.label)}</span><textarea class="input" rows="5" name="tpl_${k}">${esc(tpl[k] || ev.tpl)}</textarea></label>`).join("")}
        <label class="field"><span>Customer: status + tracking link</span><textarea class="input" rows="5" name="waTemplateClient">${esc(s.waTemplateClient || L.DEFAULT_SETTINGS.waTemplateClient)}</textarea></label>
        <label class="field"><span>Dealer: ready-for-pickup list (several files)</span><textarea class="input" rows="5" name="waTemplatePickup">${esc(s.waTemplatePickup || L.DEFAULT_SETTINGS.waTemplatePickup)}</textarea></label>
      </div>
      <p class="hint">Placeholders: {dealer} {owner} {fileId} {vehicle} {due} {date} {agency} {contact} · customer message also {trackLink} {status} · lists use {fileList}.
      In automatic mode, Meta must approve each template — keep the wording the same as what you submit to Meta.</p>
    </div></div>
    <div class="row" style="margin-top:16px"><span class="spacer"></span><button class="btn btn-primary">Save settings</button></div>
  </form>`;

  const form = el.querySelector("[data-f]");
  form.onsubmit = async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(form).entries());
    const next = { ...s };
    Object.entries(d).forEach(([k, v]) => { if (!k.startsWith("tpl_")) next[k] = v; });
    ["stuckDaysThreshold", "rateUnder2000W", "rateAbove2000W", "choiceNoCostDefault"].forEach((k) => (next[k] = L.num(next[k])));
    next.waAuto = form.waAuto.checked;
    next.waTemplates = Object.fromEntries(Object.keys(EVENTS).map((k) => [k, d[`tpl_${k}`]]));
    await busy(form.querySelector("button"), () => saveSettings(next));
    toast("Settings saved");
  };
}
