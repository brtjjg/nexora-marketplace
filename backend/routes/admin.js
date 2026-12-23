import express from 'express';
import { supabase } from '../config/database.js';
import { requireUser, isAdmin } from '../config/session.js';

const router = express.Router();
router.use(requireUser, (req, res, next) => isAdmin(req.user.email) ? next() : res.status(403).json({ error: 'Administrators only' }));
const handle = fn => (req, res) => fn(req, res).catch(err => { console.error(err); res.status(500).json({ error: err.message }); });
const run = async query => { const { data, error } = await query; if (error) throw error; return data; };
const count = async (table, filter = q => q) => {
  const { count: n, error } = await filter(supabase.from(table).select('*', { count: 'exact', head: true }));
  if (error) throw error;
  return n;
};

router.get('/overview', handle(async (req, res) => {
  const orders = await run(supabase.from('website_orders').select('total_usd,deposit_usd,balance_usd,deposit_paid_at,balance_paid_at'));
  const paid = orders.reduce((n, o) => n + (o.deposit_paid_at ? +o.deposit_usd : 0) + (o.balance_paid_at ? +o.balance_usd : 0), 0);
  res.json({
    'Total products': await count('products'),
    'Published products': await count('products', q => q.eq('status', 'published')),
    'Customers': await count('profiles'),
    'Website requests': orders.length,
    'Awaiting quotation': orders.filter(o => o.total_usd === null).length,
    'Website revenue (USD)': paid
  });
}));
router.get('/requests', handle(async (req, res) => res.json(await run(supabase.from('website_orders').select('*').order('created_at', { ascending: false }).limit(200)))));
router.get('/customers', handle(async (req, res) => res.json(await run(supabase.from('profiles').select('email,full_name,last_login_at').order('last_login_at', { ascending: false }).limit(500)))));
router.get('/products', handle(async (req, res) => res.json(await run(supabase.from('products').select('id,title,price_usd,status').order('title').limit(500)))));

router.patch('/requests/:id', handle(async (req, res) => {
  const { total_usd, phase, progress, qa_approved } = req.body;
  const o = await run(supabase.from('website_orders').select('*').eq('id', req.params.id).single());
  const change = { phase: Number(phase), progress: Number(progress), qa_approved: !!qa_approved };
  const total = Number(total_usd);
  if (total_usd !== '' && total !== Number(o.total_usd)) {
    if (o.deposit_paid_at) return res.status(409).json({ error: 'The price is locked once the deposit is paid' });
    if (!(total > 0)) return res.status(400).json({ error: 'Enter a price above zero' });
    Object.assign(change, { total_usd: total, deposit_usd: null, balance_usd: null, deposit_kes: null, balance_kes: null });
  }
  res.json(await run(supabase.from('website_orders').update(change).eq('id', o.id).select().single()));
}));

router.patch('/products/:id', handle(async (req, res) => {
  const { status } = req.body;
  if (!['draft', 'published', 'archived'].includes(status)) return res.status(400).json({ error: 'Unknown status' });
  const change = status === 'published' ? { status, published_at: new Date().toISOString() } : { status };
  res.json(await run(supabase.from('products').update(change).eq('id', req.params.id).select('id').single()));
}));

export default router;
