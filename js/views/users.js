import { store, ROLES, createStaff, updateUser } from "../store.js";
import { esc, icon, openModal, toast, busy, confirmBox } from "../ui.js";
import { S } from "./common.js";

export const title = "Users & access";

export function render(el) {
  const users = [...S().users].sort((a, b) => String(a.role).localeCompare(String(b.role)) || String(a.name).localeCompare(String(b.name)));
  const me = store.user.uid;
  const roleBadge = (r) => `<span class="badge ${r === "admin" ? "b-violet" : r === "officer" ? "b-blue" : r === "dealer" ? "b-brand" : "b-gray"}">${esc(ROLES[r]?.label || (r === "dealer" ? "Dealer portal" : r))}</span>`;

  el.innerHTML = `
    <div class="grid g3" style="margin-bottom:16px">${Object.entries(ROLES).map(([k, r]) => `<div class="stat"><div class="label">${roleBadge(k)}</div><div class="foot" style="margin-top:8px">${esc(r.desc)}</div></div>`).join("")}</div>
    <div class="card"><div class="card-h"><h3>Accounts</h3><span class="spacer"></span><button class="btn btn-primary" data-add>${icon("plus")} Add staff member</button></div>
      <div class="card-b flush"><div class="table-wrap"><table class="t"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>
      ${users.map((u) => `<tr><td class="cell-main">${esc(u.name || "")}${u.id === me ? ' <span class="faint">(you)</span>' : ""}</td><td>${esc(u.email || "")}</td>
        <td>${u.role === "dealer" || u.id === me ? roleBadge(u.role) : `<select class="input" data-role="${esc(u.id)}" style="height:32px;width:140px">${Object.entries(ROLES).map(([k, r]) => `<option value="${k}" ${k === u.role ? "selected" : ""}>${r.label}</option>`).join("")}</select>`}</td>
        <td>${u.active === false ? '<span class="badge b-red">Disabled</span>' : '<span class="badge b-green">Active</span>'}</td>
        <td class="right">${u.id === me ? "" : `<button class="btn btn-sm" data-toggle="${esc(u.id)}">${u.active === false ? "Enable" : "Disable"}</button>`}</td></tr>`).join("")}
      </tbody></table></div></div></div>
    <p class="hint">Dealer portal logins are created from each dealer's page (Dealers → dealer → Portal login). To remove someone completely, disable them here.</p>`;

  el.querySelectorAll("[data-role]").forEach((s) => (s.onchange = async () => {
    const u = users.find((x) => x.id === s.dataset.role);
    await updateUser({ ...u, role: s.value }); toast(`${u.name} is now ${ROLES[s.value].label}`);
  }));
  el.querySelectorAll("[data-toggle]").forEach((b) => (b.onclick = async () => {
    const u = users.find((x) => x.id === b.dataset.toggle);
    const enable = u.active === false;
    if (!enable && !(await confirmBox({ title: `Disable ${esc(u.name)}?`, text: "They will be signed out and blocked immediately.", danger: true, okLabel: "Disable" }))) return;
    await updateUser({ ...u, active: enable }); toast(enable ? "Enabled" : "Disabled");
  }));
  el.querySelector("[data-add]").onclick = () => {
    const m = openModal({
      title: "Add staff member",
      body: `<form class="stack" data-f>
        <label class="field"><span>Name</span><input class="input" name="name" required></label>
        <label class="field"><span>Email (their login)</span><input class="input" type="email" name="email" required></label>
        <label class="field"><span>Temporary password (min 8)</span><input class="input" name="password" minlength="8" value="${Math.random().toString(36).slice(2, 10)}"></label>
        <label class="field"><span>Role</span><select class="input" name="role">${Object.entries(ROLES).map(([k, r]) => `<option value="${k}" ${k === "dataentry" ? "selected" : ""}>${r.label} — ${r.desc}</option>`).join("")}</select></label></form>`,
      footer: `<button class="btn" data-close>Cancel</button><button class="btn btn-primary" data-save>Create account</button>`,
    });
    m.el.querySelector("[data-save]").onclick = async (e) => {
      const f = m.el.querySelector("[data-f]");
      if (!f.name.value.trim() || !f.email.value.trim() || f.password.value.length < 8) return toast("Fill all fields (password 8+ characters)", true);
      try {
        await busy(e.currentTarget, () => createStaff({ name: f.name.value.trim(), email: f.email.value.trim(), password: f.password.value, role: f.role.value }));
        m.close();
        openModal({ title: "Account created", body: `<p>Give these login details to <b>${esc(f.name.value)}</b>:</p><pre class="section" style="white-space:pre-wrap;font-size:13px">Website: ${esc(location.href.split("#")[0])}\nEmail: ${esc(f.email.value)}\nPassword: ${esc(f.password.value)}</pre><p class="hint">Ask them to use "Forgot password?" on the login page to set their own password.</p>`, footer: `<button class="btn" data-close>Done</button>` });
      } catch (err) { toast(err.code === "auth/email-already-in-use" ? "That email already has an account" : err.message || String(err), true); }
    };
  };
}
