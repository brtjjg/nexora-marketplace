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

const admins = (process.env.ADMIN_EMAILS || 'superadminnexoraacademy@gmail.com').toLowerCase().split(',').map(s => s.trim());
export const isAdmin = email => admins.includes(String(email).toLowerCase());
