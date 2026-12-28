import { createHash } from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { db, COL, FieldValue } from './firebase.js';
import { adminOnly } from './auth.js';
import {
  requestId, maintenance, apiKeyAuth, wrap, ok, fail, isEmail, isCode,
  errorHandler, getSettings, clearSettingsCache, logActivity
} from './middleware.js';
import * as keys from './api-key.js';
import * as cap from './scraper.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '20kb' }));
app.use(requestId);

const ts = (v) => v?.toMillis?.() ?? null;
const userId = (email) => createHash('sha256').update(email).digest('hex').slice(0, 24);
const clean = (v) => String(v ?? '').trim().toLowerCase();

/* ================= PUBLIC ================= */
app.get('/api/health', wrap(async (req, res) => {
  let database = 'ok';
  try { await db().collection(COL.settings).doc('site').get(); } catch { database = 'error'; }
  ok(res, { server: 'ok', database, provider: cap.providerConfigured() ? 'configured' : 'not_configured', uptime: Math.round(process.uptime()) });
}));

app.get('/api/public-config', wrap(async (req, res) => {
  const s = await getSettings();
  ok(res, { firebase: config.firebaseWeb, site: { name: s.siteName, description: s.description, maintenance: s.maintenance }, providerAvailable: cap.providerConfigured() });
}));

/* ================= CAPCUT (x-api-key) ================= */
const capcut = express.Router();
capcut.use(maintenance, apiKeyAuth);

capcut.post('/register', wrap(async (req, res) => {
  const email = clean(req.body?.email);
  if (!isEmail(email)) return fail(res, 400, 'INVALID_EMAIL', 'Format email tidak valid');
  const ref = db().collection(COL.users).doc(userId(email));
  const snap = await ref.get();
  if (snap.data()?.status === 'blocked') return fail(res, 403, 'USER_BLOCKED', 'Email ini diblokir');
  const r = await cap.send(email);
  await ref.set({ email, status: snap.data()?.status === 'active' ? 'active' : 'pending',
    createdAt: snap.exists ? snap.data().createdAt : FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  logActivity('register_requested', { userId: ref.id, email, keyId: req.apiKey.id });
  ok(res, { message: r.message || 'Kode verifikasi dikirim', email });
}));

capcut.post('/verify', wrap(async (req, res) => {
  const email = clean(req.body?.email);
  const code = String(req.body?.code ?? '').trim();
  if (!isEmail(email)) return fail(res, 400, 'INVALID_EMAIL', 'Format email tidak valid');
  if (!isCode(code)) return fail(res, 400, 'INVALID_CODE', 'Kode harus 4-8 karakter huruf/angka');
  const ref = db().collection(COL.users).doc(userId(email));
  const snap = await ref.get();
  if (!snap.exists) return fail(res, 404, 'NOT_REQUESTED', 'Minta kode verifikasi dulu');
  if (snap.data().status === 'blocked') return fail(res, 403, 'USER_BLOCKED', 'Email ini diblokir');
  await cap.verify(email, code);
  const acc = await cap.createAccount(email);
  await ref.update({ status: 'active', accountId: acc.accountId, verifiedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  logActivity('account_created', { userId: ref.id, email, keyId: req.apiKey.id });
  ok(res, { message: acc.message || 'Akun berhasil dibuat', accountId: acc.accountId });
}));

async function loadUser(req, res) {
  const email = clean(req.query.email);
  if (!isEmail(email)) { fail(res, 400, 'INVALID_EMAIL', 'Parameter email tidak valid'); return null; }
  const snap = await db().collection(COL.users).doc(userId(email)).get();
  if (!snap.exists) { fail(res, 404, 'NOT_FOUND', 'Email belum terdaftar di layanan ini'); return null; }
  return { ref: snap.ref, id: snap.id, ...snap.data() };
}

capcut.get('/status', wrap(async (req, res) => {
  const u = await loadUser(req, res); if (!u) return;
  ok(res, { email: u.email, status: u.status, accountId: u.accountId || null, premium: u.premium ?? null, updatedAt: ts(u.updatedAt) });
}));

capcut.get('/premium', wrap(async (req, res) => {
  const u = await loadUser(req, res); if (!u) return;
  if (!u.accountId) return fail(res, 409, 'NO_ACCOUNT', 'Akun belum dibuat');
  const r = await cap.checkPremium(u.accountId);
  const premium = { active: !!r.premium, plan: r.plan || null, expiresAt: r.expiresAt || null, checkedAt: Date.now() };
  await u.ref.update({ premium, updatedAt: FieldValue.serverTimestamp() });
  ok(res, { email: u.email, premium });
}));

app.use('/api/capcut', capcut);

/* ================= ADMIN (Firebase ID token) ================= */
const admin = express.Router();
admin.use(adminOnly);
const count = async (q) => (await q.count().get()).data().count;

admin.get('/overview', wrap(async (req, res) => {
  const c = (n) => db().collection(n);
  const [users, apiKeys, requests, accounts, success, failed] = await Promise.all([
    count(c(COL.users)), count(c(COL.keys)), count(c(COL.requests)),
    count(c(COL.users).where('status', '==', 'active')),
    count(c(COL.requests).where('success', '==', true)),
    count(c(COL.requests).where('success', '==', false))
  ]);
  ok(res, { users, apiKeys, requests, accounts, success, failed, server: 'ok', uptime: Math.round(process.uptime()) });
}));

admin.get('/keys', wrap(async (req, res) => ok(res, { keys: await keys.listKeys() })));
admin.post('/keys', wrap(async (req, res) => {
  const rl = req.body?.rateLimitPerMinute;
  if (rl !== undefined && rl !== '' && !(Number(rl) >= 1 && Number(rl) <= 10000)) return fail(res, 400, 'BAD_LIMIT', 'Rate limit 1-10000');
  const k = await keys.createKey({ name: req.body?.name, rateLimitPerMinute: rl || null, createdBy: req.admin.email });
  logActivity('key_created', { keyId: k.id, by: req.admin.email });
  ok(res, k); // secret hanya muncul sekali
}));
admin.post('/keys/:id/regenerate', wrap(async (req, res) => {
  const k = await keys.regenerateKey(req.params.id);
  if (!k) return fail(res, 404, 'NOT_FOUND', 'Key tidak ditemukan');
  logActivity('key_regenerated', { keyId: k.id, by: req.admin.email });
  ok(res, k);
}));
admin.patch('/keys/:id', wrap(async (req, res) => {
  await keys.setActive(req.params.id, req.body?.active);
  logActivity('key_toggled', { keyId: req.params.id, active: !!req.body?.active, by: req.admin.email });
  ok(res, {});
}));
admin.delete('/keys/:id', wrap(async (req, res) => {
  await keys.deleteKey(req.params.id);
  logActivity('key_deleted', { keyId: req.params.id, by: req.admin.email });
  ok(res, {});
}));
admin.get('/keys/:id/usage', wrap(async (req, res) => ok(res, { requests: await keys.keyUsage(req.params.id) })));

admin.get('/users', wrap(async (req, res) => {
  const snap = await db().collection(COL.users).orderBy('createdAt', 'desc').limit(200).get();
  ok(res, { users: snap.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: ts(d.data().createdAt), updatedAt: ts(d.data().updatedAt), verifiedAt: ts(d.data().verifiedAt) })) });
}));
admin.get('/users/:id', wrap(async (req, res) => {
  const doc = await db().collection(COL.users).doc(req.params.id).get();
  if (!doc.exists) return fail(res, 404, 'NOT_FOUND', 'User tidak ditemukan');
  const logs = await db().collection(COL.logs).where('userId', '==', doc.id).limit(100).get();
  const activity = logs.docs.map((d) => ({ ...d.data(), at: ts(d.data().at) })).sort((a, b) => (b.at || 0) - (a.at || 0));
  ok(res, { user: { id: doc.id, ...doc.data(), createdAt: ts(doc.data().createdAt), updatedAt: ts(doc.data().updatedAt), verifiedAt: ts(doc.data().verifiedAt) }, activity });
}));
admin.patch('/users/:id', wrap(async (req, res) => {
  const status = req.body?.status;
  if (!['active', 'pending', 'blocked'].includes(status)) return fail(res, 400, 'BAD_STATUS', 'Status tidak valid');
  await db().collection(COL.users).doc(req.params.id).update({ status, updatedAt: FieldValue.serverTimestamp() });
  logActivity('user_status', { userId: req.params.id, status, by: req.admin.email });
  ok(res, {});
}));

admin.get('/monitoring', wrap(async (req, res) => {
  const snap = await db().collection(COL.requests).orderBy('at', 'desc').limit(100).get();
  const rows = snap.docs.map((d) => ({ ...d.data(), at: ts(d.data().at) }));
  const avg = rows.length ? Math.round(rows.reduce((a, r) => a + (r.ms || 0), 0) / rows.length) : 0;
  let database = 'ok';
  try { await db().collection(COL.settings).doc('site').get(); } catch { database = 'error'; }
  ok(res, {
    server: 'ok', database, provider: cap.providerConfigured() ? 'configured' : 'not_configured',
    uptime: Math.round(process.uptime()), recent: rows.length, avgMs: avg,
    errors: rows.filter((r) => !r.success).slice(0, 30)
  });
}));

admin.get('/settings', wrap(async (req, res) => ok(res, { settings: await getSettings(true) })));
admin.put('/settings', wrap(async (req, res) => {
  const b = req.body || {};
  const rl = Number(b.rateLimitPerMinute);
  if (!(rl >= 1 && rl <= 10000)) return fail(res, 400, 'BAD_LIMIT', 'Rate limit 1-10000');
  const next = {
    siteName: String(b.siteName || '').slice(0, 80) || config.defaults.siteName,
    description: String(b.description || '').slice(0, 300),
    maintenance: !!b.maintenance, apiEnabled: !!b.apiEnabled, rateLimitPerMinute: rl,
    updatedBy: req.admin.email, updatedAt: FieldValue.serverTimestamp()
  };
  await db().collection(COL.settings).doc('site').set(next, { merge: true });
  clearSettingsCache();
  ok(res, {});
}));

app.use('/api/admin', admin);

app.use('/api', (req, res) => fail(res, 404, 'NOT_FOUND', 'Endpoint tidak ditemukan'));
app.use(errorHandler);

export default app;
