import express from 'express';
import crypto from 'node:crypto';
import { supabase } from '../config/database.js';
import { requireUser } from '../config/session.js';

const router = express.Router();
const env = process.env;
// USD. null = no fixed price yet: the request is saved for a manual quote.
const PRICES = { ecommerce: 1250, corporate: null, saas: null, landing: null };
const EXPRESS_FEE = 350;
const BUCKET = 'build-assets';
const fail = (res, err) => { console.error(err); res.status(500).json({ error: 'Something went wrong. Please try again.' }); };
const handle = fn => (req, res) => fn(req, res).catch(err => fail(res, err));

async function paystack(path, body) {
  const r = await fetch(`https://api.paystack.co${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${env.PAYSTACK_SECRET_KEY}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body)
  });
  const json = await r.json();
  if (!json.status) throw new Error(`Paystack: ${json.message}`);
  return json.data;
}

async function sendInvoice(o) {
  if (!env.BREVO_API_KEY) return;
  const esc = v => String(v ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
  const b = o.brief;
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sender: { name: 'Nexora Marketplace', email: env.MAIL_FROM },
      to: [{ email: o.email }],
      subject: `Order ${o.order_no} confirmed: 75% deposit received`,
      htmlContent: `<h2>Your website order is confirmed</h2><p>Order ${o.order_no}</p>
        <p>Total: $${o.total_usd}<br>Deposit paid: $${o.deposit_usd}<br>Balance due on completion: $${o.balance_usd}</p>
        <p>Business: ${esc(b.business)}<br>Pages: ${esc(b.pages.join(', '))}<br>Features: ${esc(b.features.join(', '))}<br>Target date: ${o.target_date}</p>
        <p><a href="${env.FRONTEND_URL}/website-build.html?order=${o.id}">Open your project tracker and invoice</a></p>`
    })
  });
  if (!r.ok) console.error('Invoice email failed', r.status, await r.text());
}

// Safe to call repeatedly: only the first verified payment changes the order.
async function settle(reference) {
  const tx = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`);
  const { order_id, kind } = tx.metadata || {};
  if (tx.status !== 'success' || !['deposit', 'balance'].includes(kind)) return;
  const { data: o } = await supabase.from('website_orders').select('*').eq('id', order_id).single();
  if (!o || tx.currency !== 'KES' || tx.amount !== o[`${kind}_kes`] * 100) return;
  const change = { [`${kind}_paid_at`]: new Date().toISOString(), [`${kind}_ref`]: reference };
  if (kind === 'deposit') Object.assign(change, { phase: 2, progress: 15 });
  const { data, error } = await supabase.from('website_orders').update(change)
    .eq('id', o.id).is(`${kind}_paid_at`, null).select().maybeSingle();
  if (error) throw error;
  if (data && kind === 'deposit') await sendInvoice(data).catch(console.error);
}

router.post('/webhook', handle(async (req, res) => {
  const sig = crypto.createHmac('sha512', env.PAYSTACK_SECRET_KEY || '').update(req.rawBody || '').digest('hex');
  if (!env.PAYSTACK_SECRET_KEY || sig !== req.headers['x-paystack-signature']) return res.sendStatus(401);
  if (req.body.event === 'charge.success') await settle(req.body.data.reference);
  res.sendStatus(200);
}));

router.use(requireUser);

router.post('/upload-url', handle(async (req, res) => {
  const name = String(req.body.name || '').replace(/[^\w.\-]/g, '_').slice(-100);
  if (!/\.(svg|png|jpe?g|ai|eps|docx|pdf|txt|zip)$/i.test(name)) return res.status(400).json({ error: 'File type not supported' });
  const path = `${req.user.id}/${crypto.randomUUID()}/${name}`;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error) throw error;
  res.json({ path, url: data.signedUrl });
}));

router.post('/', handle(async (req, res) => {
  const b = req.body || {};
  const text = v => String(v ?? '').trim().slice(0, 2000);
  const list = v => (Array.isArray(v) ? v : []).slice(0, 20).map(text).filter(Boolean);
  const brief = {
    name: text(b.name), business: text(b.business), phone: text(b.phone), industry: text(b.industry), goal: text(b.goal),
    colors: text(b.colors), styles: list(b.styles).slice(0, 2), references: text(b.references),
    pages: list(b.pages), features: list(b.features), integrations: list(b.integrations),
    copywriting: !!b.copywriting, links: text(b.links),
    files: list(b.files).filter(p => p.startsWith(`${req.user.id}/`))
  };
  if (!brief.name || !brief.business || !brief.phone || !brief.goal || !brief.pages.length || !Object.hasOwn(PRICES, b.type) || !b.agreed)
    return res.status(400).json({ error: 'Please complete the required fields' });

  const express_ = b.tier === 'express';
  const earliest = new Date(Date.now() + (express_ ? 15 : 29) * 864e5).toISOString().slice(0, 10);
  const target = /^\d{4}-\d\d-\d\d$/.test(b.target_date) && b.target_date > earliest ? b.target_date : earliest;
  const total = PRICES[b.type] === null ? null : PRICES[b.type] + (express_ ? EXPRESS_FEE : 0);
  const deposit = total === null ? null : Math.round(total * 75) / 100;
  const rate = Number(env.USD_KES_RATE || 130);

  const { data, error } = await supabase.from('website_orders').insert({
    order_no: `NXW-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    user_id: req.user.id, email: req.user.email, type: b.type, tier: express_ ? 'express' : 'standard',
    target_date: target, brief, total_usd: total, deposit_usd: deposit,
    balance_usd: total === null ? null : total - deposit,
    deposit_kes: total === null ? null : Math.round(deposit * rate),
    balance_kes: total === null ? null : Math.round((total - deposit) * rate)
  }).select().single();
  if (error) throw error;
  res.status(201).json(data);
}));

router.get('/', handle(async (req, res) => {
  if (req.query.reference) await settle(String(req.query.reference)).catch(console.error);
  const { data, error } = await supabase.from('website_orders').select('*')
    .eq('user_id', req.user.id).order('created_at', { ascending: false });
  if (error) throw error;
  res.json(data);
}));

router.post('/:id/pay', handle(async (req, res) => {
  const { data: o } = await supabase.from('website_orders').select('*')
    .eq('id', req.params.id).eq('user_id', req.user.id).single();
  if (!o || o.total_usd === null) return res.status(404).json({ error: 'Nothing to pay yet' });
  const kind = !o.deposit_paid_at ? 'deposit' : 'balance';
  if (kind === 'balance' && (!o.qa_approved || o.balance_paid_at)) return res.status(409).json({ error: 'No payment is due' });
  if (!env.PAYSTACK_SECRET_KEY) return res.status(503).json({ error: 'Online payment is not set up yet. Your order is saved.' });
  const tx = await paystack('/transaction/initialize', {
    email: o.email, amount: o[`${kind}_kes`] * 100, currency: 'KES', channels: ['mobile_money', 'card'],
    callback_url: `${env.FRONTEND_URL}/website-build.html?order=${o.id}`,
    metadata: { order_id: o.id, kind }
  });
  res.json({ url: tx.authorization_url });
}));

export default router;
