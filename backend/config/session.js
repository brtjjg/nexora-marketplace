import crypto from 'node:crypto';
const secret = process.env.SESSION_SECRET;
if (!secret) throw new Error('Missing SESSION_SECRET');
const mac = s => crypto.createHmac('sha256', secret).update(s).digest('base64url');

export function signSession(user) {
  const body = Buffer.from(JSON.stringify({ id: user.id, email: user.email, exp: Date.now() + 7 * 864e5 })).toString('base64url');
  return `${body}.${mac(body)}`;
}

export function requireUser(req, res, next) {
  const [body, sig = ''] = (req.headers.authorization || '').replace('Bearer ', '').split('.');
  const good = body && sig.length === mac(body).length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(mac(body)));
  const user = good ? JSON.parse(Buffer.from(body, 'base64url')) : null;
  if (!user || user.exp < Date.now()) return res.status(401).json({ error: 'Please sign in again' });
  req.user = user;
  next();
}

// The only administrator. Everyone else who signs in is a customer.
const ADMIN_EMAIL = 'brayondueki815@gmail.com';
export const isAdmin = email => String(email).toLowerCase() === ADMIN_EMAIL;
