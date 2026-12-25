import { config } from './app.js';

// Use the same storefront origins for preflight and the subsequent request.
export const productionStorefront = 'https://meowstore.vercel.app';
const storefronts = new Set([
  productionStorefront,
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:3000',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174'
]);

try {
  const configured = new URL(config.frontendUrl);
  if (['https:', 'http:'].includes(configured.protocol)) storefronts.add(configured.origin);
} catch {
  // A malformed environment setting must never permit arbitrary origins.
}

export function isStorefront(origin) {
  return storefronts.has(origin);
}

export function acceptsBrowserSource(origin, referer) {
  if (origin == null && !referer) return true;
  try {
    const source = origin ?? new URL(referer).origin;
    return isStorefront(source) || source === 'http://localhost:5002' || source === 'http://127.0.0.1:5002';
  } catch {
    return false;
  }
}
