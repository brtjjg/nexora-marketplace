import express from 'express';
import crypto from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { supabase } from '../config/database.js';
import { sendNotice } from '../config/notify.js';
import { requireUser, isAdmin } from '../config/session.js';

const router = express.Router();
// Stops the form being used to flood inboxes
const limit = rateLimit({ windowMs: 60 * 60 * 1000, max: 5, message: { error: 'Too many messages. Please try again later.' } });

router.post('/', limit, async (req, res) => {
  const text = (key, max) => String(req.body?.[key] ?? '').trim().slice(0, max);
  const ticket = {
    ticket_no: 'NXT-' + crypto.randomBytes(4).toString('hex').toUpperCase(),
    name: text('name', 100), email: text('email', 200), order_ref: text('order_ref', 60),
    category: text('category', 60), subject: text('subject', 150), message: text('message', 3000)
  };
  if (!ticket.name || !ticket.subject || !ticket.message || !/^\S+@\S+\.\S+$/.test(ticket.email)) {
    return res.status(400).json({ error: 'Please fill in your name, email, subject and message.' });
  }
  const { error } = await supabase.from('support_tickets').insert(ticket);
  if (error) {
    console.error('Ticket not saved:', error.message);
    return res.status(500).json({ error: 'Could not send. Please try again.' });
  }
  await sendNotice(ticket.email, 'We received your enquiry', `Your reference is ${ticket.ticket_no}. We will reply by email.`);
  await sendNotice(process.env.ADMIN_EMAIL || 'superadminnexoraacademy@gmail.com', `New enquiry ${ticket.ticket_no}`,
    `${ticket.name} (${ticket.email}), ${ticket.category}. ${ticket.subject}: ${ticket.message} ${ticket.order_ref ? 'Order: ' + ticket.order_ref : ''}`, 'Hello Admin,');
  res.status(201).json({ ticket_no: ticket.ticket_no });
});

const STATUSES = ['Submitted', 'Under Review', 'Awaiting Customer Response', 'Resolved', 'Closed'];
const adminOnly = (req, res, next) => isAdmin(req.user.email) ? next() : res.status(403).json({ error: 'Administrators only' });

router.get('/admin', requireUser, adminOnly, async (req, res) => {
  const { data, error } = await supabase.from('support_tickets').select('*').order('created_at', { ascending: false }).limit(200);
  if (error) return res.status(500).json({ error: 'Could not load tickets' });
  res.json(data);
});

router.patch('/admin/:id', requireUser, adminOnly, async (req, res) => {
  const { status } = req.body;
  if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status' });
  // Only matches a real change, so saving twice sends no second email
  const { data, error } = await supabase.from('support_tickets').update({ status })
    .eq('id', req.params.id).neq('status', status).select().maybeSingle();
  if (error) return res.status(500).json({ error: 'Could not update the ticket' });
  if (data) await sendNotice(data.email, 'Your enquiry was updated', `Ticket ${data.ticket_no} is now: ${status}.`);
  res.json({ updated: Boolean(data) });
});

export default router;
