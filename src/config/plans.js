// Prices are in paise (4900 = Rs 49). Change them here; the frontend reads them from the API.
export const AI_EDITS_PER_RESUME = 20; // Edit with AI requests allowed for each unlocked resume
export const FREE_PREVIEW_LIMIT = 3; // unpaid, watermarked resumes a user can keep without a credit

const BASE_FEATURES = [
  'Unlimited editing',
  'Clean PDF without watermark',
  'All templates',
  'AI polish and job tailoring',
  `Edit with AI chat (${AI_EDITS_PER_RESUME} edits per resume)`,
  'Download again any time',
];

export const PLANS = [
  { id: 'starter', name: 'Starter', pricePaise: 4900, resumes: 1, badge: null },
  { id: 'plus', name: 'Plus', pricePaise: 9900, resumes: 3, badge: 'Best value' },
  { id: 'pro', name: 'Pro', pricePaise: 19900, resumes: 10, badge: null },
].map((p) => ({
  ...p,
  features: [`${p.resumes} resume${p.resumes > 1 ? 's' : ''} to download`, ...BASE_FEATURES],
}));

export const getPlan = (id) => PLANS.find((p) => p.id === id);