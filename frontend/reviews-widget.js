// Adds approved reviews to the dashboard's product popup (#modalBody).
(() => {
  const API = 'https://nexora-marketplace-xis4.onrender.com/api/reviews/';
  const popup = document.getElementById('modalBody');
  if (!popup) return;

  async function show(id, box) {
    const add = (tag, text, style = '') => {
      const el = document.createElement(tag);
      el.textContent = text;
      el.style.cssText = style;
      box.appendChild(el);
    };
    box.textContent = 'Loading reviews…';
    try {
      const res = await fetch(API + encodeURIComponent(id));
      if (!res.ok) throw new Error(res.status);
      const { average, total, reviews } = await res.json();
      box.textContent = '';
      add('h3', 'Product reviews');
      if (!total) return add('p', 'No reviews yet.');
      add('p', `${average} out of 5, from ${total} verified ${total === 1 ? 'review' : 'reviews'}`, 'font-weight:700');
      for (const r of reviews) {
        add('div', '★'.repeat(r.rating) + '☆'.repeat(5 - r.rating), 'color:#f59e0b;margin-top:12px');
        add('p', r.comment);
        add('small', `Verified buyer · ${new Date(r.created_at).toLocaleDateString('en-KE', { dateStyle: 'medium' })}`);
      }
    } catch (err) {
      console.error(err);
      box.textContent = 'Reviews could not be loaded.';
    }
  }

  // Runs each time the popup content changes
  new MutationObserver(() => {
    const buy = popup.querySelector('[data-add]');
    if (!buy || popup.querySelector('.reviews')) return;
    const box = document.createElement('div');
    box.className = 'reviews';
    box.style.marginTop = '16px';
    popup.appendChild(box);
    show(buy.dataset.add, box);
  }).observe(popup, { childList: true });
})();
