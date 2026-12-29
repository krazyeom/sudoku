import Stripe from 'stripe';

export function commerce(league, env = process.env, gateway) {
  const { STRIPE_SECRET_KEY, STRIPE_PRICE_ID, STRIPE_WEBHOOK_SECRET, SITE_URL } = env;
  const enabled = Boolean(STRIPE_SECRET_KEY && STRIPE_PRICE_ID && STRIPE_WEBHOOK_SECRET && SITE_URL);
  const stripe = gateway ?? (enabled ? new Stripe(STRIPE_SECRET_KEY) : null);

  function apply(session, owner) {
    if (!owner || session.metadata?.duel !== owner || session.metadata?.price !== STRIPE_PRICE_ID ||
        session.mode !== 'payment' || session.payment_status !== 'paid') throw new Error('Invalid purchase');
    league.upgrade(owner);
  }

  return {
    enabled,
    async checkout(id) {
      if (!enabled || league.player(id).premium) throw new Error('Checkout unavailable');
      const site = new URL(SITE_URL).origin;
      const session = await stripe.checkout.sessions.create({
        mode:'payment', line_items:[{price:STRIPE_PRICE_ID, quantity:1}],
        metadata:{duel:id, price:STRIPE_PRICE_ID},
        success_url:`${site}/?purchase={CHECKOUT_SESSION_ID}`, cancel_url:`${site}/`,
      });
      return session.url;
    },
    async verify(id, session) {
      if (!enabled || !/^cs_[\w]+$/.test(session)) throw new Error('Invalid session');
      apply(await stripe.checkout.sessions.retrieve(session), id);
    },
    async webhook(req) {
      if (!enabled || req.method !== 'POST') throw new Error('Unavailable');
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 512000) throw new Error('Event too large');
        chunks.push(chunk);
      }
      const event = stripe.webhooks.constructEvent(Buffer.concat(chunks), req.headers['stripe-signature'], STRIPE_WEBHOOK_SECRET);
      if (['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)) {
        const session = event.data.object;
        if (session.metadata?.duel && session.payment_status === 'paid') apply(session, session.metadata.duel);
      }
    },
  };
}
