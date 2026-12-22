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

  function toast(msg, type, corner) {
    // a problem with what's being done in an open dialog shows in that dialog, beside its buttons, instead of covering them
    const dlg = !corner && (type === 'danger' || type === 'warn') && [...document.querySelectorAll('.modal-overlay.open')].pop();
    const foot = dlg && dlg.querySelector('.modal-foot');
    if (foot) {
      footMsg(dlg);
      const s = document.createElement('span'); s.className = 'foot-msg ' + type; s.setAttribute('role', 'alert'); s.textContent = msg;
      foot.prepend(s); return;
    }
    let w = document.querySelector('.toast-wrap');
    if (!w) { w = document.createElement('div'); w.className = 'toast-wrap'; w.setAttribute('aria-live', 'polite'); document.body.appendChild(w); }
    const t = document.createElement('div'); t.className = 'toast' + (type ? ' ' + type : ''); t.textContent = msg; w.appendChild(t);
    setTimeout(() => t.remove(), 3000);
  }
  /* a dialog's message goes away once something in it is changed, or when it closes */
  function footMsg(m) { const s = m && m.querySelector('.modal-foot .foot-msg'); if (s) s.remove(); }
  ['input', 'change'].forEach(t => document.addEventListener(t, e => { if (e.target.closest) footMsg(e.target.closest('.modal-overlay.open')); }, true));
  /* Dialogs: opening one moves keyboard focus into it (a [data-autofocus] control, else the first field, else the close button);
     closing it hands focus back to whatever opened it */
  const openers = new Map(), onClose = new Map();
  /* when each dialog opened: a click on the backdrop right after is the second click of a double-click
     on the button that opened it, not a request to close */
  const openedAt = new WeakMap();
  const justOpened = m => Date.now() - (openedAt.get(m) || 0) < 400;
  function openModal(id) {
    const m = document.getElementById(id); if (m.classList.contains('open')) return;
    openers.set(m, document.activeElement);
    m.classList.add('open'); openedAt.set(m, Date.now());
    const f = m.querySelector('[data-autofocus]') || m.querySelector('.modal-body input:not([type=hidden]):not(:disabled),.modal-body select:not(:disabled),.modal-body textarea:not(:disabled)') || m.querySelector('.modal-x');
    if (f) f.focus();
  }
  function closeModal(id) {
    const m = typeof id === 'string' ? document.getElementById(id) : id; if (!m || !m.classList.contains('open')) return;
    m.classList.remove('open'); footMsg(m);
    const o = openers.get(m); openers.delete(m);
    const a = document.activeElement; // inside the dialog, or nowhere after a click on the backdrop
    if (o && (!a || a === document.body || m.contains(a))) {
      const back = () => { const t = o.isConnected ? o : twin(o); if (t) t.focus({ preventScroll: !o.isConnected }); };
      back();
      // a save usually redraws the list right after, replacing the button that opened the dialog: move to its new copy
      setTimeout(() => { const n = document.activeElement; if (!o.isConnected && (!n || n === document.body)) back(); }, 0);
    }
    const f = onClose.get(m); if (f) { onClose.delete(m); f(); }
  }
  /* the same control after a redraw: same tag, id and data-* attributes */
  function twin(el) {
    const at = [...el.attributes].filter(x => x.name === 'id' || x.name.startsWith('data-'));
    if (!at.length) return null;
    try { return document.querySelector(el.tagName.toLowerCase() + at.map(x => `[${x.name}="${CSS.escape(x.value)}"]`).join('')); } catch (e) { return null; }
  }
  document.addEventListener('click', e => {
    if (e.target.classList && e.target.classList.contains('modal-overlay') && !justOpened(e.target)) closeModal(e.target);
    const c = e.target.closest && e.target.closest('[data-close]'); if (c) closeModal(c.dataset.close);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { const m = [...document.querySelectorAll('.modal-overlay.open')].pop(); if (m) closeModal(m); }
    if (e.key === 'Tab') trapTab(e);
  });
  /* Tab and Shift+Tab stay inside the open dialog, so keyboard focus can't wander to the page behind it */
  function trapTab(e) {
    const m = [...document.querySelectorAll('.modal-overlay.open')].pop(); if (!m) return;
    const f = [...m.querySelectorAll('a[href],button,input,select,textarea,[tabindex]')].filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1], a = document.activeElement;
    if (!m.contains(a)) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
  }
  /* tabs say which one is selected, not only show it */
  function tabAria() {
    document.querySelectorAll('.tabs').forEach(list => {
      list.setAttribute('role', 'tablist');
      const tabs = [...list.querySelectorAll('.tab')];
      const sync = () => tabs.forEach(t => { t.setAttribute('role', 'tab'); t.setAttribute('aria-selected', t.classList.contains('on') ? 'true' : 'false'); });
      sync(); tabs.forEach(t => new MutationObserver(sync).observe(t, { attributes: true, attributeFilter: ['class'] }));
    });
  }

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
      ok.onclick = () => { if (!justOpened(m)) done(true); }; m.querySelector('#cf-no').onclick = () => done(false); // a double-click can't confirm by itself
      onClose.set(m, () => res(false)); // Escape or a click outside counts as Cancel
      openers.set(m, document.activeElement);
      // a destructive action starts on Cancel, so a stray Enter (or a scanner's) can't delete or clear anything
      m.classList.add('open'); openedAt.set(m, Date.now()); (danger && !info ? m.querySelector('#cf-no') : ok).focus();
    });
  }

  /* Change password: staff have no account page, so it opens from the account menu in the top bar.
     The database checks the current password (vh_change_password); a new one needs 8+ characters with a number and a symbol. */
  function passwordDlg(user) {
    let m = document.getElementById('pw-dlg');
    const $ = id => m.querySelector('#' + id), F = ['pw-cur', 'pw-new', 'pw-new2'];
    const err = (id, msg) => { const i = $(id); $(id + '-e').textContent = msg || ''; if (msg) i.setAttribute('aria-invalid', 'true'); else i.removeAttribute('aria-invalid'); };
    if (!m) {
      m = document.createElement('div'); m.className = 'modal-overlay'; m.id = 'pw-dlg';
      m.innerHTML = `<form class="modal" style="width:440px" role="dialog" aria-modal="true" aria-labelledby="pw-t" novalidate>
        <div class="modal-head"><span class="modal-title" id="pw-t">Change password</span><button type="button" class="modal-x" data-close="pw-dlg" aria-label="Close">✕</button></div>
        <div class="modal-body" style="display:grid;gap:14px">
          <input type="text" id="pw-user" autocomplete="username" hidden/>
          <div><label class="label" for="pw-cur">Current password</label><input class="input" id="pw-cur" type="password" autocomplete="current-password" aria-describedby="pw-cur-e" data-autofocus/><div class="field-err" id="pw-cur-e"></div></div>
          <div><label class="label" for="pw-new">New password</label><input class="input" id="pw-new" type="password" autocomplete="new-password" aria-describedby="pw-new-h pw-new-e"/><div class="hint" id="pw-new-h">At least 8 characters, with a number and a symbol.</div><div class="field-err" id="pw-new-e"></div></div>
          <div><label class="label" for="pw-new2">Confirm new password</label><input class="input" id="pw-new2" type="password" autocomplete="new-password" aria-describedby="pw-new2-e"/><div class="field-err" id="pw-new2-e"></div></div>
          <label class="check"><input type="checkbox" id="pw-show"/>Show passwords</label>
        </div>
        <div class="modal-foot"><button type="button" class="btn btn-ghost" data-close="pw-dlg">Cancel</button><button type="submit" class="btn btn-primary" id="pw-save">Change password</button></div>
      </form>`;
      document.body.appendChild(m);
      m.addEventListener('input', e => { if (F.includes(e.target.id) && e.target.hasAttribute('aria-invalid')) err(e.target.id, ''); });
      $('pw-show').onchange = e => F.forEach(id => { $(id).type = e.target.checked ? 'text' : 'password'; });
      m.firstElementChild.onsubmit = async e => {
        e.preventDefault();
        const btn = $('pw-save'); if (btn.classList.contains('is-loading')) return;
        const cur = $('pw-cur').value, nw = $('pw-new').value, nw2 = $('pw-new2').value;
        let first = null; const fail = (id, msg) => { err(id, msg); first = first || id; };
        F.forEach(id => err(id, ''));
        if (!cur) fail('pw-cur', 'Enter your current password.');
        if (!nw) fail('pw-new', 'Enter a new password.');
        else if (nw.length < 8 || !/\d/.test(nw) || !/[^A-Za-z0-9]/.test(nw)) fail('pw-new', 'Too weak. Use at least 8 characters, with a number and a symbol.');
        else if (nw === cur) fail('pw-new', 'Choose a password different from your current one.');
        if (nw && nw2 !== nw) fail('pw-new2', nw2 ? "The new passwords don't match." : 'Type the new password again.');
        if (first) return $(first).focus();
        btn.classList.add('is-loading');
        const r = await Auth.changePassword(user.id, cur, nw); // checked by the database
        btn.classList.remove('is-loading');
        if (!r || !r.ok) {
          const msg = (r && r.msg) || 'Could not change the password. Try again.';
          if (/current/i.test(msg)) { err('pw-cur', msg); $('pw-cur').select(); $('pw-cur').focus(); }
          else if (/characters/i.test(msg)) { err('pw-new', msg); $('pw-new').focus(); }
          else toast(msg, 'danger');
          return;
        }
        closeModal(m); F.forEach(id => { $(id).value = ''; });
        toast('Password changed. Use the new one the next time you sign in.', 'success');
      };
    }
    F.forEach(id => { $(id).value = ''; $(id).type = 'password'; err(id, ''); });
    $('pw-show').checked = false; $('pw-user').value = user.username || user.email || '';
    openModal('pw-dlg');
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
          <div class="tb-menu" id="tb-menu"><button type="button" id="tb-pw">Change password</button><hr/><button type="button" id="tb-logout" style="color:var(--danger)">Sign out</button></div></div></div>`;
    sb.after(tb);
    // skip link: the first Tab stop, so keyboard users can jump past the menu
    const skip = document.createElement('a'); skip.className = 'skip-link'; skip.href = '#main'; skip.textContent = 'Skip to content';
    skip.onclick = e => { const m = document.getElementById('main'); if (!m) return; e.preventDefault(); m.tabIndex = -1; m.focus(); };
    document.body.prepend(skip);
    tabAria();
    // signed out or deactivated in another tab: leave the portal the next time this tab is used
    const recheck = () => { if (!Auth.current()) location.replace('../login.html?next=' + encodeURIComponent('admin/' + page)); };
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) recheck(); });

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
    // focus goes back to the account button when the dialog closes, not to the hidden menu item
    document.getElementById('tb-pw').onclick = () => { setMenu(false); ub.focus(); passwordDlg(user); };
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
  const TILES = { 1: 'steel', 2: 'pvc', 3: 'copper', 4: 'safety', 5: 'pvc', 6: 'moss', 7: 'safety', 8: 'lumber', 9: 'concrete', 10: 'clay', 11: 'steel', 12: 'lumber', 13: 'safety' };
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
  document.addEventListener('vh:dberror', e => toast('Couldn\'t save to the database: ' + e.detail.message, 'danger', true));
  window.Admin = { init, live, toast, openModal, closeModal, confirm: confirmDlg, topChips, setTheme, fadeRow, tileOf };
})();

/* The live site's free Netlify plan pins a badge to the bottom right of every page: html.nf-badge lets admin.css
   move our own bottom controls (messages, pop-ups, the POS charge button) above it */
(() => {
  const on = () => document.documentElement.classList.add('nf-badge');
  if (/\.netlify\.app$/.test(location.hostname)) on();
  else document.addEventListener('DOMContentLoaded', () => { if (document.querySelector('script[data-nf-variant],#nl-badge-frame')) on(); });
})();
