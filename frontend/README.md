# Nexora Marketplace

1. Copy your `product.html` into `frontend/`, and add `<script src="checkout.js"></script>` just before `</body>`.
2. Put each product's real file in `backend/files/<slug>.zip`. Products without a file can't be bought.
3. Create a PostgreSQL database and run `database/schema.sql` on it.
4. In `backend/`: copy `.env.example` to `.env`, fill it in, `npm install`, then `node --env-file=.env server.js`.
5. In the Paystack dashboard, set the webhook URL to `https://your-domain.com/api/paystack/webhook`.
6. Test with `sk_test_` keys, then switch to live keys.

Product files are not in Git, so upload them to the server separately, on a disk that survives redeploys.
