COLLECTION ROUTE MANAGER - SUPABASE VERSION

Files:
- index.html
- style.css
- app.js

Setup:
1. Upload these three files to the same GitHub Pages repository folder, replacing the old files.
2. In Supabase, keep the shops table and the four RLS policies already created.
3. Supabase Authentication > URL Configuration:
   - Site URL: your published GitHub Pages URL
   - Add the same URL to Redirect URLs (include https:// and trailing /* if desired).
4. Authentication > Providers > Email:
   - For easiest testing, email confirmation may be disabled temporarily.
   - If confirmation is enabled, users must confirm their email before login.
5. Open the site and create/login with each user's own email/password.

The browser uses only the Supabase publishable key. Never add a secret/service_role key to these files.

Data safety:
- Shops are saved in Supabase, not only in browser localStorage.
- The app queries the signed-in user's records; RLS policies enforce ownership.
- Existing shops that were only in localStorage are not automatically migrated. Export/backup them before replacing the old version if they need to be retained.

Important:
- Supabase table columns expected: id, user_id, name, owner, phone, notes, lat, lng, status, created_at, updated_at.
- If sign-up confirmation is enabled, check email before first login.
