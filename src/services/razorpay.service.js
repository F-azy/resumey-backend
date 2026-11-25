import crypto from 'crypto';
import { env } from '../config/env.js';
import { httpError } from '../utils/httpError.js';

const hmac = (secret, text) => crypto.createHmac('sha256', secret).update(text).digest('hex');

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

export async function createOrder({ amountPaise, receipt, notes }) {
  const { keyId, keySecret } = env.razorpay;
  if (!keyId || !keySecret) throw httpError(500, 'Payments are not configured on the server');

  const res = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
    },
    body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt, notes }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw httpError(502, data?.error?.description || 'Could not start the payment');
  return data;
}

// Checkout returns order_id, payment_id and a signature of "order_id|payment_id" made with your key secret
export const verifyPaymentSignature = (orderId, paymentId, signature) =>
  Boolean(env.razorpay.keySecret) && safeEqual(hmac(env.razorpay.keySecret, `${orderId}|${paymentId}`), signature);

// Webhooks sign the raw request body with the webhook secret
export const verifyWebhookSignature = (rawBody, signature) =>
  Boolean(env.razorpay.webhookSecret) && safeEqual(hmac(env.razorpay.webhookSecret, rawBody), signature);