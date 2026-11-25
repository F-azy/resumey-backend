import { PLANS, getPlan } from '../config/plans.js';
import { env } from '../config/env.js';
import * as Purchase from '../models/purchase.model.js';
import * as Resume from '../models/resume.model.js';
import { createOrder as createRazorpayOrder, verifyPaymentSignature, verifyWebhookSignature } from '../services/razorpay.service.js';
import { httpError } from '../utils/httpError.js';

export const plans = (_req, res) => res.json({ plans: PLANS, currency: 'INR' });

export async function me(req, res, next) {
  try {
    res.json({ credits: await Purchase.credits(req.user.id) });
  } catch (err) {
    next(err);
  }
}

// Amount and credits always come from the server's plan list, never from the browser
export async function createOrder(req, res, next) {
  try {
    const plan = getPlan(req.body.planId);
    if (!plan) throw httpError(400, 'Choose a valid plan');

    const order = await createRazorpayOrder({
      amountPaise: plan.pricePaise,
      receipt: `rs_${req.user.id}_${Date.now()}`,
      notes: { userId: String(req.user.id), planId: plan.id },
    });
    await Purchase.create({
      userId: req.user.id, planId: plan.id, amountPaise: plan.pricePaise, resumesAllowed: plan.resumes, orderId: order.id,
    });
    res.status(201).json({ orderId: order.id, amount: order.amount, currency: order.currency, keyId: env.razorpay.keyId, planName: plan.name });
  } catch (err) {
    next(err);
  }
}

export async function verify(req, res, next) {
  try {
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature, resumeId } = req.body;
    const purchase = orderId && (await Purchase.findByOrder(orderId));
    if (!purchase || purchase.user_id !== req.user.id) throw httpError(404, 'Order not found');
    if (!verifyPaymentSignature(orderId, paymentId, signature)) throw httpError(400, 'Payment could not be verified');

    await Purchase.markPaid(orderId, paymentId);

    let unlocked = false;
    if (resumeId) {
      unlocked = Boolean(await Purchase.unlockResume(req.user.id, resumeId));
      if (!unlocked) unlocked = Boolean((await Resume.findById(resumeId, req.user.id))?.unlocked_at);
    }
    res.json({ credits: await Purchase.credits(req.user.id), unlocked });
  } catch (err) {
    next(err);
  }
}

// Razorpay calls this even if the customer closes the tab right after paying. It needs the raw body.
export async function webhook(req, res) {
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  if (!verifyWebhookSignature(raw, req.get('X-Razorpay-Signature'))) return res.status(400).json({ error: 'Invalid signature' });

  try {
    const event = JSON.parse(raw);
    if (['payment.captured', 'order.paid'].includes(event.event)) {
      const payment = event.payload?.payment?.entity;
      const orderId = payment?.order_id || event.payload?.order?.entity?.id;
      if (orderId && (await Purchase.findByOrder(orderId))) await Purchase.markPaid(orderId, payment?.id || null);
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('webhook:', err.message);
    res.status(500).json({ error: 'Webhook failed' });
  }
}