# Excise DVR Services — v5

Office system for vehicle registration (DVR) files: intake → partner → Excise → collection → delivery, plus smart cards, number plates, dealer accounts, partner khata, earnings, WhatsApp updates, a **view-only Dealer Portal** and a **customer tracking page**.

Plain HTML + CSS + JavaScript (no build step) → hosted free on **GitHub Pages**, data in **Supabase** (Authentication + Postgres, free plan).

| Page | Who | Address |
|---|---|---|
| Office system | Staff (Admin / Officer / Data entry) | `https://<you>.github.io/<repo>/` |
| Dealer Portal (view-only) | Dealers with a login | `…/dealer.html` |
| Customer tracking | Anyone with a file's private link | `…/track.html?t=…` |

Try everything without Supabase: open `index.html?demo=1` (data stays in your browser). `dealer.html?demo=1` and `track.html?demo=1&t=…` work the same way.

---

## 1. Supabase setup (free, no card, ~10 minutes)

Project URL and publishable key are already in `js/config.js`. Check they match **Project Settings → API Keys** in your dashboard.

1. **SQL Editor → New query** → paste the whole of `supabase/schema.sql` → **Run**. It should end with *Success*.
   (It replaces any tables from earlier attempts — only run it before importing real data. Safe to re-run while empty.)
2. **Authentication → Sign In / Providers → Email**: keep it enabled and turn **OFF "Confirm email"** (staff and dealers are created by the Admin with a password).
3. **Authentication → URL Configuration**: set **Site URL** to `https://<you>.github.io/<repo>/` and add the same address under **Redirect URLs** (needed for the "Forgot password" email).
4. **Database → Publications → supabase_realtime**: the schema adds the tables for you; just confirm they are listed (this is what makes screens update live).

## 2. Put the site on GitHub Pages

1. Create a GitHub repository (e.g. `excise-dvrs`).
2. Upload **everything in this folder** (keep the folder structure). Do **not** upload any backup `.json` with client data — a Pages repo is public.
3. Repository **Settings → Pages** → *Deploy from a branch* → `main` / `/ (root)` → Save.
4. After ~1 minute the site is live at `https://<you>.github.io/excise-dvrs/`.

## 3. First login & moving the old data

1. Open the site. Because no admin exists yet, it shows **First-time setup** → create the owner's Admin account.
2. In the **old system**, click **Backup JSON** (do this in the browser where the old system has the latest data).
3. In the new system: **Data & backup → Import data** → choose that file → **Import now**.
   Files, dealers, payments, price list and settings come across. Old stages never trigger WhatsApp messages.
4. **Users & access** → add staff accounts and pick their role:
   - **Admin** — everything, incl. users, settings, deleting
   - **Officer** — files, dealers, payments, partner khata, reports
   - **Data entry** — add & update files only (no money figures)
5. **Settings** → check agency details, partner, PIN for hiding money, WhatsApp texts.
   Set *Customer tracking page address* to `https://<you>.github.io/excise-dvrs/track.html`.

## 4. Dealer Portal logins

**Dealers → open a dealer → Portal login** → enter the dealer's email + a temporary password → send them the details shown.
Dealers can only **view**: their files, smart cards, plate numbers, pending/ready/completed lists, the update history, and **Payments & balance** (balance due, advance credit, and the payments you recorded from them). They never see costs, profit or other dealers, and cannot change, submit or download anything — this is enforced by the database security rules, not just hidden on screen. To block a dealer: **Users & access → Disable**.

**Change a dealer's login email (or password):** **Dealers → open the dealer → Portal login → Change email / password** → type the new email (password is optional; leave it blank to keep the old one) → **Save changes**. The old email stops working immediately.
*One-time setup for this feature on an existing database:* **SQL Editor → New query** → paste `supabase/update-change-login.sql` → **Run**. It only adds one function and does not touch your data. (New installs get it from `schema.sql` automatically.)

## 5. Daily work — where things are

| Section | What it's for |
|---|---|
| **Dashboard** | Today at a glance: pipeline, stuck files, ready for pickup, balances |
| **Files** | All records with status tabs, search (name, CNIC, mobile, engine, chassis, plate), CSV |
| **Collection & receiving** | *To collect from Excise · Received from Excise · To send to dealers · Delivered to dealers · Pending collections* — tick files, one click updates them all |
| **Movement log** | Record any batch movement (files/cards/plates in or out), scanner-friendly search, signed print sheet, full history |
| **Plate numbers** | *Waiting for plate number* vs *Plate assigned* — type numbers in the list, save, they move across automatically |
| **WhatsApp** | Ready-for-pickup lists per dealer, stage messages not yet sent, **daily dealer reports**, full message log |
| **Dealers** | Each dealer's **status summary** (total, pending, received from Excise, ready, delivered, plate waiting/assigned, card statuses, today's updates), **Send Daily WhatsApp Report** with date / date-range, statement, payments |
| **Partner khata** | Govt fees owed to the partner, pay selected files (oldest first), advance credit, statement |
| **Cash book** | Day-by-day cash in, paid to partner, closing balance — matches the cash drawer. Set the opening cash once |
| **Earnings** | Billed, cash received, govt cost, profit by period / source, 6-month trend |
| **Check totals** | Files with wrong money figures: fee 0, govt cost 0, paid more than fee, loss, same file no. twice, EV priced from the cc list |
| **Print sheets** | Excise submission sheet, hand-to-partner list, dealer handover sheet |

Each file has a private **customer tracking link** (in the file's side panel) — send it on WhatsApp or print it on the receipt.

## 6. WhatsApp — one-tap now, automatic later

The system knows 7 dealer events:

| Files | Smart cards |
|---|---|
| File submitted · File received at office · File ready for collection · File collected | Card dispatched (post) · Card ready for collection · Card collected |

**One-tap mode (default, free):** when a change triggers an event, the app shows a ready message → *Open WhatsApp* → press send. Logged automatically.

**Automatic sending** is not part of this free version (it needs a paid server piece plus Meta message fees). One-tap mode covers all 7 events.

Daily dealer reports always open for review first (you asked to check them before sending).

## 7. Good to know

- **Internet is required.** Unlike the old Firebase build there is no offline cache: if the connection drops, reload once it is back. Changes are saved the moment you press save.
- **Free plan pauses after 7 days with no activity.** Normal daily office use keeps it awake. If it ever pauses, press *Restore* in the Supabase dashboard (data is kept).
- **Forgot password:** the emailed link brings the person back to the site, which then asks for a new password.
- **Backups:** set up the weekly email backup below, and/or use *Data & backup → Download full backup*. The free plan has no backups you can download. The Dashboard reminds the Admin if no backup was downloaded for 7 days.
- **Make a user Admin by hand** (e.g. recovery): create the user under Authentication → Users, then run in SQL Editor:
  `insert into profiles (id,name,email,role) select id,'Owner',email,'admin' from auth.users where email='you@example.com';`

## 7a. Weekly automatic backup (free, by email)

Every Sunday night GitHub downloads all your data, locks it with a password, and emails it to you. It also keeps a copy on GitHub for 90 days. Nobody can open the file without the password, even though the repo is public.

1. **Make a backup login:** *Users & access → Add staff member* → name `Backup`, an email such as `backup@yourdomain.com`, a long password, role **Officer**.
2. **Gmail app password** (for sending the email): on the Gmail account that will send it, turn on 2-Step Verification → open <https://myaccount.google.com/apppasswords> → create one called "DVRS backup" → copy the 16 letters.
3. **Add 6 secrets in GitHub:** repo → *Settings → Secrets and variables → Actions → New repository secret*:

   | Name | Value |
   |---|---|
   | `BACKUP_EMAIL` | the backup login email from step 1 |
   | `BACKUP_PASSWORD` | its password |
   | `BACKUP_PASSPHRASE` | a NEW password (10+ characters) that locks the backup file. **Write it down — without it the backups can't be opened** |
   | `MAIL_USERNAME` | the Gmail address that sends the email |
   | `MAIL_PASSWORD` | the 16-letter app password from step 2 |
   | `MAIL_TO` | where to send it (can be the same Gmail) |

4. **Test it now:** repo → *Actions → Weekly backup → Run workflow*. After about a minute you get the email with `Excise_DVRS_Backup_<date>.encrypted.json` attached.
5. In the app: *Data & backup* → tick **"Weekly email backup is set up"** (hides the reminder).

**To restore:** *Data & backup → Import* → choose the `.encrypted.json` file → type the backup password → *Import now*.
GitHub pauses scheduled jobs in public repos after 60 days with no commits — it emails you first; click *Enable workflow* in the Actions tab to resume.

## 7b. Android app

The app opens with the **dealer login**; **Office staff / Admin login** is the button at the bottom. Everything comes from the live website, so every update you push shows up in the app automatically — no new APK needed.

**Option A — install from Chrome (instant, no APK):** on the phone open `https://<you>.github.io/<repo>/dealer.html` in Chrome → ⋮ menu → **Add to Home screen / Install app**.

**Option B — real APK file (to share on WhatsApp):**
1. Repo → **Actions → Build Android app → Run workflow** (it also runs by itself when `android-app/` changes). Takes ~5 minutes.
2. Open the finished run → **Artifacts → Excise-DVR-app** → download → unzip → `Excise-DVR-<number>.apk`.
3. Send the APK to the phone → tap it → allow **Install unknown apps** → Install. Newer builds install over the old one as an update.

Notes: if you rename the repo, change the address in `android-app/capacitor.config.json` (`server.url`) and `android-app/www/index.html`. Printing and downloading backup/CSV files work best from Chrome on a computer. The APK is signed with `android-app/keystore/app-debug.keystore` (fine for your own staff and dealers; for the Play Store you'd need your own private key).

## 8. Files

```
index.html          office system
dealer.html         dealer portal (view-only)
track.html          customer tracking page
css/                styles.css (app), portal.css (portal + tracking)
js/config.js        Supabase URL + publishable key, ?demo=1 switch
js/backend-supabase.js   Supabase data layer (demo version: backend-demo.js)
js/store.js         app state + every write action
js/logic.js         business rules (statuses, balances, partner khata, rates)
js/events.js        WhatsApp events + dealer-portal data
js/views/*.js       one file per section (cashbook.js, checks.js, …)
js/backup-crypto.js password lock for backup files
.github/workflows/weekly-backup.yml + .github/backup/backup.mjs   weekly email backup
manifest.webmanifest + assets/icon-*.png   "Install app" on phones
android-app/ + .github/workflows/android-apk.yml   Android APK (built by GitHub)
supabase/schema.sql tables + security rules (run once)
supabase/update-change-login.sql  adds "change login email" to an existing database (run once)
```

## 9. Data model (Postgres)

`records` (files) · `dealers` · `dealer_payments` · `partner_payments` · `dealer_bills` · `movements` · `message_history` · `config` (settings, price list) · `profiles` (role, active, dealer_id) · `dealer_view` (cleaned copy per dealer file for the portal) · `tracking` (public copy per file, readable only through `get_tracking(token)`).
