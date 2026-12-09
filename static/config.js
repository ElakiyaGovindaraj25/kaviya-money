// Kaviya's Supabase project settings, used when the app runs without the Python API
// (for example on GitHub Pages). On Vercel the Python API reads SUPABASE_URL and
// SUPABASE_KEY from environment variables instead.
//
// Find both in Supabase → Project Settings → API:
//   SUPABASE_URL  → "Project URL"
//   SUPABASE_KEY  → the "publishable" / anon public key (never the service_role key)
window.APP_CONFIG = {
  SUPABASE_URL: "",
  SUPABASE_KEY: "",
};
