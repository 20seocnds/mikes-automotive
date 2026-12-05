# Mike's Automotive

Car inventory and monthly financials for a small used-car side business.

- Static site (`index.html`, `app.js`) hosted on Netlify — no build step.
- Data in Supabase: tables `cars`, `expenses`, `photos`; photos in the private `car-photos` storage bucket.
- Sign-in is a 6-digit PIN: it is the password of one Supabase Auth user. The email goes in `CONFIG.loginEmail` in `app.js`. Sign-ups are turned off in Supabase.
- VIN lookup uses NHTSA vPIC (free). The camera button reads the VIN barcode on the door sticker (ZXing, in `vendor/`).
- `.github/workflows/keep-alive.yml` pings Supabase daily so the free project doesn't pause.
