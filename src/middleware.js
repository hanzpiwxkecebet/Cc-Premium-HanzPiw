import { randomUUID } from 'node:crypto';
import { db, COL, FieldValue } from './firebase.js';
import { config } from './config.js';
import { validateKey } from './api-key.js';

/* ---------- settings (cache 30 dtk) ---------- */
let cache = { at: 0, value: config.defaults };
export async function getSettings(force = false) {
  if (!force && Date.now() - cache.at < 30000) return cache.value;
  const doc = await db().collection(COL.settings).doc('site').get();
  cache = { at: Date.now(), value: { ...config.defaults, ...(doc.exists ? doc.data() : {}) } };
  return cache.value;
}
export const clearSettingsCache = () => { cache.at = 0; };

export const fail = (res, status, code, message) =>
  res.status(status).json({ ok: false, error: { code, message }, requestId: res.locals.requestId });

export const ok = (res, data = {}) => res.json({ ok: true, data, requestId: res.locals.requestId });

export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function requestId(req, res, next) {
  res.locals.requestId = randomUUID();
  res.locals.startedAt = Date.now();
  next();
}

/* ---------- maintenance ---------- */
export const maintenance = wrap(async (req, res, next) => {
  const s = await getSettings();
  if (s.maintenance || !s.apiEnabled) return fail(res, 503, 'MAINTENANCE', 'Layanan sedang dalam pemeliharaan');
  next();
});

/* ---------- rate limit (in-memory per instance) ---------- */
const buckets = new Map();
function hit(id, limit) {
  const now = Date.now();
  const b = buckets.get(id);
  if (!b || now > b.reset) { buckets.set(id, { n: 1, reset: now + 60000 }); return { allowed: true, remaining: limit - 1, reset: now + 60000 }; }
  b.n += 1;
  return { allowed: b.n <= limit, remaining: Math.max(0, limit - b.n), reset: b.reset };
}
setInterval(() => { const t = Date.now(); for (const [k, v] of buckets) if (t > v.reset) buckets.delete(k); }, 60000).unref?.();

/* ---------- API key auth + rate limit + request log ---------- */
export const apiKeyAuth = wrap(async (req, res, next) => {
  const secret = req.get('x-api-key');
  if (!secret) return fail(res, 401, 'NO_API_KEY', 'Header x-api-key wajib diisi');
  const key = await validateKey(secret);
  if (!key) return fail(res, 401, 'INVALID_API_KEY', 'API key tidak valid');
  if (!key.active) return fail(res, 403, 'KEY_DISABLED', 'API key dinonaktifkan');

  const settings = await getSettings();
  const limit = key.rateLimitPerMinute || settings.rateLimitPerMinute;
  const r = hit(key.id, limit);
  res.set({ 'X-RateLimit-Limit': limit, 'X-RateLimit-Remaining': r.remaining, 'X-RateLimit-Reset': Math.ceil(r.reset / 1000) });
  req.apiKey = key;

  const json = res.json.bind(res);
  res.json = async (body) => {
    const success = res.statusCode < 400;
    try {
      const batch = db().batch();
      batch.set(db().collection(COL.requests).doc(), {
        keyId: key.id, path: req.path, method: req.method, status: res.statusCode, success,
        ms: Date.now() - res.locals.startedAt, requestId: res.locals.requestId,
        error: success ? null : body?.error?.code || null, at: FieldValue.serverTimestamp()
      });
      batch.update(db().collection(COL.keys).doc(key.id), {
        totalRequests: FieldValue.increment(1),
        [success ? 'successRequests' : 'failedRequests']: FieldValue.increment(1),
        lastUsedAt: FieldValue.serverTimestamp()
      });
      await batch.commit();
    } catch (e) { console.error('log gagal', e.message); }
    return json(body);
  };

  if (!r.allowed) return fail(res, 429, 'RATE_LIMITED', 'Terlalu banyak request, coba lagi sebentar');
  next();
});

export const logActivity = (type, payload) =>
  db().collection(COL.logs).add({ type, ...payload, at: FieldValue.serverTimestamp() }).catch(() => {});

/* ---------- validasi ---------- */
const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;
export const isEmail = (v) => typeof v === 'string' && v.length <= 254 && EMAIL.test(v);
export const isCode = (v) => typeof v === 'string' && /^[A-Za-z0-9]{4,8}$/.test(v);

export function errorHandler(err, req, res, _next) {
  const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
  if (status >= 500) console.error(`[${res.locals.requestId}]`, err);
  const code = err.code && typeof err.code === 'string' && err.code.startsWith('PROVIDER') ? err.code : status === 400 ? 'BAD_REQUEST' : 'SERVER_ERROR';
  fail(res, status, code, status >= 500 && !err.code?.startsWith?.('PROVIDER') ? 'Terjadi kesalahan server' : err.message);
}
