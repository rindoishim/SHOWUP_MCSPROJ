/* PayMongo checkout for GCash and Maya.
   Talks to the Supabase Edge Function in supabase/functions/paymongo, which holds the secret key.
   Needs store.js and payment-config.js loaded first.

   Flow: Place order -> order saved as "Awaiting Payment" (stock reserved) -> customer is sent to PayMongo
   -> pays in GCash/Maya -> comes back to cart.html -> we ask PayMongo if it was paid -> order moves to
   "Pending Confirmation". If the time limit passes first, the order is cancelled, the PayMongo session is
   expired so it can no longer be paid, and the stock goes back. */
(function (global) {
  const cfg = global.VH_PAY || {};
  const { Orders } = global.VH;

  async function call(body) {
    const res = await fetch(cfg.paymongoFunctionUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + cfg.supabaseAnonKey, apikey: cfg.supabaseAnonKey },
      body: JSON.stringify(body)
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || 'Payment service error (' + res.status + ').');
    return json;
  }

  const Pay = {
    enabled: () => Boolean(cfg.paymongoFunctionUrl && cfg.supabaseAnonKey),
    minutes: () => Number(cfg.payMinutes) > 0 ? Number(cfg.payMinutes) : 15,

    /* Create a PayMongo checkout for an order that is awaiting payment; returns { id, url } */
    create(order) {
      const back = location.href.split(/[?#]/)[0];
      return call({
        action: 'create', ref: order.ref, amount: order.total, method: order.pay, returnUrl: back,
        items: order.items.map(i => ({ name: i.name, qty: i.qty })),
        customer: { name: order.customer, email: order.email, phone: order.phone }
      });
    },
    status: id => call({ action: 'status', id }),
    expire: id => call({ action: 'expire', id }),

    /* Ask PayMongo about an order and update it. Returns 'paid' | 'unpaid' | 'expired' | 'none' */
    async check(ref) {
      const o = Orders.get(ref);
      if (!o || !o.payment || !o.payment.sessionId) return 'none';
      if (o.payment.paid) return 'paid';
      const s = await Pay.status(o.payment.sessionId);
      if (s.paid) { Orders.markPaid(ref, { paymentId: s.paymentId, method: s.method, livemode: s.livemode }); return 'paid'; }
      return s.status === 'expired' ? 'expired' : 'unpaid';
    },

    /* Cancel an unpaid order: expire its PayMongo session first so it can't be paid afterwards.
       If PayMongo says it was already paid, keep the order and mark it paid instead. */
    async cancel(ref, why) {
      const o = Orders.get(ref);
      if (!o || o.status !== 'unpaid') return o ? o.status : null;
      if (o.payment && o.payment.sessionId && Pay.enabled()) {
        const s = await Pay.expire(o.payment.sessionId);
        if (s.paid) { Orders.markPaid(ref, { paymentId: s.paymentId, method: s.method, livemode: s.livemode }); return 'paid'; }
      }
      Orders.cancelUnpaid(ref, why);
      return 'cancelled';
    },

    /* Cancel every order whose time to pay has run out. Call on page load. */
    async sweep() {
      const late = Orders.all().filter(o => o.status === 'unpaid' && o.payment && new Date(o.payment.deadline) <= new Date());
      let changed = 0;
      for (const o of late) {
        try { await Pay.cancel(o.ref, 'Not paid within ' + Pay.minutes() + ' minutes'); changed++; }
        catch (e) { /* offline or service down: try again on the next page load */ }
      }
      return changed;
    },

    /* "mm:ss" left to pay, or '' when the time is up */
    timeLeft(o) {
      const ms = o && o.payment ? new Date(o.payment.deadline) - Date.now() : 0;
      if (ms <= 0) return '';
      const s = Math.ceil(ms / 1000);
      return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    }
  };

  global.VH.Pay = Pay;
})(window);
