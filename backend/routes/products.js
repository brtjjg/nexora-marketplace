import express from 'express';
import { supabase } from '../config/database.js';

const router = express.Router();

router.get('/', async (req, res) => {
  try {
    const { category, search, sort } = req.query;

    let query = supabase
      .from('products')
      .select(`
        id, slug, title, short_description, price_usd, product_type,
        cover_image_url, rating, review_count, badge, published_at,
        categories!inner (name, slug)
      `)
      .eq('status', 'published');

    if (category) query = query.eq('categories.slug', category);
    if (search) query = query.ilike('title', `%${search}%`);

    if (sort === 'price_asc') query = query.order('price_usd', { ascending: true });
    else if (sort === 'price_desc') query = query.order('price_usd', { ascending: false });
    else if (sort === 'newest') query = query.order('published_at', { ascending: false });
    else query = query.order('is_featured', { ascending: false });

    const { data, error } = await query;
    if (error) throw error;

    res.json(data);
  } catch (err) {
    console.error('GET /api/products error:', err);
    res.status(500).json({ error: 'Failed to fetch products' });
  }
});

router.get('/:slug', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('products')
      .select('*, categories(name, slug), product_assets(*)')
      .eq('slug', req.params.slug)
      .eq('status', 'published')
      .single();

    if (error || !data) return res.status(404).json({ error: 'Product not found' });
    res.json(data);
  } catch (err) {
    console.error('GET /api/products/:slug error:', err);
    res.status(500).json({ error: 'Failed to fetch product' });
  }
});

export default router;
