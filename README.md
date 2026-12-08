# Vreymar Hardware, Web System

A web-based Point-of-Sale, Inventory Management and Online Ordering system with AI-assisted cost estimation for Vreymar Hardware (Bagumbong, Caloocan City). It's built from the MNTSDEV prototypes and the project documentation, and covers Sprints 1–9: accounts, POS, inventory, reports, deliveries, product browsing, cart/checkout, AI estimation and replacements.

## Run it

```bash
powershell -ExecutionPolicy Bypass -File serve.ps1
```

Then open http://localhost:8080. The site starts at the sign-in page: customers go to the store (`home.html`), staff go to the staff portal. "Browse the store as a guest" skips sign-in until checkout.

## Demo accounts (prototype only, change these before deployment)

| Role | Name | Username | Password | Can open |
|---|---|---|---|---|
| Customer | John Allain Valenton | `customer` | `Customer@123` | Store, cart, checkout, My Account |
| Admin | Vince Zuñiga | `admin` | `Admin@123` | Every staff module |
| Cashier | Mhenald Joseph Para-on | `cashier` | `Cashier@123` | Dashboard, POS, Reports |
| Inventory Staff | Hilario Gonzales | `inventory` | `Inventory@123` | Dashboard, Inventory, Orders & Deliveries, Reports |

## Pages

**Storefront**
- `index.html`: entry point, redirects to sign-in
- `login.html`: sign in, create account, guest browsing, Google/Facebook buttons (placeholders until Supabase Auth)
- `home.html`: home page with the live estimate slip
- `materials.html`: catalog with filters, quick view and live stock
- `estimate.html`: Estimate AI. Describe the project, give the area and budget, and optionally add blueprint and spec details. You get a priced bill of materials that you can edit and add to the cart in one click.
- `cart.html`: cart, delivery or free store pickup, promo codes (`VREYMAR10`, `NEWCUST20`, `FREESHIP`) and checkout. Checkout has a delivery calendar with time slots and fully booked days, plus Cash on Delivery, GCash QR or Maya QR with a proof-of-payment upload. Bulk orders of ₱50k+ have a 7-day lead time.
- `account.html`: order tracking, cancel or reorder, replacement requests (eligibility check, quotation, wait-or-refund choice), profile and password
- `about.html`: store info, Terms & Conditions (including what happens when an item is unavailable) and the Return & Replacement Policy

**Staff portal (`admin/`)**, with access based on role
- `index.html`: dashboard with KPIs, a 7-day sales chart, low stock, and upcoming deliveries
- `pos.html`: point of sale with SKU entry, discounts (including Senior/PWD), cash change, e-wallet reference, hold/recall and printable receipts, plus a transactions log and CSV export
- `inventory.html`: product and category management, stock adjustments with an audit trail, a restock list, and a stock movement history
- `orders.html`: online order workflow (delivery or pickup) (pending → confirmed → preparing → out for delivery → delivered, or cancel with stock restored), a delivery schedule, and replacement handling: approve, stock check, Waiting for Stock, send when restocked, or refund
- `reports.html`: sales and inventory reports covering revenue trend, top products, categories, payment methods and channels, a restocking report, and slow movers
- `users.html`: staff account management (create, edit, reset password, deactivate) and a role permission matrix

## How it fits together

- `assets/js/store.js` is the single data layer. Products, users, orders, POS transactions, replacements and the stock log all live here, so a POS sale or an online order immediately changes the stock seen in the catalog, inventory and reports.
- `assets/js/estimator.js` is the estimation engine. It uses standard Philippine construction ratios (for example 12.5 CHB/sqm, about 11 tiles/sqm at 30×30, adhesive coverage) and prices every line from the live catalog. To swap in an LLM later, have it return the project type, area and includes, then call `Estimator.generate()`.
- Data is kept in browser `localStorage`, which suits a prototype or demo. For production, replace the `read`/`write` functions in `store.js` with calls to your backend API and database. Run `VH.seed(true)` in the browser console to reset the demo data.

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
   - `SITE_URLS` = `http://localhost:8080,https://rindoishim.github.io` (the sites customers come back to after paying)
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
