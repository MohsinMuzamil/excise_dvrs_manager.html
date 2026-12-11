// Weekly backup, run by .github/workflows/weekly-backup.yml (GitHub Actions).
// Signs in to Supabase as the "backup" staff account, downloads every table,
// and writes ONE password-protected file to backup-out/. The file opens in the
// app: Data & backup → Import → choose the file → type the backup password.
//
// Needs these repository secrets (Settings → Secrets and variables → Actions):
//   BACKUP_EMAIL, BACKUP_PASSWORD  — login of a staff account with role Officer
//   BACKUP_PASSPHRASE              — the password that locks the backup file
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { encryptBackup } from "../../js/backup-crypto.js";

const need = (k) => { const v = process.env[k]; if (!v) { console.error(`Missing secret ${k}. Add it under Settings → Secrets and variables → Actions.`); process.exit(1); } return v; };
const email = need("BACKUP_EMAIL"), password = need("BACKUP_PASSWORD"), passphrase = need("BACKUP_PASSPHRASE");
if (passphrase.length < 10) { console.error("BACKUP_PASSPHRASE must be at least 10 characters."); process.exit(1); }

// Project URL + publishable key come from the app's own config file.
const cfg = await readFile(new URL("../../js/config.js", import.meta.url), "utf8");
const url = cfg.match(/url:\s*"([^"]+)"/)?.[1], key = cfg.match(/key:\s*"([^"]+)"/)?.[1];
if (!url || !key) { console.error("Could not read the Supabase url/key from js/config.js"); process.exit(1); }

const login = await fetch(`${url}/auth/v1/token?grant_type=password`, {
  method: "POST", headers: { apikey: key, "Content-Type": "application/json" }, body: JSON.stringify({ email, password }),
});
const session = await login.json();
if (!login.ok || !session.access_token) { console.error("Backup login failed:", session.error_description || session.msg || login.status); process.exit(1); }
const headers = { apikey: key, Authorization: `Bearer ${session.access_token}` };

async function table(name) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const res = await fetch(`${url}/rest/v1/${name}?select=*&order=id`, { headers: { ...headers, Range: `${from}-${from + 999}`, "Range-Unit": "items" } });
    if (!res.ok) throw new Error(`${name}: ${res.status} ${await res.text()}`);
    const page = await res.json();
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}
const objects = async (name) => (await table(name)).map((r) => ({ ...r.data, id: r.id }));

const config = await objects("config");
const settings = config.find((c) => c.id === "settings") || {};
const data = {
  exportedAt: new Date().toISOString(), version: "5", source: "weekly-github-backup",
  settings, priceList: config.find((c) => c.id === "priceList")?.items || [],
  dealers: await objects("dealers"),
  dealerPayments: await objects("dealer_payments"),
  partnerPayments: await objects("partner_payments"),
  messageHistory: await objects("message_history"),
  dealerBills: await objects("dealer_bills"),
  movements: await objects("movements"),
  records: await objects("records"),
};
if (!data.records.length) console.warn("Warning: 0 files found. Is the backup account an Officer or Admin and enabled?");

const counts = { files: data.records.length, dealers: data.dealers.length, dealerPayments: data.dealerPayments.length, partnerPayments: data.partnerPayments.length };
const box = await encryptBackup(data, passphrase, { createdAt: data.exportedAt, counts });
const day = data.exportedAt.slice(0, 10);
await mkdir("backup-out", { recursive: true });
const file = `backup-out/Excise_DVRS_Backup_${day}.encrypted.json`;
await writeFile(file, JSON.stringify(box));
await writeFile("backup-out/summary.txt", `Excise DVRS weekly backup — ${day}\n${counts.files} files, ${counts.dealers} dealers, ${counts.dealerPayments} dealer payments, ${counts.partnerPayments} partner payments.\n\nTo restore: open the system → Data & backup → Import → choose the attached file → type the backup password.\n`);
console.log(`Backup written: ${file}`, counts);
