/* Vreymar Hardware, storefront shell: navbar, footer, toast, product card */
(function () {
  'use strict';
  const { Auth, Cart, Catalog, CAT_COLORS, RULES, esc, peso } = VH;
  const page = document.body.dataset.page || '';
  /* Staff accounts can browse the storefront but not shop: the cart and customer account pages send them to the staff portal */
  let staff = false; // set once the accounts are loaded (VH.ready, below)

  /* one line-icon family: round caps, stroke width set in CSS from the text weight (--stroke) */
  const ICON = {
    search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    cart: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h2.2l2.1 11.2a1.8 1.8 0 0 0 1.8 1.5h8.7a1.8 1.8 0 0 0 1.8-1.4L21 8H6"/><circle cx="9.5" cy="20.5" r="1"/><circle cx="17.5" cy="20.5" r="1"/></svg>',
    menu: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
    moon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z"/></svg>',
    sun: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>'
  };
  /* theme toggle: the two icons cross-fade with a blur instead of snapping */
  const themeBtn = () => `<button class="theme-btn" type="button" data-theme-toggle aria-label="${document.documentElement.dataset.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}"><span class="ic-swap ic-moon">${ICON.moon}</span><span class="ic-swap ic-sun">${ICON.sun}</span></button>`;
  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('vh-theme', t); } catch (e) {}
    document.querySelectorAll('[data-theme-toggle]').forEach(b => b.setAttribute('aria-label', t === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'));
  }
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-theme-toggle]')) setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); });

  const LINKS = [
    ['home', 'home.html', 'Home'],
    ['products', 'products.html', 'Products'],
    ['estimate', 'estimate.html', 'Estimate AI'],
    ['about', 'about.html', 'About us']
  ];

  /* The nav bar is drawn at once, so every page opens with its header. Its account part (the cart, Sign in or the
     account menu) needs the signed-in account from the database, so it is added once the data has loaded; until then
     the right-hand controls hold their place unseen (.nav-wait), so they appear together and nothing shifts. */
  /* the product list has its own search box (.page-search) and searches in place, so only it fills in ?q */
  const ownSearch = !!document.querySelector('.page-search');
  const q0 = ownSearch ? (new URLSearchParams(location.search).get('q') || '') : '';
  const searchForm = cls => `<form class="${cls}" action="products.html" role="search">
        ${ICON.search}<input type="search" name="q" placeholder="Search products…" aria-label="Search products" value="${esc(q0)}"/>
      </form>`;
  const navLink = (cls, [k, href, label]) => `<a class="${cls}${page === k ? ' active' : ''}" href="${href}"${page === k ? ' aria-current="page"' : ''}>${label}</a>`;
  function renderNav() {
    const nav = document.createElement('nav');
    nav.className = 'nav nav-wait';
    nav.setAttribute('aria-label', 'Main');
    nav.innerHTML = `
      <a class="nav-logo" href="home.html" aria-label="Vreymar Hardware home">
        <div class="nav-logo-mark" aria-hidden="true">V</div>
        <div class="nav-logo-text">Vreymar<small>Hardware</small></div>
      </a>
      <div class="nav-links">${LINKS.map(l => navLink('nav-link', l)).join('')}</div>
      ${searchForm('nav-search')}
      ${ownSearch ? '' : `<a class="nav-icon-btn nav-find" href="products.html#search" aria-label="Search products">${ICON.search}</a>`}
      ${themeBtn()}
      <button class="nav-burger" id="nav-burger" type="button" aria-label="Menu" aria-expanded="false" aria-controls="nav-drawer">${ICON.menu}</button>`;
    document.body.prepend(nav);
    // skip link: the first Tab stop, so keyboard users can jump past the menu to the page itself
    const skip = document.createElement('a'); skip.className = 'skip-link'; skip.href = '#main'; skip.textContent = 'Skip to content';
    skip.onclick = e => { const m = document.querySelector('main'); if (!m) return; e.preventDefault(); m.tabIndex = -1; m.focus(); };
    document.body.prepend(skip);

    /* the phone menu opens with the product search (the product list has its own box), then the pages */
    const drawer = document.createElement('div');
    drawer.className = 'nav-drawer'; drawer.id = 'nav-drawer';
    drawer.innerHTML = (ownSearch ? '' : searchForm('drawer-search')) + LINKS.map(l => navLink('', l)).join('');
    nav.after(drawer);

    const burger = document.getElementById('nav-burger');
    const setDrawer = open => { drawer.classList.toggle('open', open); burger.setAttribute('aria-expanded', open); };
    burger.onclick = () => setDrawer(!drawer.classList.contains('open'));
    /* Escape or a tap outside closes it, like the account menu */
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && drawer.classList.contains('open')) { setDrawer(false); burger.focus(); } });
    document.addEventListener('click', e => { if (drawer.classList.contains('open') && !e.target.closest('#nav-drawer,#nav-burger')) setDrawer(false); });
  }

  function renderAccount() {
    const nav = document.querySelector('.nav'); if (!nav) return;
    const user = Auth.current();
    const userHtml = user ? `
      <div class="nav-user" id="nav-user" tabindex="0" role="button" aria-haspopup="true" aria-expanded="false" aria-label="Account menu">
        <div class="avatar">${esc(Auth.initials(user))}</div>
        <span class="nav-user-name">${esc(user.first)}</span>
        <div class="user-menu" id="user-menu">
          <div class="um-head"><strong>${esc(Auth.fullName(user))}</strong><span>${esc(VH.ROLES[user.role])} · ${esc(user.email)}</span></div>
          ${staff ? '<a href="admin/index.html">Staff portal</a>' : `<a href="account.html">My account</a>
          <a href="account.html#orders">My orders</a>
          <a href="account.html#replacements">Replacements</a>`}
          <button class="danger" id="nav-logout">Sign out</button>
        </div>
      </div>` : `<a class="btn-signin" href="login.html">Sign in</a>`;
    document.getElementById('nav-burger').insertAdjacentHTML('beforebegin',
      (staff ? '' : `<a class="nav-icon-btn" href="cart.html" aria-label="Cart">${ICON.cart}<span class="cart-count" id="cart-badge" hidden>0</span></a>`) + userHtml);
    document.getElementById('nav-drawer').insertAdjacentHTML('beforeend', user
      ? `${staff ? '<a href="admin/index.html">Staff portal</a>' : '<a href="account.html">My account</a>'}<a href="#" id="drawer-logout" style="color:var(--danger)">Sign out</a>`
      : '<a href="login.html">Sign in</a>');
    const nu = document.getElementById('nav-user');
    if (nu) {
      const um = document.getElementById('user-menu');
      const setMenu = open => { um.classList.toggle('open', open); nu.setAttribute('aria-expanded', open); };
      nu.addEventListener('click', e => { if (!e.target.closest('.user-menu')) setMenu(!um.classList.contains('open')); });
      nu.addEventListener('keydown', e => {
        if ((e.key === 'Enter' || e.key === ' ') && e.target === nu) { e.preventDefault(); setMenu(!um.classList.contains('open')); if (um.classList.contains('open')) { const first = um.querySelector('a,button'); if (first) first.focus(); } }
        if (e.key === 'Escape') { setMenu(false); nu.focus(); }
      });
      document.addEventListener('click', e => { if (!e.target.closest('#nav-user')) setMenu(false); });
    }
    const out = () => { Auth.logout(); location.href = 'login.html'; };
    const lo = document.getElementById('nav-logout'); if (lo) lo.onclick = out;
    const dl = document.getElementById('drawer-logout'); if (dl) dl.onclick = e => { e.preventDefault(); out(); };
    syncBadge();
    if (staff) {
      const bar = document.createElement('div'); bar.className = 'staff-bar'; bar.setAttribute('role', 'status');
      bar.innerHTML = `<span><b>Staff view.</b> You're signed in as ${esc(VH.ROLES[user.role])}, so shopping is turned off. Use a personal customer account to buy.</span><a href="admin/index.html">Back to staff portal</a>`;
      document.body.appendChild(bar);
    }
    nav.classList.remove('nav-wait');
  }

  function syncBadge(bump) {
    const b = document.getElementById('cart-badge'); if (!b) return;
    const n = Cart.count();
    b.textContent = n; b.hidden = !n; // an empty cart shows no badge
    b.closest('a').setAttribute('aria-label', n ? 'Cart, ' + n + (n === 1 ? ' item' : ' items') : 'Cart');
    if (bump) { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }
  }
  document.addEventListener('vh:cart', () => syncBadge(true));
  window.addEventListener('storage', e => { if (e.key === VH.K.cart) syncBadge(); });

  function renderFooter() {
    const S = RULES.STORE;
    /* phone numbers and the email are links, so a phone can call or write straight away */
    const tel = n => `<a href="tel:${esc(String(n).replace(/[^\d+]/g, ''))}">${esc(n)}</a>`;
    const f = document.createElement('footer');
    f.className = 'footer';
    f.innerHTML = `
      <div class="container">
        <div class="footer-grid">
          <div>
            <h4>Vreymar Hardware</h4><p class="f-desc">Construction, electrical, and plumbing supplies for homeowners and contractors in Bagumbong, Caloocan City, serving the community for over 30 years.</p>
          </div>
          <div><h4>Shop</h4><ul class="f-links">
            <li><a href="products.html">All products</a></li>
            <li><a href="products.html?cat=9">Masonry & Steel</a></li>
            <li><a href="products.html?cat=4">Electrical</a></li>
            <li><a href="products.html?cat=5">Plumbing</a></li>
            <li><a href="estimate.html">Estimate AI</a></li></ul></div>
          <div><h4>Account</h4><ul class="f-links">
            <li><a href="account.html">My account</a></li>
            <li><a href="account.html#orders">My orders</a></li>
            <li><a href="account.html#replacements">Replacements</a></li>
            <li><a href="about.html#policy">Return policy</a></li>
            <li><a href="about.html#terms">Terms & Conditions</a></li></ul></div>
          <div><h4>Visit us</h4><div class="f-contact">
            <div>${esc(S.address)}</div>
            <div><strong>${tel(S.phone)}</strong> · ${tel(S.mobile)}</div>
            <div><a href="mailto:${esc(S.email)}">${esc(S.email)}</a></div>
            <div>${esc(S.hours)}</div></div></div>
        </div>
        <div class="f-name" aria-hidden="true">Vreymar<span>.</span></div>
        <div class="footer-bottom">
          <span>© ${new Date().getFullYear()} Vreymar Hardware. All rights reserved.</span>
          <a href="admin/index.html">Staff portal</a>
        </div>
      </div>`;
    document.body.appendChild(f);
  }

  /* toast */
  function toast(msg, type) {
    let wrap = document.querySelector('.toast-wrap');
    if (!wrap) { wrap = document.createElement('div'); wrap.className = 'toast-wrap'; wrap.setAttribute('aria-live', 'polite'); document.body.appendChild(wrap); }
    const t = document.createElement('div');
    t.className = 'toast' + (type ? ' ' + type : ''); t.textContent = msg;
    wrap.appendChild(t);
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 260); }, 2800);
  }

  /* modal helpers */
  /* modal helpers: opening moves focus into the dialog, Tab stays inside it, closing hands focus back to what opened it */
  const modalOpeners = new Map();
  function openModal(id) {
    const m = document.getElementById(id); if (!m) return;
    if (!m.classList.contains('open')) modalOpeners.set(m, document.activeElement);
    m.classList.add('open'); document.body.style.overflow = 'hidden';
    const into = () => { if (m.classList.contains('open') && !m.contains(document.activeElement)) { const box = m.querySelector('.modal') || m; box.tabIndex = -1; box.focus({ preventScroll: true }); } };
    into(); requestAnimationFrame(into);
  }
  function closeModal(id) {
    const m = document.getElementById(id); if (!m) return;
    m.classList.remove('open'); if (!document.querySelector('.modal-overlay.open')) document.body.style.overflow = '';
    const o = modalOpeners.get(m), a = document.activeElement; modalOpeners.delete(m);
    if (o && o.isConnected && o !== document.body && (!a || a === document.body || m.contains(a))) o.focus({ preventScroll: true });
  }
  document.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const m = [...document.querySelectorAll('.modal-overlay.open,[aria-modal="true"].open')].pop(); if (!m) return;
    const f = [...m.querySelectorAll('a[href],button,input,select,textarea,[tabindex]')].filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
    if (!f.length) { e.preventDefault(); return; }
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey ? i <= 0 : (i === f.length - 1 || (i === -1 && !m.contains(document.activeElement)))) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
  });
  document.addEventListener('click', e => {
    if (e.target.classList && e.target.classList.contains('modal-overlay') && !e.target.dataset.static) closeModal(e.target.id);
    const x = e.target.closest && e.target.closest('[data-close]'); if (x) closeModal(x.dataset.close);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { const m = [...document.querySelectorAll('.modal-overlay.open')].pop(); if (m && !m.dataset.static) closeModal(m.id); } });

  /* product visuals: specimen tiles take the colour of the material */
  const TILES = { 1: 'steel', 2: 'pvc', 3: 'copper', 4: 'safety', 5: 'pvc', 6: 'moss', 7: 'safety', 8: 'lumber', 9: 'concrete', 10: 'clay', 11: 'steel', 12: 'lumber', 13: 'safety' };
  const tileOf = catId => TILES[catId] || 'concrete';
  /* photo slots: set p.img in the catalog, or map a SKU in assets/js/photos.js */
  const photoOf = p => { const v = p.img || (window.VH_PHOTOS && (VH_PHOTOS[p.sku] || VH_PHOTOS['cat-' + p.catId])) || ''; return Array.isArray(v) ? v[0] || '' : v; };
  function tint(p) { const c = CAT_COLORS[Catalog.category(p.catId).color] || '#6B7280'; return `background:linear-gradient(135deg,${c}22,${c}08)`; }
  /* one icon family (24px grid, 2px stroke, square caps) */
  const ico = d => `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">${d}</svg>`;
  const ICONS = { plus: ico('<path d="M12 5v14M5 12h14"/>'), check: ico('<path d="M5 12.5l4.5 4.5L19 7.5"/>') };

  /* A card shows what a buyer decides on: the item, its price, and stock only when it matters.
     No invented ratings or "best seller" tags; a sale shows as the struck-through old price. */
  function productCard(p) {
    const cat = Catalog.category(p.catId);
    const st = Catalog.stockStatus(p);
    const inCart = Cart.items().some(c => c.id === p.id);
    const ph = photoOf(p); const img = ph ? `<img src="${esc(ph)}" alt="" loading="lazy" onerror="this.remove()"/>` : '';
    const stock = st.key === 'out' ? 'Out of stock' : st.key === 'low' ? 'Only ' + esc(VH.qtyUnit(p.stock, p.unit)) + ' left' : '';
    return `<article class="p-card${st.key === 'out' ? ' is-out' : ''}" data-id="${p.id}" tabindex="0">
      <div class="p-img" data-tile="${tileOf(p.catId)}">${img}${window.Art ? Art.cat(p.catId) : ''}</div>
      <div class="p-body">
        <div class="p-cat">${esc(cat.name)}</div>
        <div class="p-name">${esc(p.name)}</div>
        <div class="p-sku">${esc(p.brand || '')}</div>
        <div class="p-bottom">
          <div><div class="p-price">${peso(p.price)} <small>/${esc(p.unit)}</small></div>${p.orig ? `<span class="p-orig">Was ${peso(p.orig)}</span>` : ''}</div>
          <button class="p-add${inCart ? ' added' : ''}" data-add="${p.id}" ${st.key === 'out' ? 'disabled' : ''} aria-label="${inCart ? 'Add another' : 'Add'} ${esc(p.name)} to cart">${inCart ? ICONS.check : ICONS.plus}</button>
        </div>
        ${stock ? `<div class="p-stock ${st.key}">${stock}</div>` : ''}
      </div>
    </article>`;
  }
  function addToCart(id, qty) {
    const r = Cart.add(id, qty || 1);
    if (!r.ok) return toast(r.msg, 'danger'), r;
    toast(r.capped ? `Only ${VH.qtyUnit(r.product.stock, r.product.unit)} available. Cart updated.` : `${r.product.name} added to cart`, r.capped ? 'warn' : 'success');
    return r;
  }
  /* re-render-safe pop on the button that was pressed */
  function popAdded(id) {
    requestAnimationFrame(() => document.querySelectorAll(`[data-add="${id}"]`).forEach(b => { b.classList.remove('just-added'); void b.offsetWidth; b.classList.add('just-added'); }));
  }
  /* brief loading state on a committing button, then run the action */
  function busy(btn, fn, ms) {
    if (!btn || btn.classList.contains('is-loading')) return;
    btn.classList.add('is-loading'); btn.setAttribute('aria-busy', 'true');
    setTimeout(async () => { try { await fn(); } finally { btn.classList.remove('is-loading'); btn.removeAttribute('aria-busy'); } }, ms || 450);
  }
  /* highlight a value that just changed */
  function flash(el) { if (!el) return; el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
  function stars() { return ''; }

  /* rows that scroll sideways fade out at whichever edge has more */
  function fadeRow(el) {
    if (!el || el.dataset.fade) return; el.dataset.fade = '1'; el.classList.add('fade-x');
    const upd = () => { const max = el.scrollWidth - el.clientWidth - 2; el.classList.toggle('mid', el.scrollLeft > 2); el.classList.toggle('at-end', el.scrollLeft >= max); };
    el.addEventListener('scroll', upd, { passive: true }); window.addEventListener('resize', upd); upd();
  }

  /* scroll reveal */
  function reveal() {
    const els = document.querySelectorAll('.reveal');
    if (!('IntersectionObserver' in window)) return els.forEach(e => e.classList.add('visible'));
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('visible'); io.unobserve(e.target); } }), { threshold: .08, rootMargin: '0px 0px -30px 0px' });
    els.forEach(e => io.observe(e));
  }

  document.documentElement.classList.add('js');
  /* the nav bar now; its account part (renderAccount) once the data is loaded */
  if (!document.body.hasAttribute('data-nonav')) renderNav();
  VH.ready.then(() => {
    staff = Auth.isStaff(Auth.current());
    if (staff && (page === 'cart' || page === 'account')) { location.replace('admin/index.html'); return; }
    if (!document.body.hasAttribute('data-nonav')) renderAccount();
    if (!document.body.hasAttribute('data-nofooter')) renderFooter();
  });
  /* a save that didn't reach the database */
  document.addEventListener('vh:dberror', e => toast('Couldn\'t save to the database: ' + e.detail.message, 'danger'));
  // pages draw their content after the data loads, so look for .reveal blocks after that
  const domReady = new Promise(r => document.readyState !== 'loading' ? r() : document.addEventListener('DOMContentLoaded', r));
  Promise.all([VH.ready, domReady]).then(() => setTimeout(reveal, 0));

  /* Form errors, each under its own field and all at once; the first one gets the focus, scrolled into view.
     errs: [{ input, msg, after, focus, watch }]
       input  the control that's wrong: red border, aria-invalid, and the message is read out with it
       after  where the message goes (default: right after the input, or after its password box)
       focus  what gets the focus (default: input)   watch  what clears the message once used (default: input)
     summary (optional): an element near the submit button that says how many are left.
     Returns the number of errors. */
  const errSummary = new WeakMap();
  function describe(el, id, on) {
    const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter(x => x && x !== id);
    if (on) ids.push(id);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' ')); else el.removeAttribute('aria-describedby');
  }
  function recount(scope) {
    const s = errSummary.get(scope); if (!s) return;
    const n = scope.querySelectorAll('.err-msg[data-err]').length;
    s.textContent = !n ? '' : n === 1 ? 'One detail needs fixing. It\u2019s marked above.' : n + ' details need fixing. They\u2019re marked above.';
  }
  function clearOne(m, inp) {
    if (!m.isConnected) return; // already cleared, or replaced by a newer check
    m.remove();
    if (inp) { inp.classList.remove('error'); inp.removeAttribute('aria-invalid'); describe(inp, m.id, false); }
  }
  function clearErrors(scope) {
    scope.querySelectorAll('.err-msg[data-err]').forEach(m => clearOne(m, scope.querySelector('[aria-describedby~="' + m.id + '"]')));
    recount(scope);
  }
  function fieldErrors(scope, errs, summary) {
    if (summary) errSummary.set(scope, summary);
    clearErrors(scope);
    errs.forEach((e, i) => {
      const inp = e.input, after = e.after || (inp && (inp.closest('.pw') || inp)); if (!after) return;
      const m = document.createElement('p');
      m.className = 'err-msg show'; m.dataset.err = ''; m.id = (inp && inp.id ? inp.id : (scope.id || 'form') + '-' + i) + '-err';
      m.textContent = e.msg;
      after.insertAdjacentElement('afterend', m);
      if (inp) { inp.classList.add('error'); inp.setAttribute('aria-invalid', 'true'); describe(inp, m.id, true); }
      const w = e.watch || inp; if (!w) return;
      const off = () => { clearOne(m, inp); recount(scope); };
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(w.tagName)) { w.addEventListener('input', off, { once: true }); w.addEventListener('change', off, { once: true }); }
      else w.addEventListener('click', off, { once: true });
    });
    recount(scope);
    const f = errs.length && (errs[0].focus || errs[0].input);
    if (f) { f.focus({ preventScroll: true }); f.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
    return errs.length;
  }

  window.UI = { toast, openModal, closeModal, productCard, addToCart, popAdded, busy, flash, stars, tint, syncBadge, ICONS, tileOf, photoOf, fadeRow, setTheme, ICON, fieldErrors, clearErrors };
})();

/* The live site's free Netlify plan pins a badge to the bottom right of every page: html.nf-badge lets site.css
   move our own bottom controls (toasts, the buy bar, the filter panel) above it */
(() => {
  const on = () => document.documentElement.classList.add('nf-badge');
  if (/\.netlify\.app$/.test(location.hostname)) on();
  else document.addEventListener('DOMContentLoaded', () => { if (document.querySelector('script[data-nf-variant],#nl-badge-frame')) on(); });
})();
