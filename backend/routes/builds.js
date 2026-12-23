import express from 'express';
import crypto from 'node:crypto';
import { supabase } from '../config/database.js';
import { requireUser } from '../config/session.js';

const router = express.Router();
const env = process.env;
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

const escapeHtml = v => String(v ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

async function mail(to, subject, htmlContent) {
  if (!env.BREVO_API_KEY || !to) return;
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sender: { name: 'Nexora Marketplace', email: env.MAIL_FROM }, to: [{ email: to }], subject, htmlContent })
  });
  if (!r.ok) console.error('Email failed', r.status, await r.text());
}
const link = o => `<p><a href="${env.FRONTEND_URL}/website-build.html?order=${o.id}">Open your request</a></p>`;
const sendInvoice = o => mail(o.email, `Order ${o.order_no}: 75% deposit received`,
  `<p>Total: $${o.total_usd}<br>Deposit paid: $${o.deposit_usd}<br>Balance due on completion: $${o.balance_usd}</p>${link(o)}`);

// The team only enters total_usd; the 75/25 split is filled in here.
async function price(o) {
  if (o.total_usd === null || o.deposit_kes !== null) return o;
  const rate = Number(env.USD_KES_RATE || 130);
  const deposit = Math.round(o.total_usd * 75) / 100;
  const balance = Math.round((o.total_usd - deposit) * 100) / 100;
  const { data, error } = await supabase.from('website_orders').update({
    deposit_usd: deposit, balance_usd: balance,
    deposit_kes: Math.round(deposit * rate), balance_kes: Math.round(balance * rate)
  }).eq('id', o.id).select().single();
  if (error) throw error;
  return data;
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
  if (!/\.(svg|png|jpe?g|ai|eps|docx|xlsx|pptx|pdf|txt|zip|mp4|mov)$/i.test(name)) return res.status(400).json({ error: 'File type not supported' });
  const path = `${req.user.id}/${crypto.randomUUID()}/${name}`;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error) throw error;
  res.json({ path, url: data.signedUrl });
}));

router.post('/', handle(async (req, res) => {
  const b = req.body || {};
  const clean = v => Array.isArray(v) ? v.slice(0, 30).map(x => String(x).trim().slice(0, 300)) : String(v ?? '').trim().slice(0, 2000);
  const brief = Object.fromEntries(Object.entries(b).slice(0, 90)
    .filter(([k]) => /^[a-z_]{2,30}$/.test(k) && !['agreed', 'custom'].includes(k))
    .map(([k, v]) => [k, clean(v)]));
  for (const k of ['pages', 'features', 'styles']) brief[k] = [].concat(brief[k] || []);
  brief.files = [].concat(brief.files || []).filter(p => p.startsWith(`${req.user.id}/`));
  const required = ['name', 'email', 'phone', 'country', 'city', 'business', 'description', 'type'];
  if (required.some(k => !brief[k]) || !brief.pages.length || !b.agreed)
    return res.status(400).json({ error: 'Please complete the required fields' });

  const date = /^\d{4}-\d\d-\d\d$/.test(b.target_date) ? b.target_date
    : new Date(Date.now() + 29 * 864e5).toISOString().slice(0, 10);
  const year = new Date().getFullYear();
  let { data, error } = await supabase.from('website_orders').insert({
    order_no: `NX-WEB-${year}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    user_id: req.user.id, email: req.user.email, type: brief.type,
    tier: b.tier === 'express' ? 'express' : 'standard', target_date: date, brief
  }).select().single();
  if (error) throw error;
  if (data.seq) {
    const numbered = await supabase.from('website_orders')
      .update({ order_no: `NX-WEB-${year}-${String(data.seq).padStart(4, '0')}` }).eq('id', data.id).select().single();
    if (numbered.data) data = numbered.data;
  }
  const rows = Object.entries(brief).map(([k, v]) => `<tr><td>${k.replace(/_/g, ' ')}</td><td>${escapeHtml([].concat(v).join(', '))}</td></tr>`).join('');
  await Promise.allSettled([
    mail(data.email, `We received your website request ${data.order_no}`, `<p>Your request is under review. We will send a quotation. Nothing has been charged.</p>${link(data)}`),
    mail(env.ADMIN_EMAIL, `New website request ${data.order_no}`, `<table border="1" cellpadding="6">${rows}</table>`)
  ]);
  res.status(201).json(data);
}));

router.get('/', handle(async (req, res) => {
  if (req.query.reference) await settle(String(req.query.reference)).catch(console.error);
  const { data, error } = await supabase.from('website_orders').select('*')
    .eq('user_id', req.user.id).order('created_at', { ascending: false });
  if (error) throw error;
  res.json(await Promise.all(data.map(price)));
}));

router.post('/:id/pay', handle(async (req, res) => {
  let { data: o } = await supabase.from('website_orders').select('*')
    .eq('id', req.params.id).eq('user_id', req.user.id).single();
  if (o) o = await price(o);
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
