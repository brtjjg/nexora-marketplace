import express from 'express';
import { supabase } from '../config/database.js';

const router = express.Router();
// Discount tiers live only on the server: [subtotal up to, rate]
const TIERS = [[20, 0.02], [50, 0.04], [100, 0.05], [Infinity, 0.10]];

router.post('/discount-preview', express.json(), async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 50) : [];
    const { data, error } = await supabase.from('products').select('id,price_usd').in('id', items.map(i => i.id));
    if (error) throw error;
    let cents = 0;
    for (const item of items) {
      const product = data.find(p => String(p.id) === String(item.id));
      const qty = Number(item.qty);
      if (!product || !Number.isInteger(qty) || qty < 1 || qty > 100) return res.status(400).json({ error: 'Invalid cart' });
      cents += Math.round(product.price_usd * 100) * qty;
    }
    const rate = cents ? TIERS.find(([max]) => cents <= max * 100)[1] : 0;
    const off = Math.round(cents * rate);
    res.json({ subtotal: cents / 100, discount: off / 100, total: (cents - off) / 100 });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Could not calculate the discount' });
  }
});

export default router;
