/* Vreymar Hardware, staff portal shell (role-based sidebar, guard, helpers) */
(function () {
  'use strict';
  const { Auth, Orders, Replacements, Catalog, ACCESS, ROLES, esc } = VH;

  const I = d => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = {
    dash: I('<path d="M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z"/>'),
    pos: I('<path d="M3 4h18v12H3zM8 20h8M12 16v4"/>'),
    orders: I('<path d="M1 6h13v10H1zM14 10h4l4 3v3h-8M5 19a2 2 0 1 0 0-.1M18 19a2 2 0 1 0 0-.1"/>'),
    inv: I('<path d="M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10"/>'),
    rep: I('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
    users: I('<path d="M9 11a4 4 0 1 0 0-.1M2 21c0-4 3-6 7-6s7 2 7 6M17 11a3 3 0 1 0 0-.1M22 20c0-3-2-5-5-5"/>'),
    store: I('<path d="M3 9l2-5h14l2 5M3 9h18v11H3zM9 20v-6h6v6"/>')
  };
  const MODULES = [
    { key: 'dashboard', href: 'index.html', icon: IC.dash, label: 'Dashboard' },
    { key: 'pos', href: 'pos.html', icon: IC.pos, label: 'Point of sale' },
    { key: 'orders', href: 'orders.html', icon: IC.orders, label: 'Orders & deliveries', badge: () => Orders.all().filter(o => o.status === 'pending').length + Replacements.all().filter(r => r.status === 'pending').length },
    { key: 'inventory', href: 'inventory.html', icon: IC.inv, label: 'Products & stock', badge: () => Catalog.products().filter(p => p.stock <= p.threshold).length },
    { key: 'reports', href: 'reports.html', icon: IC.rep, label: 'Reports' },
    { key: 'users', href: 'users.html', icon: IC.users, label: 'Manage users' }
  ];

  function toast(msg, type) {
    let w = document.querySelector('.toast-wrap');
    if (!w) { w = document.createElement('div'); w.className = 'toast-wrap'; w.setAttribute('aria-live', 'polite'); document.body.appendChild(w); }
    const t = document.createElement('div'); t.className = 'toast' + (type ? ' ' + type : ''); t.textContent = msg; w.appendChild(t);
    setTimeout(() => t.remove(), 3000);
  }
  /* Dialogs: opening one moves keyboard focus into it (a [data-autofocus] control, else the first field, else the close button);
     closing it hands focus back to whatever opened it */
  const openers = new Map(), onClose = new Map();
  function openModal(id) {
    const m = document.getElementById(id); if (m.classList.contains('open')) return;
    openers.set(m, document.activeElement);
    m.classList.add('open');
    const f = m.querySelector('[data-autofocus]') || m.querySelector('.modal-body input:not([type=hidden]):not(:disabled),.modal-body select:not(:disabled),.modal-body textarea:not(:disabled)') || m.querySelector('.modal-x');
    if (f) f.focus();
  }
  function closeModal(id) {
    const m = typeof id === 'string' ? document.getElementById(id) : id; if (!m || !m.classList.contains('open')) return;
    m.classList.remove('open');
    const o = openers.get(m); openers.delete(m);
    const a = document.activeElement; // inside the dialog, or nowhere after a click on the backdrop
    if (o && o.isConnected && (!a || a === document.body || m.contains(a))) o.focus();
    const f = onClose.get(m); if (f) { onClose.delete(m); f(); }
  }
  document.addEventListener('click', e => {
    if (e.target.classList && e.target.classList.contains('modal-overlay')) closeModal(e.target);
    const c = e.target.closest && e.target.closest('[data-close]'); if (c) closeModal(c.dataset.close);
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { const m = [...document.querySelectorAll('.modal-overlay.open')].pop(); if (m) closeModal(m); } });

  /* Confirm dialog that returns a Promise<boolean>. With info set it is a plain notice: one button, no Cancel. */
  function confirmDlg(title, msg, okLabel, danger, info) {
    return new Promise(res => {
      let m = document.getElementById('confirm-dlg');
      if (!m) {
        m = document.createElement('div'); m.className = 'modal-overlay'; m.id = 'confirm-dlg';
        m.innerHTML = `<div class="modal" style="width:400px" role="alertdialog" aria-modal="true" aria-labelledby="cf-t" aria-describedby="cf-m"><div class="modal-body" style="text-align:center;padding:28px">
          <div class="modal-title" id="cf-t"></div>
          <p class="muted" style="font-size:13.5px;margin:8px 0 20px;line-height:1.55" id="cf-m"></p>
          <div style="display:flex;gap:10px;justify-content:center"><button class="btn btn-ghost" id="cf-no">Cancel</button><button class="btn" id="cf-ok"></button></div></div></div>`;
        document.body.appendChild(m);
      }
      m.querySelector('#cf-t').textContent = title; m.querySelector('#cf-m').textContent = msg;
      m.querySelector('#cf-no').style.display = info ? 'none' : '';
      const ok = m.querySelector('#cf-ok'); ok.textContent = okLabel || 'Confirm'; ok.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');
      const done = v => { onClose.delete(m); closeModal(m); res(v); };
      ok.onclick = () => done(true); m.querySelector('#cf-no').onclick = () => done(false);
      onClose.set(m, () => res(false)); // Escape or a click outside counts as Cancel
      openers.set(m, document.activeElement);
      m.classList.add('open'); ok.focus();
    });
  }

  function init(moduleKey, title) {
    const user = Auth.current();
    const page = location.pathname.split('/').pop() || 'index.html';
    if (!user) { location.replace('../login.html?next=' + encodeURIComponent('admin/' + page)); return null; }
    if (!Auth.isStaff(user)) {
      document.body.innerHTML = `<div class="noaccess"><h2>Staff only</h2><p class="muted">The staff portal is for Vreymar employees. You're signed in as a customer.</p><div style="margin-top:18px;display:flex;gap:10px;justify-content:center"><a class="btn btn-primary" href="../home.html">Go to store</a><a class="btn btn-ghost" href="../login.html" onclick="VH.Auth.logout()">Switch account</a></div></div>`;
      return null;
    }
    const allowed = ACCESS[user.role] || [];

    // sidebar: the modules this role can open, then the storefront link at the bottom
    let nav = '';
    MODULES.forEach(m => {
      if (!allowed.includes(m.key)) return;
      const b = m.badge ? m.badge() : 0;
      nav += `<a class="sb-item${m.key === moduleKey ? ' on' : ''}" href="${m.href}" data-mod="${m.key}"${m.key === moduleKey ? ' aria-current="page"' : ''}><span class="ni">${m.icon}</span>${m.label}${b ? `<span class="sb-badge">${b}</span>` : ''}</a>`;
    });
    const sb = document.createElement('nav'); sb.id = 'sidebar';
    sb.innerHTML = `<a class="sb-logo" href="index.html"><div class="sb-mark" aria-hidden="true">V</div><div><div class="sb-name">Vreymar</div><div class="sb-sub">Staff portal</div></div></a>
      <div class="sb-nav">${nav}<div class="sb-gap"></div><a class="sb-item" href="../home.html" target="_blank" rel="noopener"><span class="ni">${IC.store}</span>View online store</a></div>
      <div class="sb-foot"><span>v1.0</span><span id="sb-clock"></span></div>`;
    document.body.prepend(sb);

    const tb = document.createElement('header'); tb.id = 'topbar';
    tb.innerHTML = `<div class="tb-left"><button class="burger" id="burger" aria-label="Menu"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>${document.querySelector('main h1') ? `<span class="page-title">${esc(title)}</span>` : `<h1 class="page-title">${esc(title)}</h1>`}</div>
      <div class="tb-right"><span id="tb-extra" style="display:flex;gap:8px"></span><span class="chip">Main store · Bagumbong</span><button class="theme-btn" type="button" data-theme-toggle aria-label="Switch colour theme"><span class="ic-swap ic-moon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z"/></svg></span><span class="ic-swap ic-sun"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg></span></button>
        <div class="tb-user" id="tb-user"><button type="button" class="tb-user-btn" id="tb-user-btn" aria-haspopup="true" aria-expanded="false" aria-controls="tb-menu" aria-label="Account: ${esc(Auth.fullName(user))}, ${ROLES[user.role]}"><span class="avatar" aria-hidden="true">${esc(Auth.initials(user))}</span><span><span class="tb-uname">${esc(Auth.fullName(user))}</span><span class="tb-urole">${ROLES[user.role]}</span></span></button>
          <div class="tb-menu" id="tb-menu"><button type="button" id="tb-logout" style="color:var(--danger)">Sign out</button></div></div></div>`;
    sb.after(tb);

    document.getElementById('burger').onclick = () => document.body.classList.toggle('sb-open');
    const ub = document.getElementById('tb-user-btn'), menu = document.getElementById('tb-menu');
    const setMenu = open => { menu.classList.toggle('open', open); ub.setAttribute('aria-expanded', open ? 'true' : 'false'); };
    ub.onclick = () => setMenu(!menu.classList.contains('open'));
    document.addEventListener('click', e => {
      if (document.body.classList.contains('sb-open') && !e.target.closest('#sidebar') && !e.target.closest('#burger')) document.body.classList.remove('sb-open');
      if (!e.target.closest('#tb-user')) setMenu(false);
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && menu.classList.contains('open')) { setMenu(false); ub.focus(); } });
    document.getElementById('tb-logout').onclick = () => { Auth.logout(); location.href = '../login.html'; };
    const clock = () => { const el = document.getElementById('sb-clock'); if (el) el.textContent = new Date().toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit' }); };
    clock(); setInterval(clock, 15000);

    if (moduleKey && !allowed.includes(moduleKey)) {
      document.getElementById('main').innerHTML = `<div class="noaccess"><h2>No access</h2><p class="muted">Your role (${ROLES[user.role]}) can't open this module. Ask an Admin if you need access.</p><a class="btn btn-primary" href="index.html" style="margin-top:16px">Back to dashboard</a></div>`;
      return null;
    }
    // on a phone the last tab can sit past the edge: fade that edge so it reads as "more this way"
    document.querySelectorAll('#main .tabs').forEach(fadeRow);
    return user;
  }

  function topChips(html) { const el = document.getElementById('tb-extra'); if (el) el.innerHTML = html; }

  /* theme: light or dark, remembered per device; the toggle icons blur across */
  function setTheme(t) { document.documentElement.dataset.theme = t; try { localStorage.setItem('vh-theme', t); } catch (e) {} }
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-theme-toggle]')) setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); });
  /* rows that scroll sideways fade out at whichever edge still has more */
  function fadeRow(el) {
    if (!el || el.dataset.fade) return; el.dataset.fade = '1'; el.classList.add('fade-x');
    const upd = () => { const max = el.scrollWidth - el.clientWidth - 2; el.classList.toggle('mid', el.scrollLeft > 2); el.classList.toggle('at-end', el.scrollLeft >= max); };
    el.addEventListener('scroll', upd, { passive: true }); window.addEventListener('resize', upd); upd();
  }
  /* each category sits on the colour of its material (same map as the storefront) */
  const TILES = { 1: 'steel', 2: 'pvc', 3: 'copper', 4: 'safety', 5: 'pvc', 6: 'moss', 7: 'safety', 8: 'lumber', 9: 'concrete', 10: 'clay', 11: 'steel', 12: 'lumber', 13: 'safety', 14: 'safety' };
  const tileOf = id => TILES[id] || 'concrete';
  /* Live updates: the page redraws when another device changes orders, sales or stock.
     A new online order pops up a notice for staff who handle orders. */
  function live(redraw) {
    const user = Auth.current(); if (!user || !VH.online) return;
    VH.watch();
    const baseTitle = document.title; let unseen = 0;
    document.addEventListener('vh:remote', e => {
      const { changed, added } = e.detail;
      // sidebar counts
      MODULES.forEach(m => {
        const a = m.badge && document.querySelector(`#sidebar [data-mod="${m.key}"]`); if (!a) return;
        const n = m.badge(); let el = a.querySelector('.sb-badge');
        if (n && !el) { el = document.createElement('span'); el.className = 'sb-badge'; a.appendChild(el); }
        if (el) { if (n) el.textContent = n; else el.remove(); }
      });
      const fresh = (added[VH.K.orders] || []).map(ref => Orders.get(ref)).filter(Boolean);
      if (fresh.length && Auth.can(user, 'orders')) {
        fresh.forEach(o => notice(o));
        if (document.hidden || !document.hasFocus()) { unseen += fresh.length; document.title = '(' + unseen + ') New order · ' + baseTitle; }
      }
      const reps = (added[VH.K.reps] || []).length;
      if (reps && Auth.can(user, 'orders')) toast(reps === 1 ? 'New replacement request' : reps + ' new replacement requests');
      if (typeof redraw === 'function') redraw(changed, added);
    });
    window.addEventListener('focus', () => { unseen = 0; document.title = baseTitle; });
  }
  function notice(o) {
    let w = document.querySelector('.toast-wrap');
    if (!w) { w = document.createElement('div'); w.className = 'toast-wrap'; w.setAttribute('aria-live', 'polite'); document.body.appendChild(w); }
    const t = document.createElement('a'); t.className = 'toast success live-note'; t.href = 'orders.html#' + encodeURIComponent(o.ref);
    t.innerHTML = `<b>New order ${esc(o.ref)}</b><span>${esc(o.customer)} · ${VH.peso(o.total)} · ${o.method === 'pickup' ? 'Pickup' : 'Delivery'}</span>`;
    w.appendChild(t); setTimeout(() => t.remove(), 9000);
  }
  document.addEventListener('vh:dberror', e => toast('Couldn\'t save to the database: ' + e.detail.message, 'danger'));
  window.Admin = { init, live, toast, openModal, closeModal, confirm: confirmDlg, topChips, setTheme, fadeRow, tileOf };
})();
