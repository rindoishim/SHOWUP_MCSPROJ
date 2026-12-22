/* ==========================================================================
   Vreymar Hardware, shared data layer
   All modules (storefront, POS, inventory, deliveries, reports, users) read
   and write the same records, so a sale in the POS or an online order
   updates the stock that the inventory and catalog show.
   Persistence: browser localStorage (prototype). Swap these functions for
   API calls when the backend/database is ready.
   ========================================================================== */
(function (global) {
  'use strict';

  const SEED_VERSION = 10;
  const K = {
    version: 'vh_seed_version',
    categories: 'vh_categories',
    products: 'vh_products',
    users: 'vh_users',
    session: 'vh_session',
    cart: 'vh_cart',
    orders: 'vh_orders',
    tx: 'vh_transactions',
    reps: 'vh_replacements',
    stocklog: 'vh_stocklog',
    held: 'vh_held_orders',
    token: 'vh_token'
  };

  /* ==========================================================================
     Storage: Supabase (PostgreSQL) database
     When db-config.js has the project URL and key, every shared record (products,
     users, orders, POS sales, replacements, stock log) lives in the database:
       1. On page load, VH.ready loads the tables from Supabase into memory.
       2. Pages read from that copy (fast, no waiting on every click).
       3. Every save sends only the rows and fields that changed to Supabase, in order.
       4. Stock changes and passwords go through server-side functions (see supabase/schema.sql).
     Only the login session, the cart and held POS sales stay on the device.
     With no db-config, it falls back to browser localStorage (offline demo mode).
     ========================================================================== */
  const DBC = global.VH_DB || {};
  const DB_URL = String(DBC.url || '').replace(/\/+$/, '');
  const ONLINE = Boolean(DB_URL && DBC.key);
  const MEM = {};   // table key -> JSON text of the rows, as the pages see them
  const SNAP = {};  // table key -> Map(primary key -> JSON text) as last saved, to find what changed

  /* JS field -> database column. Fields not listed are kept in the row's "extra" JSON column.
     staffOnly: columns guests can't read (the buying price, see supabase/security.sql). No table request asks
     for them; for signed-in staff, staffCols() gets them from the database function named in staffFn. */
  const cols = s => s.split(/\s+/).filter(Boolean).map(p => { const [js, col] = p.split(':'); return [js, col || js]; });
  const TABLES = {
    [K.categories]: { table: 'categories', pk: 'id', order: 'id', cols: cols('id name icon color desc:description') },
    [K.products]: { table: 'products', pk: 'id', order: 'id', staffOnly: ['cost'], staffFn: 'vh_product_costs', cols: cols('id sku name catId:cat_id homeCatId:home_cat_id price cost stock threshold unit brand rating badge orig desc:description location img specs') },
    [K.users]: { table: 'users', pk: 'id', order: 'id', secret: 'password', cols: cols('id first:first_name last:last_name email username contact address city province role status createdAt:created_at picture oauth') },
    [K.orders]: { table: 'orders', pk: 'ref', order: 'placed_at.desc', cols: cols('ref userId:user_id customer phone email method address notes placedAt:placed_at items subtotal promo discount fee vat total pay payRef:pay_ref proof schedule status history payment receipt paidAt:paid_at') },
    [K.tx]: { table: 'transactions', pk: 'ref', order: 'at', cols: cols('ref at customer items subtotal discPct:disc_pct discount vat total payMethod:pay_method tendered payRef:pay_ref cashier') },
    [K.reps]: { table: 'replacements', pk: 'ticket', order: 'filed_at', cols: cols('ticket userId:user_id customer phone orderRef:order_ref itemId:item_id itemName:item_name sku qty unitPrice:unit_price quote reason resolution ifUnavailable:if_unavailable desc:description status filedAt:filed_at notes') },
    [K.stocklog]: { table: 'stock_log', pk: null, order: 'at.desc', limit: 500, noExtra: true, noDelete: true, cols: cols('at id:product_id sku name before:qty_before after:qty_after delta reason by:done_by') }
  };
  const keyOf = (T, o) => T.pk ? String(o[T.pk]) : [o.at, o.id, o.delta, o.reason].join('|');
  /* the columns the database really has: a column added by a newer SQL file that hasn't been run yet is skipped */
  const liveCols = T => T.missing ? T.cols.filter(c => !T.missing.has(c[1])) : T.cols;
  /* the columns to ask for: never the staff-only ones (the database refuses them) */
  const selectOf = (T, skip) => liveCols(T).map(c => c[1]).filter(c => !(skip || []).includes(c) && !(T.staffOnly || []).includes(c)).concat(T.noExtra ? [] : ['extra']).join(',');
  function toRow(T, o) {
    const row = {}, extra = {};
    const known = new Set(liveCols(T).map(c => c[0]));
    liveCols(T).forEach(([js, col]) => { if (o[js] !== undefined) row[col] = o[js]; });
    Object.keys(o).forEach(k => { if (!known.has(k) && k !== T.secret && o[k] !== undefined) extra[k] = o[k]; });
    if (!T.noExtra) row.extra = extra;
    return row;
  }
  function fromRow(T, r) {
    const o = Object.assign({}, r.extra || {});
    T.cols.forEach(([js, col]) => { if (r[col] !== undefined && r[col] !== null) o[js] = r[col]; else if (r[col] === null && !(js in o)) o[js] = null; });
    return o;
  }

  /* --- talking to Supabase (its REST API, PostgREST) --- */
  /* The session key from sign-in: the database uses it to know who is asking (see supabase/security.sql) */
  const token = () => sessionStorage.getItem(K.token) || localStorage.getItem(K.token) || '';
  const headers = () => {
    const h = { apikey: DBC.key, 'Content-Type': 'application/json' };
    if (token()) h['x-vh-session'] = token();
    if (!/^sb_/.test(DBC.key)) h.Authorization = 'Bearer ' + DBC.key; // legacy anon JWT key
    return h;
  };
  async function api(path, opts) {
    opts = opts || {};
    const body = opts.body === undefined ? undefined : JSON.stringify(opts.body);
    const res = await fetch(DB_URL + '/rest/v1/' + path, {
      method: opts.method || 'GET', headers: Object.assign(headers(), opts.prefer ? { Prefer: opts.prefer } : {}), body,
      keepalive: !!body && body.length < 60000 // lets a save finish even if the page changes right after
    });
    const text = await res.text();
    const json = text ? (() => { try { return JSON.parse(text); } catch (e) { return text; } })() : null;
    if (!res.ok) { const err = new Error(dbMessage(json, res.status)); err.code = json && json.code; throw err; }
    return json;
  }
  /* Turn database errors into messages people understand */
  function dbMessage(json, status) {
    const code = json && json.code, msg = (json && (json.message || json.hint)) || '';
    if (code === '23505' && /pay_ref/.test(msg)) return 'This reference no. was already used on another order.';
    if (code === '23505' && /email/.test(msg)) return 'That email is used by another account.';
    if (code === '23505' && /username/.test(msg)) return 'That username is taken.';
    if (code === '42501' && /row-level security|permission denied/i.test(msg)) return "You don't have permission to do that. Sign in again with the right account.";
    return msg || ('Database error ' + status);
  }
  const rpc = (fn, args) => api('rpc/' + fn, { method: 'POST', body: args });

  /* Staff-only columns (the buying price): only asked for when staff are signed in. The database function
     checks the session itself and sends nothing to anyone else. Returns Map(primary key -> row), or null. */
  async function staffCols(T) {
    if (!T.staffOnly || !Auth.isStaff(Auth.current())) return null;
    const pkCol = T.cols.find(c => c[0] === T.pk)[1];
    let rows;
    try { rows = await rpc(T.staffFn, {}); }
    catch (e) {
      if (e.code !== 'PGRST202') throw e; // PGRST202: no such function yet, so the newest security.sql hasn't been run,
      rows = await api(T.table + '?select=' + [pkCol, ...T.staffOnly].join(',')); // and the column can still be read directly
    }
    return new Map((rows || []).map(r => [String(r[pkCol]), r]));
  }

  /* Saves run one after another so they reach the database in the order they happened */
  let queue = Promise.resolve(), pending = 0;
  function enqueue(job, what) {
    pending++;
    const p = queue.then(job);
    queue = p.catch(err => {
      console.error('Database save failed (' + what + '):', err);
      document.dispatchEvent(new CustomEvent('vh:dberror', { detail: { what, message: err.message } }));
    }).finally(() => { pending--; });
    return p;
  }

  /* Send the difference between what was last saved and the new list */
  function sync(key, list) {
    const T = TABLES[key]; const prev = SNAP[key] || new Map(); const next = new Map();
    const inserts = [], patches = [], secrets = [];
    list.forEach(o => {
      const id = keyOf(T, o); const clean = Object.assign({}, o);
      if (T.secret) delete clean[T.secret];
      const s = JSON.stringify(clean); next.set(id, s);
      if (!prev.has(id)) inserts.push(o);
      else {
        if (prev.get(id) !== s) {
          const a = toRow(T, JSON.parse(prev.get(id))), b = toRow(T, clean), diff = {};
          Object.keys(b).forEach(c => { if (JSON.stringify(a[c]) !== JSON.stringify(b[c])) diff[c] = b[c]; });
          Object.keys(a).forEach(c => { if (!(c in b) && c !== 'extra') diff[c] = null; });
          if (Object.keys(diff).length) patches.push([o[T.pk], diff]);
        }
        if (T.secret && o[T.secret]) secrets.push(o);
      }
    });
    const deletes = T.noDelete ? [] : [...prev.keys()].filter(id => !next.has(id));
    SNAP[key] = next;
    if (T.secret) MEM[key] = JSON.stringify(list.map(o => { const c = Object.assign({}, o); delete c[T.secret]; return c; }));
    if (!inserts.length && !patches.length && !deletes.length && !secrets.length) return;
    enqueue(async () => {
      if (T.table === 'users') {
        for (const u of inserts) {
          const made = await rpc('vh_create_user', { acct: toRow(T, u), pw: u.password || Array.from(crypto.getRandomValues(new Uint8Array(18)), b => b.toString(36)).join('') });
          if (made && made.id !== u.id) { // the database numbers accounts itself
            const list = JSON.parse(MEM[key]).map(x => x.id === u.id ? fromRow(T, made) : x); keepLocal(key, list);
          }
        }
        for (const u of secrets) await rpc('vh_set_password', { uid: u.id, pw: u.password });
      } else if (inserts.length) {
        // plain insert: if another device already used this number, the database refuses instead of overwriting
        await api(T.table, { method: 'POST', body: inserts.map(o => toRow(T, o)), prefer: 'return=minimal' });
      }
      const pkCol = T.pk && T.cols.find(c => c[0] === T.pk)[1];
      for (const [id, diff] of patches) await api(T.table + '?' + pkCol + '=eq.' + encodeURIComponent(id), { method: 'PATCH', body: diff, prefer: 'return=minimal' });
      for (const id of deletes) await api(T.table + '?' + pkCol + '=eq.' + encodeURIComponent(id), { method: 'DELETE', prefer: 'return=minimal' });
    }, T.table);
  }

  /* Load every shared table once per page */
  let SLOTS = {}; // date -> { time window -> active orders }, from the database (customers can't see others' orders)
  let SOLD = null; // product id -> { all, month } units sold, from the database (only staff can read the sales themselves)
  async function load() {
    await Promise.all([rpc('vh_slot_load', {}).then(x => { SLOTS = x || {}; }),
      rpc('vh_sold_counts', {}).then(x => { SOLD = x || {}; }, e => console.warn('Best-seller totals unavailable (run the newest SQL file in the supabase folder):', e.message)), ...Object.entries(TABLES).map(async ([key, T]) => {
      let rows;
      for (let tries = 0; ; tries++) {
        try { rows = await api(T.table + '?select=' + selectOf(T) + '&order=' + T.order + (T.limit ? '&limit=' + T.limit : '')); break; }
        catch (e) {
          const m = /column \w+\.(\w+) does not exist/.exec(e.message || '');
          if (!m || tries > 4 || !T.cols.some(c => c[1] === m[1])) throw e;
          (T.missing = T.missing || new Set()).add(m[1]);
          console.warn('The database has no "' + T.table + '.' + m[1] + '" column yet: run the newest SQL file in the supabase folder. Until then that field is kept in "extra".');
        }
      }
      const list = rows.map(r => fromRow(T, r));
      MEM[key] = JSON.stringify(list);
      SNAP[key] = new Map(list.map(o => [keyOf(T, o), JSON.stringify(o)]));
    })]);
    // now that the account is known: signed-in staff also get the columns guests can't read (the buying price)
    for (const [key, T] of Object.entries(TABLES)) {
      const extra = await staffCols(T);
      if (extra) keepLocal(key, JSON.parse(MEM[key]).map(o => Object.assign(o, fromRow(T, extra.get(String(o[T.pk])) || {}))));
    }
  }
  function showDbDown(err) {
    console.error('Could not load data from the database:', err);
    const box = document.createElement('div');
    box.setAttribute('role', 'alert');
    box.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:24px;background:#f6f5f2;font:16px/1.5 system-ui,sans-serif;color:#222;text-align:center';
    box.innerHTML = '<div style="max-width:440px"><h2 style="margin:0 0 8px;font-size:22px">Can\'t reach the store database</h2><p style="margin:0 0 16px">Check your internet connection, then try again.</p><button style="padding:10px 18px;border-radius:999px;border:0;background:#222;color:#fff;font-weight:700;cursor:pointer" onclick="location.reload()">Try again</button><p style="margin:16px 0 0;font-size:13px;color:#777">' + esc(err.message || err) + '</p></div>';
    (document.body || document.documentElement).appendChild(box);
  }

  function read(key, def) {
    if (ONLINE && TABLES[key]) return key in MEM ? JSON.parse(MEM[key]) : def;
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : def; }
    catch (e) { return def; }
  }
  function write(key, val) {
    if (ONLINE && TABLES[key]) { writes++; MEM[key] = JSON.stringify(val); sync(key, val); return true; }
    try { localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch (e) { console.warn('Storage full or blocked', e); return false; }
  }
  /* ---------- live updates ----------
     Staff pages call VH.watch(): every few seconds it asks the database whether orders, POS sales,
     replacement requests or products changed on another device. It first fetches a light copy
     (no photos); only if something differs does it download that table again. Pages then redraw
     on the 'vh:remote' event, which says which tables changed and which orders are new. */
  const LIGHT_SKIP = { orders: ['proof'], products: ['img'] };
  const sameVal = (a, b) => {
    if (JSON.stringify(a) === JSON.stringify(b)) return true;
    if (a == null || b == null) return a == b;
    if (typeof a === 'string' && typeof b === 'string' && /^\d{4}-\d\d-\d\dT/.test(a) && /^\d{4}-\d\d-\d\dT/.test(b)) return Date.parse(a) === Date.parse(b);
    if (typeof a === 'object' && typeof b === 'object') { const ka = Object.keys(a), kb = Object.keys(b); return ka.length === kb.length && ka.every(k => sameVal(a[k], b[k])); }
    return Number(a) === Number(b) && a !== '' && b !== '';
  };
  let writes = 0;
  async function refreshTable(key) {
    const T = TABLES[key]; const skip = LIGHT_SKIP[T.table] || [];
    const light = selectOf(T, skip).split(',');
    const tail = '&order=' + T.order + (T.limit ? '&limit=' + T.limit : '');
    const before = writes;
    const [rows, extra] = await Promise.all([api(T.table + '?select=' + light.join(',') + tail), staffCols(T)]);
    const pkCol = T.cols.find(c => c[0] === T.pk)[1];
    const withStaff = list => { if (extra) list.forEach(r => Object.assign(r, extra.get(String(r[pkCol])))); return list; };
    withStaff(rows);
    const compare = extra ? light.concat(T.staffOnly) : light; // staff: a cost changed on another device counts too
    const local = new Map(JSON.parse(MEM[key] || '[]').map(o => [String(o[T.pk]), toRow(T, o)]));
    const changed = rows.length !== local.size || rows.some(r => { const l = local.get(String(r[pkCol])); return !l || compare.some(c => !sameVal(r[c], l[c])); });
    if (!changed) return null;
    const full = skip.length ? withStaff(await api(T.table + '?select=' + selectOf(T) + tail)) : rows;
    if (writes !== before || pending > 0) return null; // a save of ours is on its way: check again next round
    const list = full.map(r => fromRow(T, r));
    const added = list.filter(o => !local.has(String(o[T.pk]))).map(o => o[T.pk]);
    keepLocal(key, list);
    return added;
  }
  let watching = null;
  function watch(keys, every) {
    if (!ONLINE || watching) return;
    keys = keys || [K.orders, K.reps, K.tx, K.products];
    let busy = false;
    const tick = async () => {
      if (busy || pending > 0 || document.hidden) return;
      busy = true;
      try {
        const changed = [], added = {};
        for (const key of keys) {
          const a = await refreshTable(key);
          if (a) { changed.push(key); added[key] = a; }
        }
        if (changed.includes(K.products)) { // stock moved somewhere: bring the stock history up to date too
          const T = TABLES[K.stocklog];
          const rows = await api(T.table + '?select=' + T.cols.map(c => c[1]).join(',') + '&order=' + T.order + '&limit=' + T.limit);
          if (pending === 0) keepLocal(K.stocklog, rows.map(r => fromRow(T, r)));
        }
        if (changed.length) document.dispatchEvent(new CustomEvent('vh:remote', { detail: { changed, added } }));
      } catch (e) { console.warn('Live update check failed:', e.message); }
      busy = false;
    };
    watching = setInterval(tick, every || 6000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  }

  /* Change the in-memory copy without sending it (the server already did the change) */
  function keepLocal(key, list) {
    const T = TABLES[key]; writes++; MEM[key] = JSON.stringify(list);
    SNAP[key] = new Map(list.map(o => [keyOf(T, o), JSON.stringify(o)]));
  }

  /* ---------- formatting ---------- */
  const peso = n => '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pesoShort = n => '₱' + Math.round(Number(n || 0)).toLocaleString('en-PH');
  /* a count with its unit, as people say it: "1 pc", "3 pcs", "1 bag", "12 bags", "2 boxes", "2.5 kg".
     Measures (kg, m, gal, cu.m...) never change; counted units (bag, sheet, set...) take an "s" past one. */
  const UNIT_FORMS = { pc: ['pc', 'pcs'], pcs: ['pc', 'pcs'], box: ['box', 'boxes'], pouch: ['pouch', 'pouches'], piece: ['piece', 'pieces'] };
  const MEASURE_UNIT = /^(kg|g|mg|m|cm|mm|km|ft|in|l|ml|gal|lb|oz|sqm|sqft|cu\.?\s?m|cu\.?\s?ft|ton|bd\.?\s?ft)$/i;
  /* the unit word alone, for layouts that print the number apart: unitFor(3, 'bag') -> "bags" */
  function unitFor(n, unit) {
    const u = String(unit == null ? '' : unit).trim(), one = Math.abs(Number(n)) === 1;
    if (!u) return '';
    const k = u.toLowerCase();
    if (UNIT_FORMS[k]) return UNIT_FORMS[k][one ? 0 : 1];
    if (one || MEASURE_UNIT.test(u) || /s$/i.test(u) || u.includes(' ') || u.includes('.')) return u;
    return u + (/(x|ch|sh)$/i.test(u) ? 'es' : 's');
  }
  const qtyUnit = (n, unit) => { const w = unitFor(n, unit); return w ? n + ' ' + w : String(n); };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtDate = d => new Date(d).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
  const fmtDateTime = d => new Date(d).toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const fmtLongDate = d => new Date(d).toLocaleDateString('en-PH', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  const daysAgo = (n, h = 10, m = 0) => { const d = new Date(); d.setDate(d.getDate() - n); d.setHours(h, m, 0, 0); return d.toISOString(); };

  /* ---------- business rules ---------- */
  const RULES = {
    VAT: 0.12,
    DELIVERY_FEE: 149,
    FREE_DELIVERY_MIN: 5000,
    BULK_MIN: 50000,          // bulk orders must be reserved one week ahead
    BULK_LEAD_DAYS: 7,
    RETURN_DAYS: 7,           // replacement requests must be filed within 7 days of delivery/pickup
    STOCK_WAIT_DAYS: 14,      // after 14 days waiting for stock, the customer is refunded
    REFUND_DAYS: '3–7 business days',
    STORE: {
      name: 'Vreymar Hardware',
      address: 'Blk 8 Lot 1-A, Tierra Nova Main Subdivision, Caloocan, 1421 Metro Manila',
      /* What the About page map searches on Google Maps. Leave empty to use the address above.
         For an exact pin, put the store's full street address, its business name as listed on
         Google Maps (e.g. 'Vreymar Hardware, Bagumbong, Caloocan'), or coordinates ('14.7491,121.0306'). */
      mapsQuery: 'Vreymar Mini Hardware, Blk 8 Lot 1-A, Tierra Nova Main Subdivision, Caloocan, 1421 Metro Manila',
      phone: '(02) 8-123-4567',
      mobile: '0917-000-0000',
      email: 'hello@vreymarhardware.ph',
      hours: 'Mon–Sat, 8:00 AM – 6:00 PM'
    }
  };

  const PROMOS = {
    VREYMAR10: { pct: 10, label: '10% off your order' },
    NEWCUST20: { pct: 20, label: '20% off for new customers', firstOrder: true },
    FREESHIP: { pct: 0, freeShip: true, label: 'Free delivery' }
  };

  /* why a code can't be used right now, or '' if it can. NEWCUST20 is for an account's first order:
     a signed-in customer with an order that went through (not cancelled, not left unpaid) can't use it again.
     Guests find out when they sign in to check out. */
  function promoProblem(code) {
    const p = PROMOS[code]; if (!p) return 'That code is invalid or expired.';
    if (p.firstOrder) {
      const u = Auth.current();
      if (u && Orders.byUser(u.id).some(o => o.status !== 'cancelled' && o.status !== 'unpaid')) return code + ' is for your first order only.';
    }
    return '';
  }

  const ROLES = {
    CUSTOMER: 'Customer',
    ADMIN: 'Admin',
    CASHIER: 'Cashier',
    INVENTORY_STAFF: 'Inventory staff'
  };

  /* Which staff modules each role can open */
  const ACCESS = {
    ADMIN: ['dashboard', 'pos', 'inventory', 'orders', 'reports', 'users'],
    CASHIER: ['dashboard', 'pos', 'reports'],
    INVENTORY_STAFF: ['dashboard', 'inventory', 'orders', 'reports'],
    CUSTOMER: []
  };

  /* ---------- seed data ---------- */
  const SEED_CATEGORIES = [
    { id: 1, name: 'Fasteners', icon: '', color: 'yellow', desc: 'Bolts, nuts, screws, nails & anchors' },
    { id: 2, name: 'Power Tools', icon: '', color: 'blue', desc: 'Drills, grinders, saws' },
    { id: 3, name: 'Hand Tools', icon: '', color: 'green', desc: 'Hammers, wrenches, trowels' },
    { id: 4, name: 'Electrical', icon: '', color: 'red', desc: 'Wires, breakers, outlets, lighting' },
    { id: 5, name: 'Plumbing', icon: '', color: 'blue', desc: 'Pipes, fittings, valves, fixtures' },
    { id: 6, name: 'Paint & Finish', icon: '', color: 'purple', desc: 'Paint, primer, skim coat, varnish' },
    { id: 7, name: 'Safety', icon: '', color: 'yellow', desc: 'Helmets, gloves, goggles' },
    { id: 8, name: 'Lumber & Boards', icon: '', color: 'gray', desc: 'Plywood, lumber, gypsum, furring' },
    { id: 9, name: 'Masonry & Steel', icon: '', color: 'red', desc: 'Cement, hollow blocks, aggregates, rebar' },
    { id: 10, name: 'Tiles & Flooring', icon: '', color: 'green', desc: 'Floor & wall tiles, adhesive, grout' },
    { id: 11, name: 'Roofing', icon: '', color: 'gray', desc: 'Roof sheets, purlins, screws, sealant' },
    { id: 12, name: 'Doors & Hardware', icon: '', color: 'purple', desc: 'Doors, locks, padlocks, hinges' },
    { id: 13, name: 'Adhesives & Sealants', icon: '', color: 'yellow', desc: 'Glue, epoxy, sealant, construction adhesive' }
  ];

  // [id, sku, name, catId, price, stock, threshold, unit, brand, rating, badge, orig, desc]
  const P = [
    [1, 'HW-001', 'Hex Bolt M12 × 50mm', 1, 8.5, 250, 30, 'pcs', 'FastenPro', 4.8, 'hot', null, 'Zinc-plated, high-tensile hex bolt for structural connections.'],
    [2, 'HW-002', 'Steel Nut M12', 1, 3, 300, 50, 'pcs', 'FastenPro', 4.5, null, null, 'Zinc-plated steel nut for M12 bolts.'],
    [3, 'HW-003', 'Flathead Wood Screw 3"', 1, 2.5, 18, 20, 'pcs', 'BuildRight', 4.2, null, null, 'Self-tapping bugle-head screw for wood.'],
    [4, 'HW-004', 'Anchor Bolt 3/4" × 6"', 1, 45, 120, 20, 'pcs', 'FastenPro', 4.6, 'sale', 55, 'Expansion anchor for concrete and masonry.'],
    [5, 'HW-005', 'Common Wire Nails 2" (1kg)', 1, 48, 200, 30, 'kg', 'Generic', 4.4, 'hot', null, 'Bright common wire nails for general carpentry.'],
    [6, 'HW-006', 'Concrete Nails 2" (1kg)', 1, 75, 90, 20, 'kg', 'Generic', 4.3, null, null, 'Hardened concrete nails for masonry fastening.'],
    [7, 'PT-001', 'Angle Grinder 4"', 2, 1850, 12, 5, 'pcs', 'PowerMax', 4.9, 'hot', 2100, '750W, 11,000 RPM, includes 2 grinding discs.'],
    [8, 'PT-002', 'Electric Drill 13mm', 2, 2200, 8, 5, 'pcs', 'PowerMax', 4.7, 'new', null, '500W reversible variable-speed drill, keyless chuck.'],
    [9, 'PT-003', 'Jigsaw 500W', 2, 3200, 5, 4, 'pcs', 'CutPro', 4.6, 'sale', 3800, 'Pendulum jigsaw with 4 orbital settings.'],
    [10, 'PT-004', 'Circular Saw 7-1/4"', 2, 4500, 6, 3, 'pcs', 'CutPro', 4.8, null, null, '1400W, 5,800 RPM, 0–45° bevel cut.'],
    [11, 'HT-001', 'Claw Hammer 16oz', 3, 185, 35, 10, 'pcs', 'ToolKing', 4.5, null, null, 'Fiberglass handle with anti-vibration grip.'],
    [12, 'HT-002', 'Adjustable Wrench 12"', 3, 320, 22, 8, 'pcs', 'ToolKing', 4.7, null, null, 'Chrome-vanadium steel, 0–35mm jaw.'],
    [13, 'HT-003', 'Tape Measure 5m', 3, 95, 3, 10, 'pcs', 'MeasurePro', 4.4, 'sale', 120, 'Auto-lock blade with nylon coating.'],
    [14, 'HT-004', 'Spirit Level 24"', 3, 280, 18, 5, 'pcs', 'LevelPro', 4.6, 'new', null, 'Aluminum body, 3 vials, ±0.5mm/m accuracy.'],
    [15, 'HT-005', 'Masonry Trowel 7"', 3, 120, 40, 10, 'pcs', 'ToolKing', 4.3, null, null, 'Forged steel trowel with wood handle.'],
    [16, 'HT-006', 'Paint Roller Set 9"', 3, 165, 30, 8, 'set', 'ColorMaster', 4.4, null, null, 'Roller frame, 2 covers and tray.'],
    [17, 'EL-001', 'Circuit Breaker 20A', 4, 650, 40, 15, 'pcs', 'ElecSafe', 4.9, 'sale', 820, 'Single-pole plug-in breaker, PEC compliant.'],
    [18, 'EL-002', 'THHN Wire 2.0mm² (per meter)', 4, 12, 600, 100, 'm', 'Pacific Supreme', 4.7, null, null, 'Copper THHN, heat and moisture resistant. For lighting circuits.'],
    [19, 'EL-003', 'THHN Wire 3.5mm² (per meter)', 4, 19, 400, 80, 'm', 'Pacific Supreme', 4.6, null, null, 'Copper THHN for outlet and appliance circuits.'],
    [20, 'EL-004', 'Duplex Outlet 3-Pin with Plate', 4, 185, 60, 15, 'pcs', 'Panasonic', 4.4, null, null, '15A 250V universal outlet with grounding.'],
    [21, 'EL-005', '1-Way Switch with Plate', 4, 120, 70, 15, 'pcs', 'Panasonic', 4.5, null, null, '10A 250V rocker switch for lighting.'],
    [22, 'EL-006', 'LED Bulb 9W Daylight', 4, 145, 80, 20, 'pcs', 'Philips', 4.8, null, null, '806 lumens, E27 base, 15,000-hour life.'],
    [23, 'EL-007', 'LED Downlight 10W', 4, 220, 55, 10, 'pcs', 'BrightPH', 4.8, 'sale', 280, 'Slim recessed panel, 3000K warm white.'],
    [24, 'EL-008', 'PVC Conduit 1/2" × 3m', 4, 85, 120, 30, 'pcs', 'Western Tube', 4.4, null, null, 'Rigid PVC conduit for concealed wiring.'],
    [25, 'EL-009', 'Exhaust Fan 8"', 4, 950, 14, 4, 'pcs', 'Panasonic', 4.6, null, null, 'Ceiling/wall exhaust fan for bathrooms and kitchens.'],
    [26, 'PL-001', 'PVC Pipe 1/2" S40 × 10ft', 5, 95, 150, 30, 'pcs', 'Neltex', 4.5, null, null, 'Schedule 40 pressure pipe for potable water.'],
    [27, 'PL-002', 'PVC Sanitary Pipe 4" × 10ft', 5, 320, 45, 10, 'pcs', 'Neltex', 4.5, null, null, 'For toilet drains and sewer lines.'],
    [28, 'PL-003', 'PVC Elbow 90° 1/2"', 5, 18, 300, 50, 'pcs', 'Neltex', 4.3, 'new', null, '90-degree Schedule 40 elbow fitting.'],
    [29, 'PL-004', 'PVC Fittings Set', 5, 480, 20, 5, 'set', 'Neltex', 4.5, null, null, 'Elbows, tees, couplings and unions, 1/2" and 3/4".'],
    [30, 'PL-005', 'Ball Valve 3/4" Brass', 5, 220, 0, 10, 'pcs', 'ValveKing', 4.6, null, null, 'Full-port brass ball valve, chrome handle.'],
    [31, 'PL-006', 'Gate Valve 1/2" Brass', 5, 380, 25, 8, 'pcs', 'Kitz', 4.7, 'sale', 450, 'Full-bore gate valve, PN16 rated.'],
    [32, 'PL-007', 'Toilet Bowl Set (Economy)', 5, 3200, 10, 3, 'set', 'HCG', 4.3, null, null, 'Close-coupled toilet, single flush, with fittings.'],
    [33, 'PL-008', 'Toilet Bowl Dual Flush', 5, 5800, 6, 2, 'set', 'American Standard', 4.8, null, null, 'Close-coupled, 3L/6L dual flush, vitreous china.'],
    [34, 'PL-009', 'Shower Head Set with Arm', 5, 1200, 15, 4, 'set', 'Peerless', 4.5, null, null, '5 spray settings, 300mm stainless arm.'],
    [35, 'PL-010', 'Lavatory Sink with Drain', 5, 2200, 9, 3, 'set', 'Natividad', 4.4, null, null, 'Ceramic lavatory 500×400mm with drain assembly.'],
    [36, 'PL-011', 'Floor Drain 4" Stainless', 5, 260, 30, 8, 'pcs', 'Generic', 4.2, null, null, 'Stainless strainer with trap.'],
    [37, 'PL-012', 'Kitchen Sink Stainless Single Bowl', 5, 2650, 7, 2, 'set', 'Primus', 4.6, null, null, 'Stainless sink with strainer, 80×50cm.'],
    [38, 'PL-013', 'Kitchen Faucet Gooseneck', 5, 980, 12, 3, 'pcs', 'Primus', 4.5, null, null, 'Swivel gooseneck faucet, chrome finish.'],
    [39, 'PL-014', 'Teflon Tape', 5, 25, 200, 40, 'roll', 'Generic', 4.2, null, null, 'PTFE thread seal tape.'],
    [40, 'PA-001', 'Latex Paint White 4L', 6, 739, 25, 8, 'gal', 'Boysen', 4.8, null, null, 'Interior/exterior latex, washable, mildew resistant. ~35 sqm per coat.'],
    [41, 'PA-002', 'Masonry Paint Gray 4L', 6, 620, 18, 6, 'gal', 'Boysen', 4.6, 'sale', 750, 'Alkali-resistant water-based masonry paint.'],
    [42, 'PA-003', 'Wood Varnish Clear 1L', 6, 185, 30, 8, 'can', 'WoodCare', 4.5, 'new', null, 'Polyurethane varnish, UV resistant.'],
    [43, 'PA-004', 'Concrete Primer 4L', 6, 520, 20, 6, 'gal', 'Boysen', 4.5, null, null, 'Neutralizing primer for new concrete.'],
    [44, 'PA-005', 'Skim Coat 20kg', 6, 420, 25, 8, 'bag', 'Bostik', 4.4, null, null, 'Fine plaster finish for smooth walls.'],
    [45, 'SF-001', 'Safety Helmet ANSI', 7, 280, 15, 5, 'pcs', 'SafeGuard', 4.9, null, null, 'ANSI Z89.1 Type I, 6-point suspension.'],
    [46, 'SF-002', 'Safety Gloves (Pair)', 7, 85, 40, 10, 'pair', 'SafeGuard', 4.4, 'sale', 100, 'Cut-resistant, EN388 certified.'],
    [47, 'SF-003', 'Safety Goggles', 7, 120, 30, 8, 'pcs', 'SafeGuard', 4.5, null, null, 'Anti-fog, impact resistant lens.'],
    [48, 'LW-001', 'Marine Plywood 3/4" 4×8', 8, 1100, 30, 10, 'sheet', 'WoodCraft', 4.8, 'hot', null, 'Phenolic marine plywood, 18mm.'],
    [49, 'LW-002', '2×4 Lumber 8ft Kiln-Dried', 8, 185, 80, 20, 'pcs', 'WoodCraft', 4.5, null, null, 'KD framing lumber, S4S.'],
    [50, 'LW-003', 'Gypsum Board 1/2" 4×8', 8, 450, 40, 10, 'sheet', 'Gyproc', 4.6, null, null, 'For ceilings and drywall partitions.'],
    [51, 'LW-004', 'Metal Furring Channel 5m', 8, 95, 120, 30, 'pcs', 'Generic', 4.3, null, null, 'Galvanized furring for ceiling framing.'],
    [52, 'MA-001', 'Portland Cement Type 1 (40kg)', 9, 285, 300, 60, 'bag', 'Eagle Cement', 4.9, 'hot', null, 'For mortar, plaster, and concrete.'],
    [53, 'MA-002', 'Concrete Hollow Block 4"', 9, 14, 2000, 300, 'pcs', 'Generic CHB', 4.4, null, null, '400×200×100mm, for partitions.'],
    [54, 'MA-003', 'Concrete Hollow Block 6"', 9, 22, 1200, 200, 'pcs', 'Generic CHB', 4.5, null, null, '400×200×150mm, for exterior and load walls.'],
    [55, 'MA-004', 'Washed Sand', 9, 1200, 40, 8, 'cu.m', 'Local supplier', 4.3, null, null, 'Fine to medium washed river sand.'],
    [56, 'MA-005', 'Gravel 3/4"', 9, 1400, 30, 6, 'cu.m', 'Local supplier', 4.3, null, null, 'Crushed gravel for concrete.'],
    [57, 'MA-006', 'Deformed Bar 10mm × 6m', 9, 195, 400, 80, 'pcs', 'Pag-asa Steel', 4.8, 'hot', null, 'ASTM A615 Grade 40.'],
    [58, 'MA-007', 'Deformed Bar 12mm × 6m', 9, 285, 250, 50, 'pcs', 'Pag-asa Steel', 4.7, null, null, 'ASTM A615 Grade 40.'],
    [59, 'MA-008', 'Tie Wire #16 (1kg)', 9, 85, 100, 20, 'kg', 'Generic', 4.2, null, null, 'Annealed wire for tying rebar.'],
    [60, 'MA-009', 'Waterproofing Slurry 4kg', 9, 850, 20, 5, 'pail', 'Sika', 4.6, null, null, 'Cementitious waterproofing, 2 coats.'],
    [61, 'TL-001', 'Ceramic Floor Tile 30×30 Anti-slip', 10, 55, 800, 150, 'pcs', 'Mariwasa', 4.5, null, null, 'Matte anti-slip tile for wet areas. ~11 pcs per sqm.'],
    [62, 'TL-002', 'Ceramic Wall Tile 20×30 Glossy', 10, 42, 1200, 200, 'pcs', 'Mariwasa', 4.4, null, null, 'Glossy white wall tile. ~17 pcs per sqm.'],
    [63, 'TL-003', 'Porcelain Floor Tile 60×60', 10, 185, 500, 100, 'pcs', 'Mariwasa', 4.7, 'new', null, 'Polished porcelain. ~2.8 pcs per sqm.'],
    [64, 'TL-004', 'Tile Adhesive 25kg', 10, 420, 60, 15, 'bag', 'Mapei', 4.6, null, null, 'Polymer-modified; covers 4–5 sqm per bag.'],
    [65, 'TL-005', 'Tile Grout 2kg White', 10, 220, 50, 10, 'pack', 'Mapei', 4.5, null, null, 'Stain-proof, mold-resistant grout.'],
    [66, 'RF-001', 'GI Corrugated Sheet 8ft Ga.26', 11, 420, 200, 40, 'sheet', 'Generic', 4.4, 'sale', 490, 'Galvanized iron roofing sheet.'],
    [67, 'RF-002', 'Long-Span Pre-painted Roofing', 11, 380, 300, 60, 'm', 'Union Galvasteel', 4.7, null, null, 'Pre-painted rib-type roofing, cut to length.'],
    [68, 'RF-003', 'Roofing Tek Screw (box of 100)', 11, 350, 40, 10, 'box', 'Generic', 4.4, null, null, 'Self-drilling screws with washers.'],
    [69, 'RF-004', 'C-Purlins 2"×3" × 6m', 11, 780, 60, 15, 'pcs', 'Generic', 4.5, null, null, 'Galvanized steel purlins.'],
    [70, 'RF-005', 'Roof Sealant Tube', 11, 180, 50, 10, 'tube', 'Sika', 4.5, null, null, 'Polyurethane sealant for laps and flashing.'],
    [71, 'DH-001', 'PVC Door with Frame 70×200', 12, 4500, 8, 3, 'set', 'Philux', 4.5, null, null, 'Water-resistant PVC door, ideal for bathrooms.'],
    [72, 'DH-002', 'Flush Door Panel 80×210', 12, 3200, 10, 3, 'pcs', 'WoodCraft', 4.4, null, null, 'Hollow-core flush door for bedrooms.'],
    [73, 'DH-003', 'Door Knob with Privacy Lock', 12, 650, 25, 6, 'set', 'KAHA', 4.6, null, null, 'Stainless lever with privacy lock.'],
    [74, 'DH-004', 'Door Hinges 4" (pair)', 12, 120, 60, 15, 'pair', 'Generic', 4.3, null, null, 'Stainless butt hinges.'],
    // added from the store's own list and shelf photos
    [75, 'AD-001', 'Mighty Bond Instant Glue 3g', 13, 75, 120, 30, 'pcs', 'Pioneer', 0, null, null, 'Instant cyanoacrylate glue for quick repairs.'],
    [76, 'AD-002', 'Mighty Bond Instant Glue 10g Bottle', 13, 106, 60, 15, 'pcs', 'Pioneer', 0, null, null, 'Bigger bottle of the same instant glue.'],
    [77, 'AD-003', 'Bulldog Superglue All Purpose 3g', 13, 84, 80, 20, 'pcs', 'Bulldog', 0, null, null, 'Fast-bonding superglue for most hard surfaces.'],
    [78, 'AD-004', 'Bulldog Steel Superglue 3g', 13, 89, 50, 15, 'pcs', 'Bulldog', 0, null, null, 'Superglue made for metal and hard, solid surfaces.'],
    [79, 'AD-005', 'No More Nails Adhesive 30g', 13, 45, 60, 15, 'tube', 'Bostik', 0, null, null, 'Nail-free construction adhesive with strong initial grab.'],
    [80, 'AD-006', 'No More Nails Adhesive 100g', 13, 94, 40, 10, 'tube', 'Bostik', 0, null, null, 'Nail-free construction adhesive with strong initial grab.'],
    [81, 'AD-007', 'Epoxy All Purpose 35g Tube', 13, 95, 40, 10, 'set', 'Pioneer', 0, null, null, 'Two-part epoxy for general repairs.'],
    [82, 'AD-008', 'Epoxy All Purpose 1/4 Pint Set', 13, 220, 20, 5, 'set', 'Pioneer', 0, null, null, 'Two-can structural epoxy (A and B).'],
    [83, 'AD-009', 'Epoxy All Purpose 1/2 Pint Set', 13, 390, 15, 4, 'set', 'Pioneer', 0, null, null, 'Two-can structural epoxy (A and B).'],
    [84, 'AD-010', 'Durasteel Five Epoxy 15g', 13, 90, 30, 8, 'set', 'Pioneer', 0, null, null, 'Steel-filled epoxy that sets in five minutes.'],
    [85, 'AD-011', 'Durasteel Five Epoxy 35g', 13, 219, 20, 5, 'set', 'Pioneer', 0, null, null, 'Steel-filled epoxy that sets in five minutes.'],
    [86, 'AD-012', 'Elastoseal Sealant 85g Pouch', 13, 85, 40, 10, 'pouch', 'Pioneer', 0, null, null, 'Elastomeric waterproofing sealant for joints and small leaks.'],
    [87, 'AD-013', 'Elastoseal Roofing Sealant 250g Pouch', 13, 195, 30, 8, 'pouch', 'Pioneer', 0, null, null, 'Elastomeric roofing sealant for gutters, flashing and roof joints.'],
    [88, 'AD-014', 'Super Vulcaseal 1/4 Liter', 13, 260, 30, 8, 'can', 'Bostik', 0, null, null, 'All-around waterproofing sealant for roofs and gutters.'],
    [89, 'AD-015', 'Super Vulcaseal 1/2 Liter', 13, 480, 20, 5, 'can', 'Bostik', 0, null, null, 'All-around waterproofing sealant for roofs and gutters.'],
    [90, 'AD-016', 'Super Vulcaseal 1 Liter', 13, 889, 15, 4, 'can', 'Bostik', 0, null, null, 'All-around waterproofing sealant for roofs and gutters.'],
    [91, 'PA-006', 'Quick Drying Enamel White 1L', 6, 269, 30, 8, 'can', 'Boysen', 0, null, null, 'Glossy enamel for wood and metal. Dries to touch in about an hour.'],
    [92, 'PA-007', 'Quick Drying Enamel Black 1L', 6, 219, 25, 8, 'can', 'Boysen', 0, null, null, 'Glossy enamel for wood and metal.'],
    [93, 'PA-008', 'Quick Drying Enamel White 4L', 6, 949, 12, 4, 'gal', 'Boysen', 0, null, null, 'Glossy enamel for wood and metal.'],
    [94, 'MA-010', 'Portland Cement (repacked) 1kg', 9, 15, 100, 20, 'kg', 'Eagle Cement', 0, null, null, 'Repacked at the store for small patching jobs.'],
    [95, 'MA-011', 'Portland Cement (repacked) 2kg', 9, 28, 80, 20, 'pack', 'Eagle Cement', 0, null, null, 'Repacked at the store for small patching jobs.'],
    [96, 'MA-012', 'Deformed Bar 16mm × 6m', 9, 620, 120, 25, 'pcs', 'Pag-asa Steel', 0, null, null, 'ASTM A615 Grade 40 rebar for columns and beams.'],
    [97, 'PT-005', 'Cutting Disc 4" for Metal', 2, 35, 200, 40, 'pcs', 'Generic', 0, null, null, 'Thin abrasive cut-off wheel for angle grinders.'],
    [98, 'PT-006', 'Cutting Disc 4" for Metal (box of 25)', 2, 800, 10, 3, 'box', 'Generic', 0, null, null, 'Box of 25 thin cut-off wheels.'],
    [99, 'PT-007', 'Diamond Cut-off Disc 4"', 2, 90, 40, 10, 'pcs', 'MPT', 0, null, null, 'For tile, concrete and stone. Not for steel.'],
    [100, 'PT-008', 'Steel Wire Cup Brush 3"', 2, 130, 25, 6, 'pcs', 'Topgrade', 0, null, null, 'Removes rust and paint with an angle grinder.'],
    [101, 'PT-009', 'Wood Spade Bit 1/2"', 2, 65, 30, 8, 'pcs', 'Generic', 0, null, null, 'Flat bit for boring holes in wood (pambutas kahoy).'],
    [102, 'PT-010', 'Wood Spade Bit 3/4"', 2, 75, 30, 8, 'pcs', 'Generic', 0, null, null, 'Flat bit for boring holes in wood (pambutas kahoy).'],
    [103, 'PT-011', 'Wood Spade Bit 1"', 2, 90, 25, 6, 'pcs', 'Generic', 0, null, null, 'Flat bit for boring holes in wood (pambutas kahoy).'],
    [104, 'HT-007', 'Rubber Mallet 8 oz', 3, 180, 15, 4, 'pcs', 'Total', 0, null, null, 'For tapping tiles and joints without marking them.'],
    [105, 'HT-008', 'Rubber Mallet 16 oz', 3, 220, 15, 4, 'pcs', 'Total', 0, null, null, 'For tapping tiles and joints without marking them.'],
    [106, 'HT-009', 'Caulking Gun', 3, 125, 20, 5, 'pcs', 'Butterfly', 0, null, null, 'For sealant and adhesive cartridges.'],
    [107, 'HT-010', 'Aviation Snip 10"', 3, 289, 12, 4, 'pcs', 'Butterfly', 0, null, null, 'Cuts GI sheet and thin metal.'],
    [108, 'HT-011', 'Spirit Level 18"', 3, 220, 12, 4, 'pcs', 'LevelPro', 0, null, null, 'Aluminum level bar with 3 vials.'],
    [109, 'HT-012', 'Grass Cutter Nylon Line 2.4mm × 15m', 3, 60, 30, 8, 'roll', 'Powerhouse', 0, null, null, 'Round trimmer line for grass cutters.'],
    [110, 'EL-010', 'Omni LED Bulb 9W Daylight', 4, 115, 60, 15, 'pcs', 'Omni', 0, null, null, 'E27 base, about 800 lumens.'],
    [111, 'EL-011', 'Philips Essential LED Bulb 13W', 4, 152, 40, 10, 'pcs', 'Philips', 0, null, null, 'Cool daylight, E27 base.'],
    [112, 'EL-012', 'Ceiling Receptacle E27', 4, 39, 60, 15, 'pcs', 'Omni', 0, null, null, 'Bulb holder (lagayan ng bulb) for ceilings.'],
    [113, 'EL-013', 'Surface-Type Switch', 4, 65, 40, 10, 'pcs', 'Omni', 0, null, null, 'Single switch for exposed wiring.'],
    [114, 'EL-014', 'Flat Cord 16/2 (per meter)', 4, 40, 300, 60, 'm', 'Boston', 0, null, null, 'Two-wire flat cord for extensions and appliances.'],
    [115, 'EL-015', 'Speaker Wire (per meter)', 4, 20, 300, 60, 'm', 'Generic', 0, null, null, 'Two-core speaker wire, red and black.'],
    [116, 'PL-015', 'Angle Valve 1/2" Stainless', 5, 145, 30, 8, 'pcs', 'Generic', 0, null, null, 'Shut-off valve for sinks and toilets.'],
    [117, 'PL-016', 'Flexible Supply Hose 12"', 5, 65, 30, 8, 'pcs', 'Generic', 0, null, null, 'Braided stainless hose from the angle valve to the faucet or toilet.'],
    [118, 'PL-017', 'Flexible Supply Hose 18"', 5, 75, 30, 8, 'pcs', 'Generic', 0, null, null, 'Braided stainless hose from the angle valve to the faucet or toilet.'],
    [119, 'PL-018', 'Flexible Supply Hose 20"', 5, 80, 30, 8, 'pcs', 'Generic', 0, null, null, 'Braided stainless hose from the angle valve to the faucet or toilet.'],
    [120, 'PL-019', 'Flexible Supply Hose 22"', 5, 85, 30, 8, 'pcs', 'Generic', 0, null, null, 'Braided stainless hose from the angle valve to the faucet or toilet.'],
    [121, 'PL-020', 'Flexible Supply Hose 26"', 5, 95, 30, 8, 'pcs', 'Generic', 0, null, null, 'Braided stainless hose from the angle valve to the faucet or toilet.'],
    [122, 'DH-005', 'Amerilock Keyed Entry Knob AL 587 S/S', 12, 305, 10, 3, 'set', 'Amerilock', 0, null, null, 'ANSI Grade 3 keyed entry knob, stainless finish.'],
    [123, 'DH-006', 'Amerilock Keyed Entry Knob AL 5607 SSP', 12, 305, 10, 3, 'set', 'Amerilock', 0, null, null, 'ANSI Grade 3 keyed entry knob.'],
    [124, 'DH-007', 'Amerilock Privacy Lockset AL 588 SS', 12, 265, 10, 3, 'set', 'Amerilock', 0, null, null, 'Push-button privacy knob for bathrooms and bedrooms.'],
    [125, 'DH-008', 'Amerilock Handle Lock AL 3800 E', 12, 650, 6, 2, 'set', 'Amerilock', 0, null, null, 'Heavy-duty handle lockset with deadlocking latch.'],
    [126, 'DH-009', 'Topgrade Cylindrical Knob Lockset TLCK 102-AB', 12, 350, 8, 2, 'set', 'Topgrade', 0, null, null, 'Antique brass knob lockset, ANSI rated.'],
    [127, 'DH-010', 'Yale Rim Lock', 12, 930, 5, 2, 'set', 'Yale', 0, null, null, 'Surface-mounted rim lock for doors and gates.'],
    [128, 'DH-011', 'Topgrade Door Chain and Bolt TADCB-1', 12, 180, 10, 3, 'set', 'Topgrade', 0, null, null, 'Door chain guard with bolt.'],
    [129, 'DH-012', 'Yale Brass Padlock 140, 30mm', 12, 240, 8, 2, 'pcs', 'Yale', 0, null, null, 'Solid brass padlock with hardened steel shackle.'],
    [130, 'DH-013', 'Yale Brass Padlock 140, 40mm', 12, 360, 8, 2, 'pcs', 'Yale', 0, null, null, 'Solid brass padlock with hardened steel shackle.'],
    [131, 'DH-014', 'Yale Brass Padlock 140, 50mm', 12, 550, 8, 2, 'pcs', 'Yale', 0, null, null, 'Solid brass padlock with hardened steel shackle.'],
    [132, 'DH-015', 'Topgrade Combination Padlock', 12, 180, 10, 3, 'pcs', 'Topgrade', 0, null, null, '4-digit combination padlock, no key needed.'],
    [133, 'DH-016', 'Amerilock Stainless Door Hinge 4" (pair)', 12, 150, 20, 5, 'pair', 'Amerilock', 0, null, null, 'Decorative stainless butt hinge.'],
    [134, 'DH-017', 'Stanley Door Hinge 3×3" (2-pack)', 12, 250, 10, 3, 'pack', 'Stanley', 0, null, null, 'Satin brass door hinge set.'],
    [135, 'DH-018', 'Hasp and Staple 4"', 12, 150, 15, 4, 'set', 'Topgrade', 0, null, null, 'For padlocking doors, gates and cabinets.'],
    [136, 'DH-019', 'Cabinet Handle Stainless', 12, 25, 80, 20, 'pcs', 'Generic', 0, null, null, 'Stainless pull handle for cabinets and drawers.'],
    [137, 'HW-TM1', 'Tekscrew Metal 1"', 1, 2, 500, 100, 'pcs', 'Generic', 0, null, null, 'Self-drilling screw with rubber washer for steel purlins and GI sheets.'],
    [138, 'HW-TM1H', 'Tekscrew Metal 1-1/2"', 1, 3, 500, 100, 'pcs', 'Generic', 0, null, null, 'Self-drilling screw with rubber washer for steel purlins and GI sheets.'],
    [139, 'HW-TM2', 'Tekscrew Metal 2"', 1, 3.5, 500, 100, 'pcs', 'Generic', 0, null, null, 'Self-drilling screw with rubber washer for steel purlins and GI sheets.'],
    [140, 'HW-TM2H', 'Tekscrew Metal 2-1/2"', 1, 4, 500, 100, 'pcs', 'Generic', 0, null, null, 'Self-drilling screw with rubber washer for steel purlins and GI sheets.'],
    [141, 'HW-TM3', 'Tekscrew Metal 3"', 1, 5, 500, 100, 'pcs', 'Generic', 0, null, null, 'Self-drilling screw with rubber washer for steel purlins and GI sheets.'],
    [142, 'HW-TW1', 'Tekscrew Wood 1"', 1, 2, 500, 100, 'pcs', 'Generic', 0, null, null, 'Self-drilling screw with rubber washer for wood purlins and frames.'],
    [143, 'HW-TW1H', 'Tekscrew Wood 1-1/2"', 1, 2.5, 500, 100, 'pcs', 'Generic', 0, null, null, 'Self-drilling screw with rubber washer for wood purlins and frames.'],
    [144, 'HW-TW2', 'Tekscrew Wood 2"', 1, 3, 500, 100, 'pcs', 'Generic', 0, null, null, 'Self-drilling screw with rubber washer for wood purlins and frames.'],
    [145, 'HW-TW2H', 'Tekscrew Wood 2-1/2"', 1, 3.5, 500, 100, 'pcs', 'Generic', 0, null, null, 'Self-drilling screw with rubber washer for wood purlins and frames.'],
    [146, 'HW-TW3', 'Tekscrew Wood 3"', 1, 4.5, 500, 100, 'pcs', 'Generic', 0, null, null, 'Self-drilling screw with rubber washer for wood purlins and frames.'],
    [147, 'HW-CN1', 'Common Wire Nails 1" (1kg)', 1, 48, 150, 30, 'kg', 'Generic', 0, null, null, 'Bright common wire nails for general carpentry.'],
    [148, 'HW-CN1H', 'Common Wire Nails 1-1/2" (1kg)', 1, 48, 150, 30, 'kg', 'Generic', 0, null, null, 'Bright common wire nails for general carpentry.'],
    [149, 'HW-CN2H', 'Common Wire Nails 2-1/2" (1kg)', 1, 48, 150, 30, 'kg', 'Generic', 0, null, null, 'Bright common wire nails for general carpentry.'],
    [150, 'HW-CN3', 'Common Wire Nails 3" (1kg)', 1, 48, 150, 30, 'kg', 'Generic', 0, null, null, 'Bright common wire nails for general carpentry.'],
    [151, 'HW-CN4', 'Common Wire Nails 4" (1kg)', 1, 48, 150, 30, 'kg', 'Generic', 0, null, null, 'Bright common wire nails for general carpentry.'],
    [152, 'HW-KN1', 'Concrete Nails 1" (1kg)', 1, 75, 80, 20, 'kg', 'Generic', 0, null, null, 'Hardened concrete nails for masonry fastening.'],
    [153, 'HW-KN1H', 'Concrete Nails 1-1/2" (1kg)', 1, 75, 80, 20, 'kg', 'Generic', 0, null, null, 'Hardened concrete nails for masonry fastening.'],
    [154, 'HW-KN2H', 'Concrete Nails 2-1/2" (1kg)', 1, 75, 80, 20, 'kg', 'Generic', 0, null, null, 'Hardened concrete nails for masonry fastening.'],
    [155, 'HW-KN3', 'Concrete Nails 3" (1kg)', 1, 75, 80, 20, 'kg', 'Generic', 0, null, null, 'Hardened concrete nails for masonry fastening.'],
    [156, 'HW-KN4', 'Concrete Nails 4" (1kg)', 1, 75, 80, 20, 'kg', 'Generic', 0, null, null, 'Hardened concrete nails for masonry fastening.'],
    [157, 'HW-FN1', 'Finishing Nails 1" (1kg)', 1, 70, 60, 15, 'kg', 'Generic', 0, null, null, 'Small-head nails for mouldings and trim.'],
    [158, 'HW-FN1H', 'Finishing Nails 1-1/2" (1kg)', 1, 70, 60, 15, 'kg', 'Generic', 0, null, null, 'Small-head nails for mouldings and trim.'],
    [159, 'HW-FN2', 'Finishing Nails 2" (1kg)', 1, 70, 60, 15, 'kg', 'Generic', 0, null, null, 'Small-head nails for mouldings and trim.'],
    [160, 'HW-FN2H', 'Finishing Nails 2-1/2" (1kg)', 1, 70, 60, 15, 'kg', 'Generic', 0, null, null, 'Small-head nails for mouldings and trim.'],
    [161, 'HW-FN3', 'Finishing Nails 3" (1kg)', 1, 70, 60, 15, 'kg', 'Generic', 0, null, null, 'Small-head nails for mouldings and trim.'],
    [162, 'HW-UN', 'U-Nails (1kg)', 1, 75, 40, 10, 'kg', 'Generic', 0, null, null, 'Staple-shaped nails for wire and fencing.'],
    [163, 'HW-HN', 'Hardiflex Nails (1kg)', 1, 120, 40, 10, 'kg', 'Generic', 0, null, null, 'For fiber cement boards (Hardiflex).'],
    [164, 'HW-007', 'Blind Rivet 1/8" (300 pcs)', 1, 225, 20, 5, 'box', 'Ingco', 0, null, null, 'Aluminum pop rivets for sheet metal.'],
    [165, 'LW-O14', 'Ordinary Plywood 1/4" 4×8', 8, 432, 30, 8, 'sheet', 'Generic', 0, null, null, 'For cabinets, partitions and furniture.'],
    [166, 'LW-O12', 'Ordinary Plywood 1/2" 4×8', 8, 674, 30, 8, 'sheet', 'Generic', 0, null, null, 'For cabinets, partitions and furniture.'],
    [167, 'LW-O34', 'Ordinary Plywood 3/4" 4×8', 8, 1222, 30, 8, 'sheet', 'Generic', 0, null, null, 'For cabinets, partitions and furniture.'],
    [168, 'LW-M14', 'Marine Plywood 1/4" 4×8', 8, 506, 25, 6, 'sheet', 'WoodCraft', 0, null, null, 'Phenolic marine plywood for wet areas.'],
    [169, 'LW-M12', 'Marine Plywood 1/2" 4×8', 8, 790, 25, 6, 'sheet', 'WoodCraft', 0, null, null, 'Phenolic marine plywood for wet areas.'],
    [170, 'MD-001', 'Colonial Baseboard 1×4 Moulding 8ft', 8, 180, 20, 5, 'pcs', 'Local mill', 0, null, null, 'Wood moulding, 8 ft piece. 10 ft pieces available on request.'],
    [171, 'MD-002', 'Victorian Baseboard 1×6 Moulding 8ft', 8, 260, 20, 5, 'pcs', 'Local mill', 0, null, null, 'Wood moulding, 8 ft piece. 10 ft pieces available on request.'],
    [172, 'MD-003', 'Colonial Cornice 1×6 Moulding 8ft', 8, 280, 20, 5, 'pcs', 'Local mill', 0, null, null, 'Wood moulding, 8 ft piece. 10 ft pieces available on request.'],
    [173, 'MD-004', 'Victorian Cornice Moulding 8ft', 8, 240, 20, 5, 'pcs', 'Local mill', 0, null, null, 'Wood moulding, 8 ft piece. 10 ft pieces available on request.'],
    [174, 'MD-005', 'P. Cornice Moulding 8ft', 8, 220, 20, 5, 'pcs', 'Local mill', 0, null, null, 'Wood moulding, 8 ft piece. 10 ft pieces available on request.'],
    [175, 'MD-006', 'Architrave 1×3 Moulding 8ft', 8, 150, 20, 5, 'pcs', 'Local mill', 0, null, null, 'Wood moulding, 8 ft piece. 10 ft pieces available on request.'],
    [176, 'MD-007', 'Door Casing 1×3 Moulding 8ft', 8, 150, 20, 5, 'pcs', 'Local mill', 0, null, null, 'Wood moulding, 8 ft piece. 10 ft pieces available on request.'],
    [177, 'MD-008', 'Door Casing 1×2 Moulding 8ft', 8, 110, 20, 5, 'pcs', 'Local mill', 0, null, null, 'Wood moulding, 8 ft piece. 10 ft pieces available on request.'],
    [178, 'MD-009', 'Colonial Skirting Moulding 8ft', 8, 140, 20, 5, 'pcs', 'Local mill', 0, null, null, 'Wood moulding, 8 ft piece. 10 ft pieces available on request.'],
    [179, 'MD-010', 'Door Jamb 2×4 Moulding 8ft', 8, 320, 20, 5, 'pcs', 'Local mill', 0, null, null, 'Wood moulding, 8 ft piece. 10 ft pieces available on request.'],
    [180, 'MD-011', 'Door Jamb 2×6 Moulding 8ft', 8, 450, 20, 5, 'pcs', 'Local mill', 0, null, null, 'Wood moulding, 8 ft piece. 10 ft pieces available on request.'],
    [181, 'MD-012', 'Quarter Round Moulding 8ft', 8, 60, 20, 5, 'pcs', 'Local mill', 0, null, null, 'Wood moulding, 8 ft piece. 10 ft pieces available on request.'],
    [182, 'MD-013', 'Tongue and Groove Board Moulding 8ft', 8, 160, 20, 5, 'pcs', 'Local mill', 0, null, null, 'Wood moulding, 8 ft piece. 10 ft pieces available on request.'],
    [183, 'MD-014', 'V-Cut Board Moulding 8ft', 8, 160, 20, 5, 'pcs', 'Local mill', 0, null, null, 'Wood moulding, 8 ft piece. 10 ft pieces available on request.']
  ];
  /* The buying price is staff-only, so this public file doesn't carry the store's real costs: the offline
     demo uses 70% of the price. Online, signed-in staff get the real cost from the database. */
  const SEED_PRODUCTS = P.map(r => ({
    id: r[0], sku: r[1], name: r[2], catId: r[3], homeCatId: r[3], price: r[4], cost: Math.round(r[4] * 70) / 100, stock: r[5], threshold: r[6],
    unit: r[7], brand: r[8], rating: r[9], badge: r[10], orig: r[11], desc: r[12],
    location: 'Aisle ' + (((r[3] - 1) % 8) + 1) + '-' + 'ABCD'[r[0] % 4], img: ''
  }));

  // Demo accounts for the offline demo only (the site opened without a database). Their practice passwords, 'offline-'
  // and the username, never open the live site; the live accounts' passwords are kept out of this repository
  const SEED_USERS = [
    { id: 1, first: 'John Allain', last: 'Valenton', email: 'customer@vreymar.com', username: 'customer', password: 'offline-customer', contact: '09171234567', address: '123 Rizal St., Bagumbong', city: 'Caloocan City', province: 'Metro Manila', role: 'CUSTOMER', status: 'ACTIVE', createdAt: daysAgo(70) },
    { id: 2, first: 'Vince', last: 'Zuñiga', email: 'admin@vreymar.com', username: 'admin', password: 'offline-admin', contact: '09170000001', role: 'ADMIN', status: 'ACTIVE', createdAt: daysAgo(90) },
    { id: 3, first: 'Mhenald Joseph', last: 'Para-on', email: 'cashier@vreymar.com', username: 'cashier', password: 'offline-cashier', contact: '09170000002', role: 'CASHIER', status: 'ACTIVE', createdAt: daysAgo(90) },
    { id: 4, first: 'Hilario', last: 'Gonzales', email: 'inventory@vreymar.com', username: 'inventory', password: 'offline-inventory', contact: '09170000003', role: 'INVENTORY_STAFF', status: 'ACTIVE', createdAt: daysAgo(90) }
  ];

  function seedOrders(products) {
    const item = (sku, qty) => { const p = products.find(x => x.sku === sku); return { id: p.id, sku: p.sku, name: p.name, unit: p.unit, price: p.price, qty }; };
    const mk = (ref, ago, status, items, pay, slotDaysAfter, slot) => {
      const sub = items.reduce((a, i) => a + i.price * i.qty, 0);
      const fee = sub >= RULES.FREE_DELIVERY_MIN ? 0 : RULES.DELIVERY_FEE;
      const vat = sub * RULES.VAT;
      const placed = daysAgo(ago, 14, 15);
      const sched = new Date(placed); sched.setDate(sched.getDate() + slotDaysAfter);
      const flow = ['pending', 'confirmed', 'preparing', 'out', 'delivered'];
      const upto = flow.indexOf(status);
      const history = flow.slice(0, upto + 1).map((s, i) => { const t = new Date(placed); t.setHours(t.getHours() + i * 6); return { status: s, at: t.toISOString() }; });
      return {
        ref, userId: 1, method: 'delivery', customer: 'John Allain Valenton', phone: '09171234567', email: 'customer@vreymar.com',
        address: '123 Rizal St., Bagumbong, Caloocan City, Metro Manila', notes: '',
        placedAt: placed, items, subtotal: sub, promo: null, discount: 0, fee, vat, total: sub + vat + fee,
        pay, proof: pay === 'cod' ? null : { name: 'payment-proof.jpg', data: null },
        schedule: { date: sched.toISOString().slice(0, 10), slot }, status, history
      };
    };
    return [
      mk('VH-10038', 40, 'delivered', [item('PA-001', 3), item('TL-004', 2)], 'gcash', 2, '2:00 – 4:00 PM'),
      mk('VH-10042', 26, 'delivered', [item('MA-001', 4), item('MA-006', 6), item('MA-002', 80)], 'cod', 1, '10:00 – 12:00 PM'),
      mk('VH-10051', 3, 'delivered', [item('PT-002', 1), item('SF-001', 2), item('PL-005', 2)], 'maya', 1, '8:00 – 10:00 AM'),
      mk('VH-10055', 1, 'pending', [item('PL-001', 10), item('PL-006', 2), item('PL-004', 1)], 'cod', 3, '10:00 – 12:00 PM')
    ];
  }

  function seedTransactions(products) {
    // Deterministic pseudo-random walk-in sales for the last 14 days
    let s = 7; const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
    const tx = []; let n = 1000;
    const pool = products.filter(p => p.stock > 0 && p.price < 3500);
    const methods = ['cash', 'cash', 'cash', 'gcash', 'maya'];
    for (let d = 13; d >= 0; d--) {
      const count = 2 + Math.floor(rnd() * 4);
      for (let k = 0; k < count; k++) {
        const lines = 1 + Math.floor(rnd() * 3); const items = [];
        for (let j = 0; j < lines; j++) {
          const p = pool[Math.floor(rnd() * pool.length)];
          if (items.find(i => i.id === p.id)) continue;
          const qty = p.price < 50 ? 5 + Math.floor(rnd() * 20) : 1 + Math.floor(rnd() * 3);
          items.push({ id: p.id, sku: p.sku, name: p.name, unit: p.unit, price: p.price, qty, line: p.price * qty });
        }
        const sub = items.reduce((a, i) => a + i.line, 0);
        const vat = sub * RULES.VAT; const total = sub + vat;
        const pay = methods[Math.floor(rnd() * methods.length)];
        tx.push({
          ref: 'TXN-' + (++n), at: daysAgo(d, 8 + Math.floor(rnd() * 9), Math.floor(rnd() * 60)),
          customer: 'Walk-in', items, subtotal: sub, discPct: 0, discount: 0, vat, total, payMethod: pay,
          tendered: pay === 'cash' ? Math.ceil(total / 100) * 100 : total, payRef: pay === 'cash' ? '' : String(1000000000 + Math.floor(rnd() * 8999999999)),
          cashier: 'Mhenald Joseph Para-on'
        });
      }
    }
    return tx;
  }

  function seed(force) {
    if (ONLINE) { // the database is filled once with supabase/seed.sql
      if (force) console.warn('VH.seed(true) only resets the offline demo. To reset the database, run supabase/schema.sql then supabase/seed.sql in the Supabase SQL Editor.');
      return;
    }
    if (!force && read(K.version, 0) === SEED_VERSION) return;
    const products = JSON.parse(JSON.stringify(SEED_PRODUCTS));
    write(K.categories, SEED_CATEGORIES);
    write(K.products, products);
    write(K.users, SEED_USERS);
    write(K.orders, seedOrders(products));
    write(K.tx, seedTransactions(products));
    // One demo request already approved and waiting for stock (Ball Valve is out of stock)
    write(K.reps, [{
      ticket: 'REP-10001', userId: 1, customer: 'John Allain Valenton', phone: '09171234567', orderRef: 'VH-10051',
      itemId: 30, itemName: 'Ball Valve 3/4" Brass', sku: 'PL-005', qty: 1, unitPrice: 220, quote: 246.4,
      reason: 'Defective item', resolution: 'Replacement', ifUnavailable: 'wait', desc: 'Handle is loose and the valve leaks when closed.',
      status: 'waiting', filedAt: daysAgo(1, 9, 30),
      notes: [{ at: daysAgo(1, 15, 0), status: 'waiting', note: 'Approved. The replacement item is out of stock; we will send it once restocked.', by: 'Vince Zuñiga' }]
    }]);
    write(K.stocklog, []);
    write(K.held, []);
    write(K.version, SEED_VERSION);
  }

  /* ---------- catalog ---------- */
  /* ---------- product measurements (specs) ----------
     Everything Estimate AI needs to turn a project into quantities: sizes, what one unit weighs, holds or covers,
     and how many pieces come in it. Saved on the product as { length: { v: 8, u: 'ft' }, ..., note: '...' }:
     the number and unit staff typed, so it reads back the same. base() converts to one standard unit for sums.
     The database checks the same rules (vh_specs_ok in supabase/update-products.sql). */
  const SPEC_UNITS = {
    len: [['mm', 1], ['cm', 10], ['m', 1000], ['in', 25.4], ['ft', 304.8]],          // -> mm
    run: [['m', 1], ['ft', 0.3048]],                                                  // -> m
    section: [['mm²', 1]],                                                            // -> mm²
    mass: [['kg', 1], ['g', 0.001]],                                                  // -> kg
    vol: [['L', 1], ['mL', 0.001], ['cu.m', 1000]],                                   // -> L
    area: [['sqm', 1], ['sqft', 0.09290304]],                                         // -> sqm
    count: [['pcs', 1]], amp: [['A', 1]], watt: [['W', 1]]
  };
  const SPEC_FIELDS = [
    { key: 'length', label: 'Length', kind: 'len', help: 'Piece or roll length: 6 m rebar, 8 ft lumber, 150 m wire' },
    { key: 'width', label: 'Width', kind: 'len', help: 'Plywood 4 ft, tile 60 cm, roofing sheet width' },
    { key: 'height', label: 'Height', kind: 'len', help: 'Doors, hollow-block face (8 in)' },
    { key: 'thickness', label: 'Thickness', kind: 'len', help: 'Boards, tiles, sheets, hollow-block wall (4 in)' },
    { key: 'diameter', label: 'Diameter or nominal size', kind: 'len', help: 'Rebar 10 mm, pipe 1/2 in = 0.5 in, bolt M12 = 12 mm' },
    { key: 'section', label: 'Wire size', kind: 'section', help: 'Cross-section of electrical wire: 2.0, 3.5, 5.5 mm²' },
    { key: 'weight', label: 'Weight per unit', kind: 'mass', help: 'Cement bag 40 kg, tile adhesive 25 kg' },
    { key: 'volume', label: 'Volume per unit', kind: 'vol', help: 'Paint 4 L, sealant 300 mL, sand 1 cu.m' },
    { key: 'coverage', label: 'Area covered per unit', kind: 'area', help: 'One box of tiles, one can of paint for one coat, one sheet, one hollow block' },
    { key: 'run', label: 'Length covered per unit', kind: 'run', help: 'Sealant bead per tube, tape per roll' },
    { key: 'pack', label: 'Pieces per unit', kind: 'count', help: 'Pieces in one box, pack, bundle or kg' },
    { key: 'current', label: 'Current rating', kind: 'amp', help: 'Breakers and outlets: 20 A' },
    { key: 'power', label: 'Power', kind: 'watt', help: 'Bulbs, fixtures and tools: 9 W' }
  ];
  /* the measurements that matter most for each aisle, shown first when staff list an item */
  const SPEC_FOR_CAT = {
    1: ['length', 'diameter', 'pack', 'weight'], 2: ['power'], 4: ['length', 'section', 'current', 'power'], 5: ['diameter', 'length'],
    6: ['volume', 'coverage'], 8: ['length', 'width', 'thickness', 'coverage'],
    9: ['length', 'width', 'height', 'thickness', 'diameter', 'weight', 'volume', 'coverage'],
    10: ['length', 'width', 'thickness', 'pack', 'coverage', 'weight'], 11: ['length', 'width', 'thickness', 'coverage'],
    12: ['height', 'width', 'thickness'], 13: ['volume', 'weight', 'coverage', 'run']
  };
  const SPEC_MAX = 100000;
  const num = v => +(+v).toFixed(3);
  const Specs = {
    fields: SPEC_FIELDS,
    field: key => SPEC_FIELDS.find(f => f.key === key),
    units: key => { const f = Specs.field(key); return f ? SPEC_UNITS[f.kind].map(u => u[0]) : []; },
    baseUnit: key => { const f = Specs.field(key); return f ? SPEC_UNITS[f.kind][0][0] : ''; },
    suggested: catId => SPEC_FOR_CAT[catId] || [],
    /* value in the standard unit (mm, m, mm², kg, L, sqm, pcs, A, W), or null */
    base(specs, key) {
      const f = Specs.field(key), e = specs && specs[key]; if (!f || !e) return null;
      const u = SPEC_UNITS[f.kind].find(x => x[0] === e.u);
      return u && +e.v > 0 ? +e.v * u[1] : null;
    },
    text(specs, key) {
      const e = specs && specs[key], f = Specs.field(key); if (!e || !f) return '';
      let t = num(e.v) + ' ' + e.u;
      if (f.kind === 'len' && (e.u === 'in' || e.u === 'ft')) { const mm = Specs.base(specs, key); const r2 = x => +x.toFixed(2); t += ' (' + (mm >= 1000 ? r2(mm / 1000) + ' m' : mm >= 100 ? r2(mm / 10) + ' cm' : r2(mm) + ' mm') + ')'; }
      if (f.kind === 'area' && e.u === 'sqft') t += ' (' + +Specs.base(specs, key).toFixed(2) + ' sqm)';
      return t;
    },
    /* [{ key, label, text }] for every measurement the product has, in the standard order */
    list: p => SPEC_FIELDS.filter(f => p && p.specs && p.specs[f.key]).map(f => ({ key: f.key, label: f.label, text: Specs.text(p.specs, f.key) })),
    count: p => Specs.list(p).length,
    /* the aisle's key measurements this product still lacks */
    missing: p => Specs.suggested(p && p.catId).filter(k => !(p.specs && p.specs[k])),
    /* check what staff typed: { ok, specs, errors: { key: message } }. Blank fields are simply left out. */
    clean(raw) {
      const specs = {}, errors = {};
      SPEC_FIELDS.forEach(f => {
        const e = raw && raw[f.key]; if (!e || e.v === '' || e.v === null || e.v === undefined) return;
        const v = Number(e.v), u = e.u || SPEC_UNITS[f.kind][0][0];
        /* checked after rounding to 3 decimals, as saved, so the database check (above 0, below 100,000) always agrees */
        const r = isFinite(v) ? num(v) : NaN;
        if (!isFinite(v) || v <= 0) errors[f.key] = f.label + ' must be a number above 0.';
        else if (r <= 0) errors[f.key] = f.label + ' is too small: enter 0.001 or more, or pick a smaller unit.';
        else if (r >= SPEC_MAX) errors[f.key] = f.label + ' is too large: pick a bigger unit.';
        else if (!SPEC_UNITS[f.kind].some(x => x[0] === u)) errors[f.key] = 'Pick a unit for ' + f.label.toLowerCase() + '.';
        else specs[f.key] = { v: r, u };
      });
      const note = String((raw && raw.note) || '').trim();
      if (note.length > 200) errors.note = 'Keep the note under 200 characters.'; else if (note) specs.note = note;
      return { ok: !Object.keys(errors).length, specs, errors };
    }
  };

  const Catalog = {
    categories: () => read(K.categories, []),
    saveCategories: c => write(K.categories, c),
    products: () => read(K.products, []),
    saveProducts: p => write(K.products, p),
    product: id => Catalog.products().find(p => p.id === Number(id)),
    bySku: sku => Catalog.products().find(p => p.sku === sku),
    category: id => Catalog.categories().find(c => c.id === Number(id)) || { id: 0, name: 'Uncategorized', icon: '', color: 'gray' },
    /* units sold: { id: { all, month } } (month = last 30 days). Online it comes from the database's totals,
       which everyone may read; offline, or for staff before those totals exist, from the sales this account can see. */
    soldCounts() {
      if (SOLD) return SOLD;
      const u = Auth.current();
      if (ONLINE && !(u && u.role !== 'CUSTOMER')) return {}; // a customer only sees their own orders: no fair totals to show
      const since = Date.now() - 30 * 864e5, out = {};
      Reports.sales().forEach(s => s.items.forEach(i => { const o = out[i.id] = out[i.id] || { all: 0, month: 0 }; o.all += +i.qty || 0; if (new Date(s.at) >= since) o.month += +i.qty || 0; }));
      return out;
    },
    sold: id => { const c = Catalog.soldCounts()[id]; return c ? +c.all || 0 : 0; },
    soldMonth: id => { const c = Catalog.soldCounts()[id]; return c ? +c.month || 0 : 0; },
    /* items most often bought together with this one: [{ id, times }] */
    async alsoBought(id, n) {
      id = Number(id); n = n || 6;
      if (ONLINE) { try { return (await rpc('vh_also_bought', { pid: id, n })) || []; } catch (e) { const u = Auth.current(); if (!(u && u.role !== 'CUSTOMER')) return []; } }
      const t = {};
      Reports.sales().forEach(s => { if (s.items.some(i => i.id === id)) s.items.forEach(i => { if (i.id !== id) t[i.id] = (t[i.id] || 0) + 1; }); });
      return Object.entries(t).map(([k, v]) => ({ id: +k, times: v })).sort((a, b) => b.times - a.times || a.id - b.id).slice(0, n);
    },
    stockStatus(p) {
      if (p.stock <= 0) return { key: 'out', label: 'Out of stock' };
      if (p.stock <= p.threshold) return { key: 'low', label: 'Low stock' };
      return { key: 'in', label: 'In stock' };
    },
    /* Change stock and keep an audit trail (who, why, delta) */
    adjustStock(id, delta, reason, by) {
      const list = Catalog.products();
      const p = list.find(x => x.id === Number(id));
      if (!p) return null;
      const before = p.stock;
      p.stock = Math.max(0, before + delta);
      const entry = { at: new Date().toISOString(), id: p.id, sku: p.sku, name: p.name, before, after: p.stock, delta: p.stock - before, reason: reason || '', by: by || 'System' };
      if (ONLINE) {
        // The database changes the count itself (vh_adjust_stock), so two tills selling at once both count
        keepLocal(K.products, list);
        keepLocal(K.stocklog, [entry, ...read(K.stocklog, [])].slice(0, 500));
        enqueue(() => rpc('vh_adjust_stock', { pid: p.id, change: delta, why: reason || '', who: by || 'System' }), 'stock');
        return p;
      }
      Catalog.saveProducts(list);
      const log = read(K.stocklog, []);
      log.unshift(entry);
      write(K.stocklog, log.slice(0, 500));
      return p;
    },
    stockLog: () => read(K.stocklog, [])
  };
  /* Online, the database moves stock itself for orders, cancellations and POS sales (triggers in security.sql);
     this only updates the copy on screen */
  function shownStock(id, delta) {
    const list = Catalog.products(); const p = list.find(x => x.id === Number(id)); if (!p) return;
    p.stock = Math.max(0, p.stock + delta); keepLocal(K.products, list);
  }

  const CAT_COLORS = { yellow: '#E8A020', blue: '#3B82F6', green: '#22A55E', red: '#EF4444', purple: '#8B5CF6', gray: '#6B7280' };

  /* ---------- auth ---------- */
  const Auth = {
    users: () => read(K.users, []),
    saveUsers: u => write(K.users, u),
    current() {
      const id = Number(sessionStorage.getItem(K.session) || localStorage.getItem(K.session));
      const u = Auth.users().find(x => x.id === id);
      return u && u.status === 'ACTIVE' ? u : null;
    },
    /* Returns a Promise. Online, the database checks the password against its bcrypt hash (vh_login). */
    async login(identifier, password, remember) {
      if (ONLINE) {
        let r;
        try { r = await rpc('vh_login', { identifier: String(identifier || ''), pw: String(password || ''), remember: !!remember }); }
        catch (e) { return { ok: false, msg: 'Could not reach the store database. Check your connection and try again.' }; }
        if (!r || !r.ok) return { ok: false, msg: (r && r.msg) || 'Incorrect email/username or password.' };
        return { ok: true, user: Auth.startSession(r, remember) };
      }
      const idf = String(identifier || '').trim().toLowerCase();
      const u = Auth.users().find(x => x.email.toLowerCase() === idf || (x.username || '').toLowerCase() === idf);
      if (!u || u.password !== password) return { ok: false, msg: 'Incorrect email/username or password.' };
      if (u.status !== 'ACTIVE') return { ok: false, msg: 'This account is deactivated. Please contact the store.' };
      sessionStorage.setItem(K.session, u.id);
      if (remember) localStorage.setItem(K.session, u.id); else localStorage.removeItem(K.session);
      return { ok: true, user: u };
    },
    /* Online: keep the session key the database gave, and the account it belongs to */
    startSession(r, remember) {
      const u = fromRow(TABLES[K.users], r.user);
      const users = Auth.users(); const i = users.findIndex(x => x.id === u.id);
      if (i < 0) users.push(u); else users[i] = u;
      keepLocal(K.users, users);
      [sessionStorage, localStorage].forEach(s => { s.removeItem(K.session); s.removeItem(K.token); });
      const store = remember ? localStorage : sessionStorage;
      store.setItem(K.session, u.id); store.setItem(K.token, r.token);
      sessionStorage.setItem(K.session, u.id); sessionStorage.setItem(K.token, r.token);
      return u;
    },
    /* Sign in with Google or Facebook. profile = { provider, id, email, first, last, picture, token }.
       Online, the database checks the token with Google/Facebook itself (vh_social_login). */
    async socialLogin(profile, remember) {
      if (ONLINE) {
        let r;
        try { r = await rpc('vh_social_login', { provider: profile.provider, token: profile.token || '', profile: { first: profile.first || '', last: profile.last || '', picture: profile.picture || '' }, remember: !!remember }); }
        catch (e) { return { ok: false, msg: 'Could not reach the store database. Check your connection and try again.' }; }
        if (!r || !r.ok) return { ok: false, msg: (r && r.msg) || 'Sign-in failed. Try again.' };
        return { ok: true, user: Auth.startSession(r, remember), created: !!r.created };
      }
      return Auth.socialLoginOffline(profile, remember);
    },
    /* Offline demo: profile = { provider, id, email, first, last, picture }.
       Finds the account already linked to that provider id, else the one with the same email,
       else creates a customer account. Prototype only: in production Supabase Auth verifies the token. */
    socialLoginOffline(profile, remember) {
      const users = Auth.users();
      const email = String(profile.email || '').trim().toLowerCase();
      const pname = { google: 'Google', facebook: 'Facebook' }[profile.provider] || profile.provider;
      if (!email) return { ok: false, msg: `Your ${pname} account didn't share an email address. Sign up with your email instead.` };
      let u = users.find(x => x.oauth && x.oauth[profile.provider] === profile.id) || users.find(x => x.email.toLowerCase() === email);
      let created = false;
      if (!u) {
        let base = ((profile.first || '') + (profile.last || '')).replace(/[^a-z0-9]/gi, '').toLowerCase() || email.split('@')[0];
        let username = base, i = 1;
        while (users.some(x => x.username === username)) username = base + (i++);
        // a long random password: the person signs in through the provider, not with this
        const pw = Array.from(crypto.getRandomValues(new Uint8Array(18)), b => b.toString(36)).join('');
        u = { id: Math.max(0, ...users.map(x => x.id)) + 1, first: profile.first || email.split('@')[0], last: profile.last || '', email, username, password: pw,
              contact: '', address: '', city: '', province: '', role: 'CUSTOMER', status: 'ACTIVE', createdAt: new Date().toISOString() };
        users.push(u); created = true;
      }
      if (u.status !== 'ACTIVE') return { ok: false, msg: 'This account is deactivated. Please contact the store.' };
      u.oauth = Object.assign({}, u.oauth, { [profile.provider]: profile.id });
      if (profile.picture && !u.picture) u.picture = profile.picture;
      Auth.saveUsers(users);
      sessionStorage.setItem(K.session, u.id);
      if (remember) localStorage.setItem(K.session, u.id); else localStorage.removeItem(K.session);
      return { ok: true, user: u, created };
    },
    logout() {
      if (ONLINE && token()) api('rpc/vh_logout', { method: 'POST', body: {} }).catch(() => {}); // ends the session on the server too
      [sessionStorage, localStorage].forEach(s => { s.removeItem(K.session); s.removeItem(K.token); });
    },
    /* Customer changes their own password. Returns a Promise of { ok, msg }. */
    async changePassword(id, oldPw, newPw) {
      if (ONLINE) {
        try { return await rpc('vh_change_password', { uid: Number(id), old_pw: oldPw, new_pw: newPw }); }
        catch (e) { return { ok: false, msg: 'Could not reach the store database. Try again.' }; }
      }
      const u = Auth.users().find(x => x.id === Number(id));
      if (!u || u.password !== oldPw) return { ok: false, msg: 'Current password is incorrect.' };
      Auth.update(id, { password: newPw }); return { ok: true };
    },
    /* Online: the database creates the customer account and signs them in (vh_register). Returns a Promise. */
    async register(data, remember) {
      if (!ONLINE) return Auth.registerOffline(data);
      let r;
      try { r = await rpc('vh_register', { acct: { first_name: data.first.trim(), last_name: data.last.trim(), email: data.email.trim().toLowerCase(), contact: (data.contact || '').trim() }, pw: data.password, remember: !!remember }); }
      catch (e) { return { ok: false, msg: 'Could not reach the store database. Check your connection and try again.' }; }
      if (!r || !r.ok) return { ok: false, msg: (r && r.msg) || 'Could not create the account.' };
      return { ok: true, user: Auth.startSession(r, remember), signedIn: true };
    },
    registerOffline(data) {
      const users = Auth.users();
      const email = data.email.trim().toLowerCase();
      if (users.some(u => u.email.toLowerCase() === email)) return { ok: false, msg: 'An account with this email already exists.' };
      let base = (data.first + data.last).replace(/[^a-z0-9]/gi, '').toLowerCase() || email.split('@')[0];
      let username = base, i = 1;
      while (users.some(u => u.username === username)) username = base + (i++);
      const u = { id: Math.max(0, ...users.map(x => x.id)) + 1, first: data.first.trim(), last: data.last.trim(), email, username, password: data.password, contact: data.contact.trim(), address: '', city: '', province: '', role: data.role || 'CUSTOMER', status: data.status || 'ACTIVE', createdAt: new Date().toISOString() };
      users.push(u); Auth.saveUsers(users);
      return { ok: true, user: u };
    },
    update(id, patch) {
      const users = Auth.users(); const u = users.find(x => x.id === Number(id));
      if (!u) return null; Object.assign(u, patch); Auth.saveUsers(users); return u;
    },
    can(user, module) { return !!user && (ACCESS[user.role] || []).includes(module); },
    isStaff: u => !!u && u.role !== 'CUSTOMER',
    fullName: u => u ? (u.first + ' ' + u.last).trim() : '',
    initials: u => u ? ((u.first || '?')[0] + (u.last || '?')[0]).toUpperCase() : '?'
  };

  /* ---------- cart (customer storefront) ---------- */
  /* Staff and cashier accounts are for running the store; to buy something they sign in with a personal customer account */
  const STAFF_NO_SHOP = "Staff accounts can't shop or place orders. Sign out and use a personal customer account to buy.";
  const Cart = {
    items: () => read(K.cart, []),
    save: c => { write(K.cart, c); document.dispatchEvent(new CustomEvent('vh:cart')); },
    count: () => Cart.items().reduce((a, c) => a + c.qty, 0),
    add(id, qty = 1) {
      if (Auth.isStaff(Auth.current())) return { ok: false, staff: true, msg: STAFF_NO_SHOP };
      const p = Catalog.product(id); if (!p) return { ok: false, msg: 'Product not found.' };
      if (p.stock <= 0) return { ok: false, msg: p.name + ' is out of stock.' };
      const c = Cart.items(); const ex = c.find(x => x.id === p.id);
      const want = (ex ? ex.qty : 0) + qty;
      const finalQty = Math.min(want, p.stock);
      if (ex) ex.qty = finalQty; else c.push({ id: p.id, qty: finalQty });
      Cart.save(c);
      return { ok: true, capped: finalQty < want, product: p, qty: finalQty };
    },
    set(id, qty) {
      const p = Catalog.product(id); let c = Cart.items();
      if (qty <= 0) c = c.filter(x => x.id !== Number(id));
      else { const ex = c.find(x => x.id === Number(id)); if (ex) ex.qty = Math.min(qty, p ? p.stock : qty); }
      Cart.save(c);
    },
    remove: id => Cart.save(Cart.items().filter(x => x.id !== Number(id))),
    clear: () => Cart.save([]),
    /* Resolve cart lines against the live catalog */
    lines() {
      return Cart.items().map(c => { const p = Catalog.product(c.id); return p ? { ...p, qty: c.qty, line: p.price * c.qty } : null; }).filter(Boolean);
    },
    totals(promoCode, method) {
      const lines = Cart.lines();
      // every amount is rounded to the centavo, and the total is the sum of the rounded lines, so the receipt adds up
      const r2 = n => Math.round(n * 100) / 100;
      const subtotal = r2(lines.reduce((a, l) => a + l.line, 0));
      const promo = promoCode && PROMOS[promoCode] && !promoProblem(promoCode) ? PROMOS[promoCode] : null;
      const discount = promo ? r2(subtotal * promo.pct / 100) : 0;
      const after = r2(subtotal - discount);
      const fee = !lines.length || method === 'pickup' || (promo && promo.freeShip) || subtotal >= RULES.FREE_DELIVERY_MIN ? 0 : RULES.DELIVERY_FEE;
      const vat = r2(after * RULES.VAT);
      return { lines, subtotal, discount, after, fee, vat, total: r2(after + vat + fee), promo };
    }
  };

  /* ---------- online orders & deliveries ---------- */
  const ORDER_FLOW = ['pending', 'confirmed', 'preparing', 'out', 'delivered'];
  const ORDER_LABEL = { unpaid: 'Awaiting payment', pending: 'Pending confirmation', confirmed: 'Confirmed', preparing: 'Preparing items', out: 'Out for delivery', delivered: 'Delivered', cancelled: 'Cancelled' };
  const PAY_LABEL = { cod: 'Cash on delivery', gcash: 'GCash', maya: 'Maya', cash: 'Cash', cop: 'Pay at pickup' };
  const PICKUP_LABEL = { out: 'Ready for pickup', delivered: 'Picked up' };
  /* Status label that respects the order's method (delivery vs store pickup) */
  const statusLabel = (o, s) => { s = s || o.status; return (o && o.method === 'pickup' && PICKUP_LABEL[s]) || ORDER_LABEL[s]; };
  /* Delivery runs 8 AM to 4 PM only; store pickup can also use the last window before closing (6 PM) */
  const TIME_SLOTS = ['8:00 – 10:00 AM', '10:00 – 12:00 PM', '12:00 – 2:00 PM', '2:00 – 4:00 PM'];
  const PICKUP_SLOTS = [...TIME_SLOTS, '4:00 – 6:00 PM'];
  const MAX_PER_SLOT = 2;

  const Orders = {
    all: () => read(K.orders, []),
    save: o => write(K.orders, o),
    byUser: uid => Orders.all().filter(o => o.userId === Number(uid)),
    get: ref => Orders.all().find(o => o.ref === ref),
    nextRef() { const nums = Orders.all().map(o => +o.ref.split('-')[1] || 0); return 'VH-' + (Math.max(10000, ...nums) + 1); },
    /* Delivery capacity: count active orders per date/slot */
    slotLoad(date) {
      if (ONLINE) return Object.assign({}, SLOTS[date]);
      const load = {}; Orders.all().filter(o => o.status !== 'cancelled' && o.schedule && o.schedule.date === date).forEach(o => { load[o.schedule.slot] = (load[o.schedule.slot] || 0) + 1; });
      return load;
    },
    /* full only when real orders fill it: a day is full when every window is, a window when it holds MAX_PER_SLOT deliveries */
    isDateFull(date) {
      const load = Orders.slotLoad(date);
      return TIME_SLOTS.every(s => (load[s] || 0) >= MAX_PER_SLOT);
    },
    isSlotFull(date, slot) {
      return (Orders.slotLoad(date)[slot] || 0) >= MAX_PER_SLOT;
    },
    /* Returns a Promise. Online, the database numbers the order, checks prices, totals and stock, and takes the stock. */
    async place(data) {
      const user = Auth.current();
      if (Auth.isStaff(user)) return { ok: false, msg: STAFF_NO_SHOP };
      const method = data.method === 'pickup' ? 'pickup' : 'delivery';
      const t = Cart.totals(data.promoCode, method);
      if (!t.lines.length) return { ok: false, msg: 'Your cart is empty.' };
      for (const l of t.lines) { if (l.qty > l.stock) return { ok: false, msg: `Only ${qtyUnit(l.stock, l.unit)} of ${l.name} left in stock.` }; }
      const now = new Date().toISOString();
      let ref;
      if (ONLINE) {
        if (!user) return { ok: false, msg: 'Sign in to place your order.' };
        try { await queue; ref = await rpc('vh_next_ref', { kind: 'order' }); }
        catch (e) { return { ok: false, msg: /sign in/i.test(e.message) ? 'Your session has ended. Sign in again to place your order.' : 'Could not reach the store database. Check your connection and try again.' }; }
      }
      const order = {
        ref: ref || Orders.nextRef(), userId: user ? user.id : null, customer: data.name, phone: data.phone, email: data.email,
        method, address: method === 'pickup' ? 'Store pickup: ' + RULES.STORE.address : data.address, notes: data.notes || '', placedAt: now,
        items: t.lines.map(l => ({ id: l.id, sku: l.sku, name: l.name, unit: l.unit, price: l.price, qty: l.qty })),
        subtotal: t.subtotal, promo: t.promo ? data.promoCode : null, discount: t.discount, fee: t.fee, vat: t.vat, total: t.total,
        pay: data.pay, payRef: data.payRef || null, proof: data.proof || null, schedule: data.schedule, status: 'pending', history: [{ status: 'pending', at: now }]
      };
      /* Paid online through PayMongo: the order waits for payment (stock stays reserved) until the deadline */
      if (data.awaitPayMinutes) {
        order.status = 'unpaid'; order.history = [{ status: 'unpaid', at: now }];
        order.payment = { provider: 'paymongo', deadline: new Date(Date.now() + data.awaitPayMinutes * 60000).toISOString(), sessionId: null, url: null, paid: false };
      }
      if (ONLINE) {
        try { await api(TABLES[K.orders].table, { method: 'POST', body: [toRow(TABLES[K.orders], order)], prefer: 'return=minimal' }); }
        catch (e) { return { ok: false, msg: e.message }; }
        keepLocal(K.orders, [order, ...Orders.all()]);
        t.lines.forEach(l => shownStock(l.id, -l.qty));
        if (order.schedule) { const d = SLOTS[order.schedule.date] = SLOTS[order.schedule.date] || {}; d[order.schedule.slot] = (d[order.schedule.slot] || 0) + 1; }
        Cart.clear();
        return { ok: true, order };
      }
      const all = Orders.all(); all.unshift(order);
      if (!Orders.save(all)) { // proof image too large for storage, keep the filename only
        order.proof = order.proof ? { name: order.proof.name, data: null } : null;
        all[0] = order; Orders.save(all);
      }
      t.lines.forEach(l => Catalog.adjustStock(l.id, -l.qty, 'Online order ' + order.ref, order.customer));
      Cart.clear();
      return { ok: true, order };
    },
    setStatus(ref, status, by) {
      const all = Orders.all(); const o = all.find(x => x.ref === ref); if (!o) return null;
      if (o.status === status) return o;
      if (status === 'cancelled' && o.status !== 'delivered') {
        o.items.forEach(i => ONLINE ? shownStock(i.id, i.qty) : Catalog.adjustStock(i.id, i.qty, 'Cancelled order ' + o.ref, by));
        if (o.payment && o.payment.paid) o.payment.refundDue = true; // paid online: the store owes a refund
      }
      /* Delivered or picked up: the customer has paid, so the store issues an official receipt number */
      if (status === 'delivered' && !o.receipt) {
        const n = all.map(x => x.receipt ? +x.receipt.split('-')[1] || 0 : 0);
        o.receipt = 'OR-' + String(Math.max(0, ...n) + 1).padStart(6, '0');
        o.paidAt = o.paidAt || new Date().toISOString();
      }
      o.status = status; o.history.push({ status, at: new Date().toISOString(), by: by || '' });
      Orders.save(all); return o;
    },
    /* Where the order's payment stands, for staff and customer screens.
       state: 'paid' | 'verify' (cashless, staff still to check) | 'waiting' (PayMongo) | 'unpaid' | 'refund' | 'void' */
    payInfo(o) {
      const cashless = o.pay === 'gcash' || o.pay === 'maya';
      const counter = o.method === 'pickup' ? 'at pickup' : 'on delivery';
      if (o.payment && o.payment.refundDue) return { state: 'refund', text: 'Refund due' };
      if (o.status === 'cancelled') return { state: 'void', text: cashless && o.payRef ? 'Cancelled · ref ' + o.payRef : 'Cancelled, not charged' };
      if (o.receipt) return { state: 'paid', text: 'Paid · ' + o.receipt };
      if (o.status === 'delivered') return { state: 'paid', text: 'Paid' }; // older orders completed before receipt numbers
      if (o.payment && o.payment.paid) return { state: 'paid', text: 'Paid via PayMongo' };
      if (o.status === 'unpaid') return { state: 'waiting', text: 'Waiting for payment' };
      if (cashless) return o.status === 'pending' ? { state: 'verify', text: 'To verify' + (o.payRef ? ' · ref ' + o.payRef : '') } : { state: 'paid', text: 'Paid · ref ' + (o.payRef || 'n/a') };
      return { state: 'unpaid', text: 'Not yet paid (' + counter + ')' };
    },
    /* PayMongo: remember the checkout session so the customer can come back to it */
    attachPayment(ref, session) {
      const all = Orders.all(); const o = all.find(x => x.ref === ref); if (!o || !o.payment) return null;
      o.payment.sessionId = session.id; o.payment.url = session.url; Orders.save(all); return o;
    },
    /* PayMongo confirmed the payment: the order joins the normal flow as Pending Confirmation */
    markPaid(ref, info) {
      const all = Orders.all(); const o = all.find(x => x.ref === ref); if (!o || !o.payment || o.payment.paid) return o || null;
      const now = new Date().toISOString();
      o.payment = { ...o.payment, ...info, paid: true, paidAt: now };
      if (o.status === 'unpaid') { o.status = 'pending'; o.history.push({ status: 'pending', at: now, by: 'Paid via PayMongo' }); }
      else if (o.status === 'cancelled') o.payment.refundDue = true; // paid after it was cancelled: the store must refund it
      Orders.save(all); return o;
    },
    /* Time to pay ran out, or the customer gave up: cancel and release the reserved stock */
    cancelUnpaid(ref, why) {
      const o = Orders.get(ref); if (!o || o.status !== 'unpaid') return o || null;
      return Orders.setStatus(ref, 'cancelled', why || 'Payment not completed');
    },
    nextStatus(s) { const i = ORDER_FLOW.indexOf(s); return i >= 0 && i < ORDER_FLOW.length - 1 ? ORDER_FLOW[i + 1] : null; }
  };

  /* ---------- POS transactions ---------- */
  const Sales = {
    all: () => read(K.tx, []),
    save: t => write(K.tx, t),
    nextRef() { const nums = Sales.all().map(t => +t.ref.split('-')[1] || 0); return 'TXN-' + (Math.max(1000, ...nums) + 1); },
    /* A POS sale. Online it counts only once the database has it (the database lowers the stock itself),
       so the till never prints a receipt for a sale that wasn't saved. Returns { ok: true, tx } or { ok: false, msg }. */
    async record(tx) {
      tx.at = new Date().toISOString();
      if (!ONLINE) {
        const all = Sales.all(); tx.ref = Sales.nextRef();
        all.push(tx); Sales.save(all);
        tx.items.forEach(i => Catalog.adjustStock(i.id, -i.qty, 'POS sale ' + tx.ref, tx.cashier));
        return { ok: true, tx };
      }
      await queue; // earlier saves reach the database first
      pending++;
      try {
        tx.ref = Sales.nextRef();
        for (let tries = 0; ; tries++) {
          try { await api(TABLES[K.tx].table, { method: 'POST', body: [toRow(TABLES[K.tx], tx)], prefer: 'return=minimal' }); break; }
          catch (e) { // another till took this number a moment ago: use the next one
            if (e.code === '23505' && /_pkey/.test(e.message) && tries < 5) { tx.ref = 'TXN-' + ((+tx.ref.split('-')[1] || 1000) + 1); continue; }
            throw e;
          }
        }
      } catch (e) {
        return { ok: false, msg: e instanceof TypeError ? 'Could not reach the store database. Check the connection, then try again.'
          : e.code === '23505' && /_pkey/.test(e.message) ? 'Other tills were saving sales at the same moment. Try again.' : e.message };
      } finally { pending--; }
      keepLocal(K.tx, [...Sales.all().filter(x => x.ref !== tx.ref), tx]);
      tx.items.forEach(i => shownStock(i.id, -i.qty));
      return { ok: true, tx };
    },
    held: () => read(K.held, []),
    saveHeld: h => write(K.held, h)
  };

  /* ---------- replacements / returns ----------
     Flow (Final Defense, Fig. 7.5 / Table 22–23):
       customer submits -> system checks eligibility (ineligible requests are not filed)
       -> pending -> admin reviews -> rejected | approved
       approved replacement -> stock check -> processing (stock reserved) | waiting (Waiting for Stock)
       waiting -> customer may switch to refund at any time; after STOCK_WAIT_DAYS the store refunds
       approved refund -> refunding -> completed */
  const REP_LABEL = { pending: 'Pending review', rejected: 'Rejected', waiting: 'Waiting for stock', processing: 'Replacement being prepared', refunding: 'Refund processing', completed: 'Completed' };
  const Replacements = {
    all: () => read(K.reps, []),
    save: r => write(K.reps, r),
    byUser: uid => Replacements.all().filter(r => r.userId === Number(uid)),
    label: s => REP_LABEL[s] || s,
    /* Units of an order line that can still be claimed, and whether the window is open */
    eligibility(order, itemId) {
      if (!order || order.status !== 'delivered') return { ok: false, msg: 'Only delivered or picked-up orders can be claimed.' };
      const done = order.history.find(h => h.status === 'delivered');
      const days = done ? (Date.now() - new Date(done.at)) / 86400000 : 0;
      if (days > RULES.RETURN_DAYS) return { ok: false, msg: `The ${RULES.RETURN_DAYS}-day replacement window for this order closed on ${fmtDate(new Date(new Date(done.at).getTime() + RULES.RETURN_DAYS * 86400000))}.` };
      const item = order.items.find(i => i.id === Number(itemId));
      if (!item) return { ok: false, msg: 'Item not found in this order.' };
      const claimed = Replacements.all().filter(r => r.orderRef === order.ref && r.itemId === item.id && r.status !== 'rejected').reduce((a, r) => a + r.qty, 0);
      const left = item.qty - claimed;
      if (left <= 0) return { ok: false, msg: 'All units of this item already have a request.' };
      return { ok: true, left, item, daysLeft: Math.max(0, Math.ceil(RULES.RETURN_DAYS - days)) };
    },
    /* Quotation: what the customer gets back if refunded (item price incl. VAT) */
    quote: (unitPrice, qty) => Math.round(unitPrice * qty * (1 + RULES.VAT) * 100) / 100,
    /* Returns a Promise. Online, the database gives the request number. */
    async file(data) {
      let ticket = null;
      if (ONLINE) {
        try { ticket = await rpc('vh_next_ref', { kind: 'rep' }); }
        catch (e) { return { ok: false, msg: 'Could not reach the store database. Try again.' }; }
      }
      const all = Replacements.all();
      ticket = ticket || 'REP-' + String(10001 + all.length);
      const rec = { ticket, ...data, quote: Replacements.quote(data.unitPrice, data.qty), status: 'pending', filedAt: new Date().toISOString(), notes: [] };
      all.unshift(rec); Replacements.save(all); return rec;
    },
    setStatus(ticket, status, note, by) {
      const all = Replacements.all(); const r = all.find(x => x.ticket === ticket); if (!r) return null;
      r.status = status; r.notes.push({ at: new Date().toISOString(), status, note: note || '', by: by || '' });
      Replacements.save(all); return r;
    },
    /* Admin approves: refunds go straight to refunding; replacements check stock */
    approve(ticket, note, by) {
      const r = Replacements.all().find(x => x.ticket === ticket); if (!r) return null;
      if (r.resolution === 'Refund') return Replacements.setStatus(ticket, 'refunding', note, by);
      const p = Catalog.product(r.itemId);
      if (p && p.stock >= r.qty) {
        Catalog.adjustStock(r.itemId, -r.qty, 'Replacement ' + ticket, by);
        return Replacements.setStatus(ticket, 'processing', note, by);
      }
      if (r.ifUnavailable === 'refund') return Replacements.setStatus(ticket, 'refunding', (note ? note + ' ' : '') + 'Replacement out of stock. Refunding as you requested.', by);
      return Replacements.setStatus(ticket, 'waiting', (note ? note + ' ' : '') + 'Approved. The replacement item is out of stock; we will send it once restocked.', by);
    },
    /* Stock arrived for a waiting request */
    fulfil(ticket, by) {
      const r = Replacements.all().find(x => x.ticket === ticket); const p = Catalog.product(r.itemId);
      if (!p || p.stock < r.qty) return { ok: false, msg: `Only ${p ? p.stock : 0} in stock. Still waiting.` };
      Catalog.adjustStock(r.itemId, -r.qty, 'Replacement ' + ticket, by);
      Replacements.setStatus(ticket, 'processing', 'Stock arrived. Your replacement is being prepared.', by);
      return { ok: true };
    },
    switchToRefund(ticket, by) {
      const all = Replacements.all(); const r = all.find(x => x.ticket === ticket);
      if (!r || r.status !== 'waiting') return null;
      r.resolution = 'Refund'; r.status = 'refunding';  // one save, so the database sees a single allowed change
      r.notes.push({ at: new Date().toISOString(), status: 'refunding', note: 'Customer chose a refund instead of waiting for stock.', by: by || '' });
      Replacements.save(all); return r;
    },
    waitingDays: r => { const n = [...r.notes].reverse().find(x => x.status === 'waiting'); return n ? Math.floor((Date.now() - new Date(n.at)) / 86400000) : 0; }
  };

  /* ---------- reports helpers ---------- */
  const Reports = {
    /* Unified sale records: POS transactions + online orders that are paid.
       An online order becomes a sale when the money is in: cash collected on delivery/pickup (receipt issued),
       GCash/Maya checked and confirmed by staff, or paid through PayMongo. It is dated by when it was paid. */
    sales() {
      const pos = Sales.all().map(t => ({ ref: t.ref, at: t.at, channel: 'In-store', customer: t.customer, items: t.items, subtotal: t.subtotal - (t.discount || 0), total: t.total, pay: t.payMethod }));
      const paidAt = o => {
        if (o.paidAt) return o.paidAt;
        if (o.payment && o.payment.paidAt) return o.payment.paidAt;
        const h = o.history.find(x => x.status === (o.status === 'delivered' && !['gcash', 'maya'].includes(o.pay) ? 'delivered' : 'confirmed'));
        return h ? h.at : o.placedAt;
      };
      const online = Orders.all().filter(o => Orders.payInfo(o).state === 'paid').map(o => ({ ref: o.ref, at: paidAt(o), channel: 'Online', customer: o.customer, items: o.items, subtotal: o.subtotal - (o.discount || 0), total: o.total, pay: o.pay, status: o.status, receipt: o.receipt || null }));
      return pos.concat(online).sort((a, b) => new Date(b.at) - new Date(a.at));
    }
  };

  /* ---------- CSV export ---------- */
  function downloadCSV(filename, rows) {
    // a cell that starts with = + - or @ would run as a formula in Excel: a leading ' keeps it as plain text
    const csv = rows.map(r => r.map(v => { let s = String(v == null ? '' : v); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s) && !/^[-+]?\d+(\.\d+)?$/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  }

  seed(false);

  /* Pages wait for this before they draw anything: it resolves once the database tables are loaded */
  const ready = ONLINE ? load().catch(err => { showDbDown(err); return new Promise(() => {}); }) : Promise.resolve();
  /* Warn before leaving while saves are still on their way to the database */
  global.addEventListener('beforeunload', e => { if (pending > 0) { e.preventDefault(); e.returnValue = ''; } });

  global.VH = {
    ready, online: ONLINE, pendingSaves: () => pending, flush: () => queue, watch,
    K, RULES, PROMOS, promoProblem, ROLES, ACCESS, CAT_COLORS, ORDER_FLOW, ORDER_LABEL, PAY_LABEL, TIME_SLOTS, PICKUP_SLOTS, statusLabel,
    read, write, seed, peso, pesoShort, qtyUnit, unitFor, esc, fmtDate, fmtDateTime, fmtLongDate, daysAgo, downloadCSV,
    Catalog, Specs, Auth, Cart, Orders, Sales, Replacements, Reports
  };
})(window);
