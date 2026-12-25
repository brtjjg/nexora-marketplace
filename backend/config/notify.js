import { supabase } from './database.js';
const env = process.env;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const money = n => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const FONT = 'font-family:Arial,Helvetica,sans-serif;';

// Shared design for every email
const layout = (greeting, title, body) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f1f5f9">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9"><tr><td align="center" style="padding:16px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff">
<tr><td bgcolor="#102445" align="center" style="background:#102445;padding:24px 20px;${FONT}">
<div style="font-size:18px;font-weight:bold;color:#ffffff">NEXORA MARKETPLACE</div>
<div style="font-size:12px;color:#a9bbd8;margin-top:4px">Digital Products. Global Access.</div>
<h1 style="font-size:22px;line-height:1.3;color:#ffffff;margin:18px 0 0">${esc(title)}</h1>
</td></tr>
<tr><td style="padding:24px 20px;${FONT}font-size:15px;line-height:1.6;color:#334155">
<p style="font-size:17px;font-weight:bold;color:#0f172a;margin:0 0 10px">${esc(greeting)}</p>
${body}
</td></tr>
<tr><td align="center" style="padding:16px 20px;border-top:1px solid #e2e8f0;${FONT}font-size:12px;color:#64748b">Nexora Marketplace</td></tr>
</table></td></tr></table>
</body></html>`;

const row = (label, value) => `<tr>
<td style="${FONT}font-size:14px;color:#334155;padding:10px 0;border-bottom:1px solid #e2e8f0">${esc(label)}</td>
<td align="right" style="${FONT}font-size:14px;font-weight:bold;color:#0f172a;padding:10px 0;border-bottom:1px solid #e2e8f0">${esc(value)}</td>
</tr>`;

const summary = o => {
  let rows = row('Order number', o.order_no);
  if (o.total_usd != null) {
    rows += row('Project total', money(o.total_usd))
      + row(o.deposit_paid_at ? 'Deposit paid (75%)' : 'Deposit (75%)', money(o.deposit_usd))
      + row(o.balance_paid_at ? 'Balance paid (25%)' : 'Balance (25%)', money(o.balance_usd));
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows}</table>`;
};

const button = (url, label) =>
  `<p style="text-align:center;margin:24px 0 0"><a href="${esc(url)}" style="${FONT}display:inline-block;background:#2563eb;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 28px;border-radius:6px">${esc(label)}</a></p>`;

// Short email in the shared design. Never throws, so a mail problem cannot undo a saved review.
export async function sendNotice(to, title, message, greeting = 'Hello,') {
  try {
    await sendMail(to, title, layout(greeting, title, `<p style="margin:0">${esc(message)}</p>`));
  } catch (err) {
    console.error('Email failed:', err.message);
  }
}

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
  const url = `${env.FRONTEND_URL}/website-build.html?order=${o.id}`;
  const label = title === 'Your quotation and deposit invoice' && !o.deposit_paid_at ? 'Pay your deposit'
    : title === 'Final balance invoice' && !o.balance_paid_at ? 'Pay your balance'
    : 'Open your project';
  const subject = `${title} (${o.order_no})`;
  const admin = env.ADMIN_EMAIL || 'superadminnexoraacademy@gmail.com';
  const saved = await supabase.from('notifications').insert({ user_id: o.user_id, order_id: o.id, title, message });
  if (saved.error) console.error('Notification not saved:', saved.error.message);
  const results = await Promise.allSettled([
    sendMail(o.email, subject, layout('Hello,', title,
      `<p style="margin:0 0 16px">${esc(message)}</p>${summary(o)}${button(url, label)}`)),
    sendMail(admin, `[Admin] ${subject}`, layout('Hello Admin,', title,
      `<p style="margin:0 0 16px">Client: ${esc(o.email)}</p>${summary(o)}${adminHtml}`))
  ]);
  results.filter(r => r.status === 'rejected').forEach(r => console.error('Email failed:', r.reason.message));
}
