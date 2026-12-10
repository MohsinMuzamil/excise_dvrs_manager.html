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
Dealers can only **view**: their files, smart cards, plate numbers, pending/ready/completed lists and the update history. They never see costs, profit or other dealers, and cannot change, submit or download anything — this is enforced by the database security rules, not just hidden on screen. To block a dealer: **Users & access → Disable**.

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
| **Earnings** | Billed, collected, cost, profit by period / source, 6-month trend |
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
- **Backups:** use *Data & backup → Export* regularly; the free plan has no automatic backups you can download.
- **Make a user Admin by hand** (e.g. recovery): create the user under Authentication → Users, then run in SQL Editor:
  `insert into profiles (id,name,email,role) select id,'Owner',email,'admin' from auth.users where email='you@example.com';`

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
js/views/*.js       one file per section
supabase/schema.sql tables + security rules (run once)
```

## 9. Data model (Postgres)

`records` (files) · `dealers` · `dealer_payments` · `partner_payments` · `dealer_bills` · `movements` · `message_history` · `config` (settings, price list) · `profiles` (role, active, dealer_id) · `dealer_view` (cleaned copy per dealer file for the portal) · `tracking` (public copy per file, readable only through `get_tracking(token)`).
