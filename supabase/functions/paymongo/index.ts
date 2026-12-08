// PayMongo checkout for Vreymar Hardware (Supabase Edge Function, Deno).
//
// The PayMongo SECRET key lives here as a Supabase secret (PAYMONGO_SECRET_KEY) and never reaches the browser.
// The website calls this function with one of three actions:
//   { action: 'create', ref, amount, method, items, customer, returnUrl }  -> { id, url }
//   { action: 'status', id }                                               -> { status, paid, paymentId, amount, method }
//   { action: 'expire', id }                                               -> { status, paid }
//
// Prototype note: the amount comes from the browser because the prototype keeps its orders in the
// browser. Once orders are stored in Supabase, look the order up here and use its saved total instead.
// Setup steps: README.md, "GCash and Maya payments (PayMongo)".

const API = 'https://api.paymongo.com/v1/checkout_sessions';
const SECRET = Deno.env.get('PAYMONGO_SECRET_KEY') ?? '';
// Comma-separated list of site addresses allowed to receive the customer back after paying,
// e.g. "http://localhost:8080,https://rindoishim.github.io"
const SITES = (Deno.env.get('SITE_URLS') ?? '').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean);

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

async function paymongo(path: string, method: string, body?: unknown) {
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: 'Basic ' + btoa(SECRET + ':'), 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, json };
}

// Reduce a checkout session to what the website needs
function summary(session: any) {
  const a = session?.attributes ?? {};
  const pay = (a.payments ?? []).find((p: any) => p?.attributes?.status === 'paid');
  return {
    status: a.status ?? 'unknown',          // active | expired
    paid: Boolean(pay),
    paymentId: pay?.id ?? null,
    amount: pay ? pay.attributes.amount / 100 : null,
    method: pay?.attributes?.source?.type ?? null,
    livemode: a.livemode ?? null,
  };
}

const ID = /^cs_[A-Za-z0-9]+$/;

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  if (!SECRET) return reply({ error: 'PAYMONGO_SECRET_KEY is not set on the server.' }, 500);

  let b: any;
  try { b = await req.json(); } catch { return reply({ error: 'Invalid JSON.' }, 400); }

  if (b.action === 'create') {
    const ref = String(b.ref ?? '');
    const amount = Math.round(Number(b.amount) * 100); // pesos -> centavos
    const method = b.method === 'maya' ? 'paymaya' : b.method === 'gcash' ? 'gcash' : '';
    const back = String(b.returnUrl ?? '');
    if (!/^VH-\d{1,9}$/.test(ref)) return reply({ error: 'Invalid order reference.' }, 400);
    if (!method) return reply({ error: 'Payment method must be gcash or maya.' }, 400);
    if (!Number.isInteger(amount) || amount < 2000 || amount > 10_000_000_00) return reply({ error: 'Invalid amount.' }, 400);
    if (!/^https?:\/\//.test(back) || (SITES.length && !SITES.some(s => back.startsWith(s + '/')))) {
      return reply({ error: 'This site is not in SITE_URLS.' }, 400);
    }
    const sep = back.includes('?') ? '&' : '?';
    const items = Array.isArray(b.items) ? b.items : [];
    const desc = items.map((i: any) => `${Number(i.qty) || 1} × ${String(i.name ?? '').slice(0, 60)}`).join(', ').slice(0, 250);
    const c = b.customer ?? {};
    const r = await paymongo('', 'POST', {
      data: {
        attributes: {
          // One line for the whole order, so promos, delivery and VAT always add up to the order total
          line_items: [{ name: `Vreymar Hardware order ${ref}`, description: desc || undefined, amount, currency: 'PHP', quantity: 1 }],
          payment_method_types: [method],
          reference_number: ref,
          description: `Order ${ref}`,
          show_line_items: true,
          send_email_receipt: Boolean(c.email),
          billing: c.email ? { name: String(c.name ?? '').slice(0, 100), email: String(c.email).slice(0, 100), phone: String(c.phone ?? '').slice(0, 20) } : undefined,
          success_url: `${back}${sep}pay=done&ref=${ref}`,
          cancel_url: `${back}${sep}pay=back&ref=${ref}`,
          metadata: { order_ref: ref },
        },
      },
    });
    if (!r.ok) return reply({ error: r.json?.errors?.[0]?.detail ?? `PayMongo error ${r.status}` }, 502);
    return reply({ id: r.json.data.id, url: r.json.data.attributes.checkout_url });
  }

  if (b.action === 'status' || b.action === 'expire') {
    const id = String(b.id ?? '');
    if (!ID.test(id)) return reply({ error: 'Invalid checkout session id.' }, 400);
    if (b.action === 'expire') {
      // Fails with 400 if the customer already paid or is paying right now; the status below tells which
      await paymongo(`/${id}/expire`, 'POST');
    }
    const r = await paymongo(`/${id}`, 'GET');
    if (!r.ok) return reply({ error: r.json?.errors?.[0]?.detail ?? `PayMongo error ${r.status}` }, 502);
    return reply(summary(r.json.data));
  }

  return reply({ error: 'Unknown action.' }, 400);
});
