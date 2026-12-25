import express from 'express';
import { supabase } from '../config/database.js';
import { requireUser, isAdmin } from '../config/session.js';
import { sendNotice } from '../config/notify.js';

const router = express.Router();
const productName = async id =>
  (await supabase.from('products').select('title').eq('id', id).maybeSingle()).data?.title || 'your product';
const handle = fn => (req, res) => fn(req, res).catch(err => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});
const run = async query => { const { data, error } = await query; if (error) throw error; return data; };
const adminOnly = (req, res, next) => isAdmin(req.user.email) ? next() : res.status(403).json({ error: 'Administrators only' });

// TODO: connect to the purchases table. Until then nobody can submit a review.
async function hasPurchased(userId, productId) {
  return false;
}

// Admin: pending reviews, then approve or reject
router.get('/admin/pending', requireUser, adminOnly, handle(async (req, res) => {
  const pending = await run(supabase.from('product_reviews').select('*').eq('status', 'pending').order('created_at'));
  res.json(await Promise.all(pending.map(async r => ({
    ...r,
    product: await productName(r.product_id),
    email: (await run(supabase.from('profiles').select('email').eq('id', r.user_id).maybeSingle()))?.email
  }))));
}));

router.patch('/admin/:id', requireUser, adminOnly, handle(async (req, res) => {
  const { status } = req.body;
  if (!['approved', 'rejected'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
  // Only matches if the status really changes, so a repeat click sends no second email
  const review = await run(supabase.from('product_reviews').update({ status })
    .eq('id', req.params.id).neq('status', status).select().maybeSingle());
  if (review && status === 'approved') {
    const buyer = await run(supabase.from('profiles').select('email').eq('id', review.user_id).maybeSingle());
    if (buyer) await sendNotice(buyer.email, 'Your review is published',
      `Thank you. Your review of ${await productName(review.product_id)} is now visible on Nexora Marketplace.`);
  }
  res.json({ updated: Boolean(review), review });
}));

// Public: approved reviews and average rating
router.get('/:productId', handle(async (req, res) => {
  const all = await run(supabase.from('product_reviews').select('rating,comment,created_at')
    .eq('product_id', req.params.productId).eq('status', 'approved').order('created_at', { ascending: false }));
  const average = all.length ? Math.round(all.reduce((s, r) => s + r.rating, 0) / all.length * 10) / 10 : null;
  res.json({ average, total: all.length, reviews: all.slice(0, 20) });
}));

// Buyer: one review per product
router.post('/:productId', requireUser, handle(async (req, res) => {
  const rating = Number(req.body.rating);
  const comment = String(req.body.comment ?? '').trim().slice(0, 1000);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ error: 'Choose 1 to 5 stars' });
  if (!await hasPurchased(req.user.id, req.params.productId)) return res.status(403).json({ error: 'Only verified buyers can review this product' });
  const { error } = await supabase.from('product_reviews')
    .insert({ product_id: req.params.productId, user_id: req.user.id, rating, comment });
  if (error?.code === '23505') return res.status(409).json({ error: 'You already reviewed this product' });
  if (error) throw error;
  await sendNotice(process.env.ADMIN_EMAIL || 'superadminnexoraacademy@gmail.com', 'New review awaiting approval',
    `${req.user.email} gave ${await productName(req.params.productId)} ${rating} out of 5. Comment: ${comment || '(none)'}`, 'Hello Admin,');
  res.status(201).json({ message: 'Thank you. Your review will appear once approved.' });
}));

export default router;
