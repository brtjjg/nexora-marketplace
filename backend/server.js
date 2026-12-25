import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import 'dotenv/config';
import rateLimit from 'express-rate-limit';
import './config/database.js';
import productsRouter from './routes/products.js';
import authRouter from './routes/auth.js';
import buildsRouter from './routes/builds.js';
import adminRouter from './routes/admin.js';  
import reviewsRouter from './routes/reviews.js';
import cartRouter from './routes/cart.js';
import contactRouter from './routes/contact.js';

if (!process.env.FRONTEND_URL) {
  throw new Error('FRONTEND_URL is required in production');
}

const app = express();
app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({
  origin: process.env.FRONTEND_URL,
  credentials: true
}));
app.use(express.json({ limit: '1mb', verify: (req, res, buf) => { req.rawBody = buf; } }));

app.use('/api', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false
}));

app.get('/', (req, res) => {
  res.json({
    service: 'Nexora Marketplace API',
    status: 'live',
    health: '/api/health',
    products: '/api/products'
  });
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'nexora-marketplace-api' });
});

app.use('/api/products', productsRouter);
app.use('/api/reviews', reviewsRouter);
app.use('/api/auth', authRouter);
app.use('/api/builds', buildsRouter);
app.use('/api/admin', adminRouter);  
app.use('/api/cart', cartRouter);
app.use('/api/contact', contactRouter);

const PORT = process.env.PORT || 10000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Nexora API running on port ${PORT}`);
});
