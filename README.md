# Vreymar Hardware, Web System

A web-based Point-of-Sale, Inventory Management and Online Ordering system with AI-assisted cost estimation for Vreymar Hardware (Bagumbong, Caloocan City). It's built from the MNTSDEV prototypes and the project documentation, and covers Sprints 1–9: accounts, POS, inventory, reports, deliveries, product browsing, cart/checkout, AI estimation and replacements.

## Run it

```bash
powershell -ExecutionPolicy Bypass -File serve.ps1
```

Then open http://localhost:8080. The site opens on the store (`home.html`), where anyone can browse and estimate without an account. **Sign in** is in the menu bar: customers go back to the store, staff go to the staff portal. Staff can also open `admin/` directly.

## Demo accounts

| Role | Name | Username | Can open |
|---|---|---|---|
| Customer | John Allain Valenton | `customer` | Store, cart, checkout, My Account |
| Admin | Vince Zuñiga | `admin` | Every staff module |
| Cashier | Mhenald Joseph Para-on | `cashier` | Dashboard, POS, Reports |
| Inventory Staff | Hilario Gonzales | `inventory` | Dashboard, Inventory, Orders & Deliveries, Reports |

No password is written in this repository, because Netlify and GitHub show its files to anyone. The team shares the live site's passwords in person.

- **A new database:** `supabase/seed.sql` gives these accounts random passwords. Set each one afterwards in the Supabase SQL editor, typing the password there and never saving it in a file:

  ```sql
  update users set password_hash = extensions.crypt('your new password', extensions.gen_salt('bf')) where username = 'admin';
  ```

- **The offline demo** (the site opened without a database connection) has practice passwords of its own: `offline-` and the username, for example `offline-admin`. They work only in the offline demo, never on the live site.

## Pages

**Storefront**
- `index.html`: entry point, opens the store (`home.html`)
- `404.html`: the page Netlify shows for an address that doesn't exist, with links back to the products and the home page
- `login.html`: sign in, create account, guest browsing, and Google and Facebook sign-in (their app IDs are in `assets/js/auth-config.js`)
- `home.html`: home page with the live estimate slip
- `products.html`: catalog with search, aisle, price and stock filters, sorting (including most bought) and live stock. The filters stay in the link, so Back, refresh or a shared link shows the same list.
- `product.html`: one product with photos, price, stock, delivery and pickup details, its measurements, items from the same aisle and items customers bought with it
- `estimate.html`: Estimate AI. Describe the project, give the area and budget, and add the plan and site details. Google Gemini reads the description (see "Estimate AI (Google Gemini)" below), and you get a priced bill of materials that you can edit and add to the cart in one click.
- `cart.html`: cart, delivery or free store pickup, promo codes (`VREYMAR10`, `NEWCUST20`, `FREESHIP`) and checkout. Checkout has a delivery calendar with time slots and fully booked days, plus Cash on Delivery, GCash QR or Maya QR with the payment's reference number (a screenshot is optional). Bulk orders of ₱50k+ have a 7-day lead time.
- `account.html`: order tracking, cancel or reorder, replacement requests (eligibility check, quotation, wait-or-refund choice), profile and password
- `about.html`: store info, Terms & Conditions (including what happens when an item is unavailable) and the Return & Replacement Policy

**Staff portal (`admin/`)**, with access based on role
- `index.html`: dashboard with KPIs, a 7-day sales chart, low stock, and upcoming deliveries
- `pos.html`: point of sale with SKU entry, discounts (including Senior/PWD), cash change, e-wallet reference, hold/recall and printable receipts, plus a transactions log and CSV export
- `inventory.html`: product and category management, product measurements for Estimate AI (with a **Missing measurements** filter), stock adjustments with an audit trail, a restock list, and a stock movement history
- `orders.html`: online order workflow (delivery or pickup) (pending → confirmed → preparing → out for delivery → delivered, or cancel with stock restored), a delivery schedule, and replacement handling: approve, stock check, Waiting for Stock, send when restocked, or refund
- `reports.html`: sales and inventory reports covering revenue trend, top products, categories, payment methods and channels, a restocking report, and slow movers
- `users.html`: staff account management (create, edit, reset password, deactivate) and a role permission matrix
- Every staff member can change their own password from the account menu at the top right (**Change password**).

## How it fits together

- `assets/js/store.js` is the single data layer. Products, users, orders, POS transactions, replacements and the stock log all live here, so a POS sale or an online order immediately changes the stock seen in the catalog, inventory and reports.
- `assets/js/estimator.js` is the estimation engine. It uses standard Philippine construction ratios (for example 12.5 CHB/sqm, about 11 tiles/sqm at 30×30, adhesive coverage) and prices every line from the live catalog. `Estimator.ask()` gets Google Gemini's reading of the project first, and `Estimator.generate()` builds the list from it.
- Data is stored in a **Supabase (PostgreSQL) database** when `assets/js/db-config.js` has the project URL and key (see "Database (Supabase)" below). Without it, the site runs as an offline demo that saves to the browser's `localStorage`; run `VH.seed(true)` in the browser console to reset that demo data.

## Database (Supabase)

The back end is Supabase: a hosted PostgreSQL database with an auto-generated REST API and server-side functions.

**Tables** (`supabase/schema.sql`): `categories`, `products`, `users`, `orders`, `transactions` (POS), `replacements`, `stock_log`.

**Server-side functions**
- `vh_login`: checks a username/email and password against the stored bcrypt hash
- `vh_create_user`, `vh_set_password`, `vh_change_password`: create accounts and change passwords, always hashing them
- `vh_adjust_stock`: changes stock in one locked step and writes the audit log, so two tills selling at the same time can't overwrite each other
- `vh_sold_counts`, `vh_also_bought`: best sellers and "bought together" items for the store pages. Guests and customers can't read sales, so these return totals only, never names, orders or amounts

The password hash column can't be read or written through the API at all.

**Security** (`supabase/security.sql`)
- **Sessions:** signing in (password, Google or Facebook) gives the browser a random session key. Every request sends it in the `x-vh-session` header. The database keeps only a SHA-256 hash of it. It expires after 12 hours (30 days with "Remember me"), and signing out deletes it.
- **Access rules (Row Level Security), checked by the database on every request:**

  | | Guest | Customer | Cashier | Inventory staff | Admin |
  |---|---|---|---|---|---|
  | Products, categories | read | read | read | read, change | read, change |
  | User accounts | none | own only | own only | own only | all |
  | Online orders | none | own: place, cancel while pending | read | read, process | all |
  | POS sales | none | none | read, record | read | all |
  | Replacement requests | none | own: file, switch to refund | read | read, process | all |
  | Stock history | none | none | read | read | read |

- **Rules the database enforces itself:** order prices must match the catalog and the totals must add up; stock is taken by the database when an order or POS sale is saved, and put back when an order is cancelled; a GCash/Maya reference number can be used on one order only; only an admin can change roles, account status or other people's passwords; Google and Facebook sign-ins are checked with Google/Facebook before an account is opened.
- Order and request numbers come from the database, so two customers never get the same one.

**Product measurements** (`supabase/update-products.sql`)
- Each product has a `specs` column with the measurements Estimate AI needs to turn a project into quantities:
  - **Sizes:** length, width, height, thickness, and diameter or nominal size
  - **Electrical:** wire size (mm²), current (A), power (W)
  - **Per unit:** weight, volume, area covered (tiles, paint, sheets, hollow blocks), length covered (sealant), pieces per box, pack or kg
  - an optional note
- Inventory staff enter them under **Products & stock → Add/Edit product → Measurements**, in the unit they're used to (ft, in, mm, kg, L…). The number and unit are saved as typed. The aisle's key measurements come first; the rest are under **More measurements**.
- The **Missing measurements** filter lists items that still lack their aisle's key measurements, and each one has a **to measure** tag that opens it at the first empty box.
- Customers see the measurements under **Specifications** on the product page.
- The database rejects anything else (`vh_specs_ok`): unknown measurements, wrong units, zero or negative numbers.
- The view `product_measurements` gives every value in one standard unit (mm, kg, L, sqm…) for Estimate AI and reports.
- `supabase/measurements.sql` fills in the starting measurements for the catalogue. Typical figures, such as paint coverage, are marked in each item's note, so staff can check them against the label.

**How the website uses it** (`assets/js/store.js`)
1. When a page opens, `VH.ready` loads the tables from Supabase. Pages wait for it before drawing.
2. Pages read from that loaded copy.
3. Every save sends only the rows and fields that changed, in order. If a save fails, a red message appears.
4. The login session, the cart and held POS sales stay on the device.
5. Staff pages (Dashboard, Orders, POS, Products & stock, Reports) check the database every 6 seconds while the tab is open (`VH.watch`). When another device changes an order, sale or stock, the page redraws by itself, and a new online order pops up a notice that opens it.

### Set up (once)
1. Create a free project at supabase.com. Choose the region Southeast Asia (Singapore).
2. Open **SQL Editor → New query**, paste all of `supabase/schema.sql`, and click **Run**.
3. Do the same with `supabase/seed.sql` to load the products, demo accounts and sample sales.
4. Do the same with `supabase/security.sql` to turn on sessions and the access rules.
5. Do the same with `supabase/update-products.sql` (product measurements, best sellers) and then `supabase/measurements.sql` (starting measurements).
6. Go to **Project Settings → API Keys** and copy the **Project URL** and the **publishable / anon** key into `assets/js/db-config.js`. Never use the `service_role` / secret key here.
7. Push to GitHub. Netlify publishes the repository to https://vreymar-hardware.netlify.app a minute or two later, and the live site now uses the database.

**To reset the data**, run `schema.sql`, `seed.sql`, `security.sql`, `update-products.sql` and `measurements.sql` again, in that order. This erases everything.

## Estimate AI (Google Gemini)

Estimate AI uses Google's Gemini model to read what the customer wants to build. The quantities and prices still come from our own formulas and the live catalog, so the AI never sets a price.

**How it works**
1. The customer describes the project (English or Taglish) and fills in the size, budget, site and scope.
2. The page sends the description and those answers to a Supabase Edge Function, `supabase/functions/estimate-ai/index.ts`. The project name, city, staff notes and plan file are never sent.
3. The function adds the live catalog (every product's SKU, unit, price and measurements) and asks Gemini for a plan in a fixed JSON format:
   - which of the 12 templates fits (restroom, room, kitchen, fence, roofing, floor tiling, painting, table, shelf, bench, cabinet, small woodwork), or **custom** when none does (a concrete pathway, a gate, rewiring...)
   - what the list should cover (plumbing, electrical, paint...)
   - the sizes the description gives ("3 by 4 meters" = 12 sqm; a roof over a 6 × 8 m house is about 73 sqm with the eaves and slope), or a typical size, said in the notes, when the customer gave none
   - the choices it asked for: the floor tile, the roofing sheet, and whether a room's walls are new or stay (a renovation leaves out the blocks and wall bars)
   - extra catalog items the customer asked for, each with a reason. More of something the template already lists comes as an "Extra:" quantity. For a custom project, this is the whole list, with the math in each reason.
4. The function checks the plan: only known templates, scope keys and SKUs, and whole quantities within limits.
5. The page builds the list. Templates use our construction formulas and each product's measurements (for example the coverage on a paint can). Parts the customer ticked are kept and the AI can only add to them; when the ticks are the page's own guess, the AI chooses and the notes say what it left out. AI items never repeat a template line (an "Extra:" quantity is added to that line instead) or add a second product for the same job (another toilet, another roofing sheet, more nails). Every line is priced from the catalog.
   A bedroom with its own bathroom ("master bedroom with a personal bathroom inside", "kwarto na may sariling banyo") has no single template, so whichever one the AI picks, the page builds two parts from the floor area: the room's list for the bedroom and the restroom's list for the bathroom (the size the description gives, or a typical 3 sqm). Its bathroom builds only its two inner walls.
6. The results show **How Estimate AI read your project**: a summary, what it assumed and tips.

**When the AI can't answer** (not set up, free limit reached, too slow, no internet), the page tries once more when it is busy, then uses the keyword rules, which still read sizes and piece counts from the description, and says so in the notes. The note names the cause: Google's servers are busy, too many estimates in a short time, or the free daily limit, with the time it resets (midnight Pacific time: 4:00 PM in the Philippines, 3:00 PM from March to early November). A job that fits none of the standard lists (a pathway, a few new lights, a water line) gets "try again in a minute" instead of a whole room's list. If the description isn't a building project, the customer is asked to describe one.

**The formulas** follow common Philippine rules of thumb, for example 12.5 hollow blocks plus about 0.9 bag of cement and 0.075 cu.m of sand per sqm of 4-inch wall laid and plastered on both faces (1.4 bags and 0.12 cu.m for a 6-inch fence), purlins every 60 cm, two wires in every electrical run, and an angle valve and hose for each fixture. They were checked on 47 sample projects, from a dining table to a bathroom, a fence and a roof.

**Why a server function:** the Gemini API key is a secret. It lives in Supabase, never in the website code. The function also refuses other websites, limits each visitor to 10 estimates a minute, and answers a repeated request from memory for 15 minutes.

**Set up (free)**
1. **Gemini key:** open https://aistudio.google.com/apikey, sign in with a Google account, and click **Create API key**. Keep it private. Don't turn on billing, so it stays on the free tier and can never cost money.
2. **Secret:** in the Supabase dashboard, open **Edge Functions → Secrets** and add `GEMINI_API_KEY` with your key as the value.
3. **Function:** open **Edge Functions → Deploy a new function → Via editor**. Name it `estimate-ai`, replace the sample code with the contents of `supabase/functions/estimate-ai/index.ts`, and click **Deploy function**. With the Supabase CLI instead, run `supabase functions deploy estimate-ai --no-verify-jwt`.
4. **JWT check off:** open the function's **Details** and turn off the JWT verification switch, then save. The site sends its publishable key, which isn't a JWT. The function checks the key itself.
5. **Check:** open `https://YOUR-PROJECT.supabase.co/functions/v1/estimate-ai` in a browser. It should show `"keySet":true`.

Optional secrets: `GEMINI_MODEL` (the models to try, in order, comma-separated; default `gemini-3.8-flash,gemini-3.5-flash-lite,gemini-3.6-flash`; when one is busy or over its free limit, the next one answers, and when one is slow, the next one is asked too and the first answer wins) and `ALLOWED_ORIGINS` (other website addresses allowed to use it, comma-separated).

**Privacy:** on the free tier, Google may use what is sent to improve its products, and people at Google may read it. So only the project description and form answers are sent, and the page asks customers to leave out names, addresses and phone numbers.

## Design system (Nov 2026 redesign)
- Look: "The shelf, catalogued". Every product sits on a tile in the colour of its material (concrete, steel, PVC blue, copper, clay, safety yellow, lumber, moss). Details are in `DESIGN.md`.
- Colour is OKLCH with alpha borders. There are light and dark themes: use the moon/sun button in the nav or the staff top bar. In dark, depth comes from lighter surfaces.
- Type: General Sans (Fontshare). Icons are one line family whose stroke follows the text weight.

## Adding real product photos
Photos are placeholders for now (the drawn artwork on each tile). To add one:
1. Save a photo of the item on a **white background** in `assets/img/products/`.
2. Map it in `assets/js/photos.js`, by SKU or by category:
   `window.VH_PHOTOS = { 'EL-005': 'assets/img/products/el-005.jpg', 'cat-9': 'assets/img/products/hollow-block.jpg' };`

The site blends photos with `mix-blend-mode: multiply`, so the white background takes on the tile colour.

## Sign in with Google and Facebook
The buttons on the login page work once you add two public IDs to `assets/js/auth-config.js`. Until then they say "isn't set up on this site yet". The site must be opened through `http://localhost:8080` (or your real domain), not by double-clicking the file.

**Google Client ID**
1. Go to https://console.cloud.google.com/ and create a project (for example "Vreymar Hardware").
2. **APIs & Services → OAuth consent screen:** choose *External*, fill in the app name and your email, and add yourself under *Test users*.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID → Web application.**
4. Under **Authorized JavaScript origins** add `http://localhost:8080`. Add your real domain later, when you deploy.
5. Copy the **Client ID** (it ends in `.apps.googleusercontent.com`) into `googleClientId`.

**Facebook App ID**
1. Go to https://developers.facebook.com/ → **My Apps → Create App**, and pick the use case *Authenticate and request data from users with Facebook Login*.
2. In **Facebook Login → Settings**, make sure *Login with the JavaScript SDK* is on and add `http://localhost:8080/` to the allowed domains. Facebook allows `localhost` while the app is in development mode.
3. **App settings → Basic:** copy the **App ID** into `facebookAppId`. Set `facebookApiVersion` to the version your app dashboard shows.
4. While the app is in development mode, only people you add under **App roles** can sign in. Switch it to *Live* when you deploy.

Never put a Client **Secret** or App **Secret** in this file. Only the public IDs go here.

How it works: a first sign-in with Google or Facebook creates a customer account from the name and email the provider shares. If an account with that email already exists, the provider is linked to it. This is prototype logic that runs in the browser. In the production system, use Supabase Auth's Google and Facebook providers, which verify the sign-in on the server.

## GCash and Maya payments (PayMongo)
Without setup, GCash and Maya use the demo flow: the customer scans a sample QR and uploads a payment screenshot for the admin to check. With PayMongo set up, the customer pays on PayMongo's own GCash or Maya page instead, and the order goes through automatically once PayMongo confirms the payment.

**How it works**
1. The customer chooses GCash or Maya and clicks **Place order**. The order is saved as **Awaiting Payment**, and its items are reserved.
2. The site sends the customer to PayMongo's checkout page to pay.
3. When the customer comes back, the site asks PayMongo whether the order was paid. If it was, the order moves to **Pending Confirmation**, marked *paid via PayMongo*, with no screenshot needed.
4. If the order isn't paid within 15 minutes (`payMinutes`), it is cancelled automatically, the items go back in stock, and the PayMongo checkout is expired so it can't be paid late. Until then, the customer can pay or cancel from **My orders**.

The PayMongo **secret** key must never be in the website code. It is kept in a small server function, `supabase/functions/paymongo/index.ts`, that runs on Supabase. The website only knows that function's address.

**Setup (test mode, no real money)**
1. **PayMongo:** sign up at https://dashboard.paymongo.com/. In **Developers → API Keys**, copy the **test secret key** (`sk_test_...`). Test mode needs no business documents.
2. **Supabase:** create a free project at https://supabase.com/.
3. **Secrets:** in the Supabase dashboard, go to **Edge Functions → Secrets** and add:
   - `PAYMONGO_SECRET_KEY` = your `sk_test_...` key
   - `SITE_URLS` = `http://localhost:8080,https://vreymar-hardware.netlify.app` (the sites customers come back to after paying)
4. **Function:** go to **Edge Functions → Deploy a new function → Via editor**, name it `paymongo`, paste the contents of `supabase/functions/paymongo/index.ts`, and deploy. With the Supabase CLI instead, run `supabase functions deploy paymongo`.
5. **Website:** in `assets/js/payment-config.js`, set:
   - `paymongoFunctionUrl` to the function's URL (`https://YOUR-PROJECT.supabase.co/functions/v1/paymongo`)
   - `supabaseAnonKey` to the project's **anon / publishable** key (**Project Settings → API Keys**). This key is public.
6. Check out with GCash or Maya. On PayMongo's test page, choose **Authorize** to simulate a successful payment, or **Fail** to simulate a failed one.

**Going live:** complete PayMongo's business verification (DTI or SEC and BIR documents), then replace `PAYMONGO_SECRET_KEY` with the live key (`sk_live_...`). PayMongo charges a fee on every successful payment; see https://paymongo.com/pricing.

**Prototype limits.** Orders still live in the browser, so:
- The amount sent to PayMongo comes from the browser. Once orders are stored in Supabase, the function should read the order total from the database instead of trusting the browser.
- An unpaid order is cancelled the next time someone opens the cart, My orders, or the admin Orders page after its deadline, not at the exact second it expires. In the production system, a scheduled database job does this.
- If a payment arrives after the order was cancelled, the order is marked **refund due**, and the admin refunds it from the PayMongo dashboard.
