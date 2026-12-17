import axios from './axiosClient.js';
export const getCommercePolicy = signal => axios.get('/api/home/commerce-policy', { signal }).then(r => r.data);
export const getAdminCommercePolicy = () => axios.get('/api/admin/commerce-policy').then(r => r.data);
export const saveCommercePolicy = policy => axios.put('/api/admin/commerce-policy', { revision: policy.revision, plans: policy.plans, tiers: policy.tiers }).then(r => r.data);
export const rentalPlanPrice = (plan, bookPrice) => Math.round(plan.useBookPrice && Number(bookPrice) > 0 ? Number(bookPrice) : plan.priceKhoai);

// A missing/disabled plan is different from an active plan priced at zero.
export function activePlanPrice(plans, key, bookPrice) {
  const plan = Array.isArray(plans) && plans.find(p => p?.active && p.key === key);
  if (!plan || plan.priceKhoai == null || (key === '7' && Number(plan.durationDays) !== 7)) return null;
  const price = rentalPlanPrice(plan, bookPrice);
  return Number.isFinite(price) && price >= 0 ? price : null;
}

export const weeklyRentalPrice = (plans, bookPrice) => activePlanPrice(plans, '7', bookPrice);

export const rentalPriceLabel = price => price == null ? 'Chưa có giá' : `${price} Khoai`;

export const discountedRentalTotal = (subtotal, discountPercent = 0, coupon = 0) => Math.max(0, Math.round(subtotal - Math.min(subtotal, subtotal * discountPercent / 100 + coupon)));
