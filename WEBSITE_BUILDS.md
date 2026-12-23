# Website builds: setup
1. Run `database/website_orders.sql` in Supabase.
2. Add on Render: `SESSION_SECRET` (long random string, required: the API will not start without it),
   `PAYSTACK_SECRET_KEY` (start with sk_test_), `USD_KES_RATE`, `BREVO_API_KEY`, `MAIL_FROM` (verified sender).
3. Paystack webhook URL: https://nexora-marketplace-xis4.onrender.com/api/builds/webhook
4. Deploy backend and frontend. Signed-in users must sign in again once.
5. Update phase, progress, team, milestones and qa_approved in the Supabase Table editor.
