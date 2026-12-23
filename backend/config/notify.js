import { supabase } from './database.js';
const env = process.env;
const esc = v => String(v ?? '').replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

export async function sendMail(to, subject, html) {
  if (!env.BREVO_API_KEY || !env.MAIL_FROM) throw new Error('BREVO_API_KEY or MAIL_FROM is not set on Render');
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sender: { name: 'Nexora Marketplace', email: env.MAIL_FROM }, to: [{ email: to }], subject, htmlContent: html })
  });
  if (!r.ok) throw new Error(`Brevo ${r.status}: ${await r.text()}`);
}

// One event: an on-site notification and an email to the client, plus an email to the admin.
// Never throws, so a mail problem cannot undo a payment or a saved request.
export async function notify(o, title, message, adminHtml = '') {
  const amounts = o.total_usd === null ? '' :
    `<p>Total: $${o.total_usd}<br>75% deposit: $${o.deposit_usd}${o.deposit_paid_at ? ' (paid)' : ''}<br>25% balance: $${o.balance_usd}${o.balance_paid_at ? ' (paid)' : ''}</p>`;
  const link = `<p><a href="${env.FRONTEND_URL}/website-build.html?order=${o.id}">Open your project</a></p>`;
  const subject = `${title} (${o.order_no})`;
  const admin = env.ADMIN_EMAIL || 'superadminnexoraacademy@gmail.com';
  const saved = await supabase.from('notifications').insert({ user_id: o.user_id, order_id: o.id, title, message });
  if (saved.error) console.error('Notification not saved:', saved.error.message);
  const results = await Promise.allSettled([
    sendMail(o.email, subject, `<h2>${esc(title)}</h2><p>${esc(message)}</p>${amounts}${link}`),
    sendMail(admin, `[Admin] ${subject}`, `<h2>${esc(title)}</h2><p>Client: ${esc(o.email)}</p>${amounts}${adminHtml}`)
  ]);
  results.filter(r => r.status === 'rejected').forEach(r => console.error('Email failed:', r.reason.message));
}
