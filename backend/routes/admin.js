import express from 'express';
import { supabase } from '../config/database.js';
import { requireUser, isAdmin } from '../config/session.js';
import { notify, sendMail } from '../config/notify.js';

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
  const orders = await run(supabase.from('website_orders').select('*').order('created_at', { ascending: false }));
  const users = await run(supabase.from('profiles').select('email,last_login_at').order('last_login_at', { ascending: false }).limit(5));
  const items = await run(supabase.from('products').select('title,published_at').eq('status', 'published').order('published_at', { ascending: false }).limit(5));
  const revenue = orders.flatMap(o => ['deposit', 'balance'].filter(k => o[`${k}_paid_at`]).map(k => ({ at: o[`${k}_paid_at`], amount: +o[`${k}_usd`] })));
  const activity = [
    ...orders.slice(0, 5).map(o => ({ icon: '📄', text: `Website request received: ${o.brief.business}`, at: o.created_at })),
    ...users.map(u => ({ icon: '👥', text: `Customer signed in: ${u.email}`, at: u.last_login_at })),
    ...items.map(p => ({ icon: '📦', text: `Product published: ${p.title}`, at: p.published_at }))
  ].filter(a => a.at).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 8);
  res.json({
    products: await count('products'),
    published: await count('products', q => q.eq('status', 'published')),
    customers: await count('profiles'),
    unpaid: orders.filter(o => o.total_usd !== null && !o.deposit_paid_at).length,
    pending: orders.filter(o => o.total_usd === null).length,
    revenue, activity
  });
}));
router.get('/categories', handle(async (req, res) => res.json(await run(supabase.from('categories').select('*').order('name')))));
router.post('/categories', handle(async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (!slug) return res.status(400).json({ error: 'Enter a category name' });
  res.status(201).json(await run(supabase.from('categories').insert({ name, slug }).select().single()));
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
  let saved = await run(supabase.from('website_orders').update(change).eq('id', o.id).select().single());
  if (change.total_usd) {
    const rate = Number(process.env.USD_KES_RATE || 130);
    const deposit = Math.round(total * 75) / 100, balance = Math.round((total - deposit) * 100) / 100;
    saved = await run(supabase.from('website_orders').update({ deposit_usd: deposit, balance_usd: balance,
      deposit_kes: Math.round(deposit * rate), balance_kes: Math.round(balance * rate) }).eq('id', o.id).select().single());
    await notify(saved, 'Your quotation and deposit invoice', `Your quote is $${total}. Pay the 75% deposit of $${deposit} to start your build.`);
  }
  if (saved.qa_approved && !o.qa_approved) await notify(saved, 'Final balance invoice', `Your website passed review. The 25% balance of $${saved.balance_usd} is now due.`);
  if (saved.phase !== o.phase || saved.progress !== o.progress) {
    const phase = ['Request submitted', 'Discovery', 'Design', 'Development', 'QA & launch'][saved.phase - 1];
    await notify(saved, 'Project update', `Your project is now at: ${phase}, ${saved.progress}% complete.`);
  }
  res.json(saved);
}));

router.post('/test-email', handle(async (req, res) => {
  await sendMail(req.user.email, 'Nexora test email', '<p>Email is working.</p>');
  res.json({ sent: req.user.email });
}));

router.patch('/products/:id', handle(async (req, res) => {
  const { status } = req.body;
  if (!['draft', 'published', 'archived'].includes(status)) return res.status(400).json({ error: 'Unknown status' });
  const change = status === 'published' ? { status, published_at: new Date().toISOString() } : { status };
  res.json(await run(supabase.from('products').update(change).eq('id', req.params.id).select('id').single()));
}));

export default router;
