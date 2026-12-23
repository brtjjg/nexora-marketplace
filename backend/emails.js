// Nexora Marketplace emails: one shared layout, six messages.

// Change branding here and every email updates.
const BRAND = {
  name: 'Nexora Marketplace',
  tagline: 'Digital Products. Global Access.',
  dark: '#102445',
  accent: '#2563eb',
  supportEmail: '', // add an inbox you actually check
};

const FONT = 'font-family:Arial,Helvetica,sans-serif;';
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const deposit = (total) => Math.round(Number(total) * 75) / 100;
const balance = (total) => Number(total) - deposit(total);

const TEMPLATES = {
  orderReceived: (d) => ({
    subject: `We got your website request (${d.orderId})`,
    message: "Thanks for your request. We'll review it and send you a quote.",
    button: 'View your request',
  }),
  quote: (d) => ({
    subject: `Your quotation and deposit invoice (${d.orderId})`,
    message: `Your quote is ${money(d.total)}. Pay the 75% deposit of ${money(deposit(d.total))} to start your build.`,
    rows: [['Project total', money(d.total)], ['Deposit due now (75%)', money(deposit(d.total))], ['Balance on completion (25%)', money(balance(d.total))]],
    button: 'Pay deposit',
  }),
  paymentConfirmed: (d) => ({
    subject: `Deposit received (${d.orderId})`,
    message: `We've received your deposit of ${money(deposit(d.total))}. Your build can now start.`,
    rows: [['Project total', money(d.total)], ['Deposit paid (75%)', money(deposit(d.total))], ['Balance on completion (25%)', money(balance(d.total))]],
    button: 'Track your project',
  }),
  previewReady: (d) => ({
    subject: `Your website preview is ready (${d.orderId})`,
    message: 'Take a look at your preview and tell us what you would like changed.',
    button: 'Review preview',
  }),
  balanceDue: (d) => ({
    subject: `Your final balance is due (${d.orderId})`,
    message: `Your remaining balance is ${money(balance(d.total))}.`,
    rows: [['Project total', money(d.total)], ['Balance due (25%)', money(balance(d.total))]],
    button: 'Pay balance',
  }),
  delivered: (d) => ({
    subject: `Your website is ready (${d.orderId})`,
    message: 'Your website has been delivered. Thank you for building with us.',
    button: 'Open your website',
  }),
};

// data: { customerName, orderId, url, total (for payment emails) }
function buildEmail(type, data) {
  if (!TEMPLATES[type]) throw new Error(`Unknown email type: ${type}`);
  if (!data.url) throw new Error('data.url is required');
  if (['quote', 'paymentConfirmed', 'balanceDue'].includes(type) && !(Number(data.total) > 0)) {
    throw new Error('data.total must be a positive number');
  }

  const { subject, message, rows = [], button } = TEMPLATES[type](data);
  const allRows = [['Order ID', data.orderId], ...rows];
  const table = allRows.map(([label, value]) => `
<tr>
<td style="${FONT}font-size:14px;color:#334155;padding:10px 0;border-bottom:1px solid #e2e8f0">${esc(label)}</td>
<td align="right" style="${FONT}font-size:14px;font-weight:bold;color:#0f172a;padding:10px 0;border-bottom:1px solid #e2e8f0">${esc(value)}</td>
</tr>`).join('');
  const help = BRAND.supportEmail
    ? `<br>Need help? <a href="mailto:${esc(BRAND.supportEmail)}" style="color:${BRAND.accent}">${esc(BRAND.supportEmail)}</a>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f1f5f9">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9"><tr><td align="center" style="padding:16px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff">
<tr><td bgcolor="${BRAND.dark}" align="center" style="background:${BRAND.dark};padding:24px 20px;${FONT}">
<div style="font-size:18px;font-weight:bold;color:#ffffff">${esc(BRAND.name)}</div>
<div style="font-size:12px;color:#a9bbd8;margin-top:4px">${esc(BRAND.tagline)}</div>
</td></tr>
<tr><td style="padding:24px 20px;${FONT}">
<p style="${FONT}font-size:17px;font-weight:bold;color:#0f172a;margin:0 0 10px">Hi ${esc(data.customerName || 'there')},</p>
<p style="${FONT}font-size:15px;line-height:1.6;color:#334155;margin:0 0 16px">${esc(message)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${table}</table>
<p style="text-align:center;margin:24px 0 0"><a href="${esc(data.url)}" style="${FONT}display:inline-block;background:${BRAND.accent};color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none;padding:14px 28px;border-radius:6px">${button}</a></p>
</td></tr>
<tr><td align="center" style="padding:16px 20px;border-top:1px solid #e2e8f0;${FONT}font-size:12px;line-height:1.6;color:#64748b">
You received this email because of your order with ${esc(BRAND.name)}.${help}
</td></tr>
</table></td></tr></table>
</body></html>`;

  const text = [`Hi ${data.customerName || 'there'},`, '', message, '',
    ...allRows.map(([l, v]) => `${l}: ${v}`), '', `${button}: ${data.url}`].join('\n');

  return { subject, html, text };
}

module.exports = { buildEmail };
