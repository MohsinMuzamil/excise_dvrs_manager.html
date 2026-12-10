// Supabase connection for this app.
// The URL and the *publishable* key are public by design (they ship in every
// browser). Access is protected by Supabase Auth + the Row Level Security
// policies in supabase/schema.sql.
// NEVER put a "secret" / "service_role" key in this file.
export const supabaseConfig = {
  url: "https://tkypxrfydqyhqyaxdhff.supabase.co",
  key: "sb_publishable_kJTEQAhAr6mXV5O-kTIcuw__LogsNey",
};

export const APP_NAME = "Excise DVR Services";
export const APP_VERSION = "5.1.0";

// Open the site with ?demo=1 to try it with sample data stored only in this
// browser (no Supabase, no login). Useful for testing and showing the client.
export const DEMO_MODE = new URLSearchParams(location.search).has("demo");
