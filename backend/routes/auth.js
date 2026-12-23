import express from 'express';
import { OAuth2Client } from 'google-auth-library';
import { supabase } from '../config/database.js';

import { signSession, isAdmin } from '../config/session.js';

const router = express.Router();
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

router.post('/google', async (req, res) => {
  try {
    const { idToken } = req.body;
    if (!idToken) return res.status(400).json({ error: 'Missing idToken' });

    const ticket = await googleClient.verifyIdToken({
      idToken,
      audience: process.env.GOOGLE_CLIENT_ID
    });
    const payload = ticket.getPayload();
    if (!payload.email_verified) return res.status(401).json({ error: 'Google email is not verified' });

    const { data: profile, error } = await supabase
      .from('profiles')
      .upsert({
        google_sub: payload.sub,
        email: payload.email,
        full_name: payload.name,
        avatar_url: payload.picture,
        last_login_at: new Date().toISOString()
      }, { onConflict: 'google_sub' })
      .select()
      .single();

    if (error) throw error;

    const { data: roleData } = await supabase
      .from('user_roles')
      .select('roles(name)')
      .eq('user_id', profile.id)
      .maybeSingle();

    res.json({
      user: {
        token: signSession(profile),
        is_admin: isAdmin(payload.email),
        id: profile.id,
        email: profile.email,
        full_name: profile.full_name,
        avatar_url: profile.avatar_url,
        role: roleData?.roles?.name || 'customer'
      }
    });
  } catch (err) {
    console.error('POST /api/auth/google error:', err);
    res.status(401).json({ error: 'Invalid Google token' });
  }
});

export default router;
