import { createHmac, randomBytes } from 'node:crypto';
import { db, COL, FieldValue } from './firebase.js';
import { config } from './config.js';

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const seg = () => [...randomBytes(4)].map((b) => ALPHA[b % ALPHA.length]).join('');
const generateSecret = () => `HP-CAPCUT-${seg()}-${seg()}-${seg()}`;
const FORMAT = /^HP-CAPCUT-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/;

export function hashKey(secret) {
  if (!config.pepper) throw new Error('API_KEY_PEPPER belum diisi');
  return createHmac('sha256', config.pepper).update(secret).digest('hex');
}

const publicView = (id, d) => ({
  id, name: d.name, prefix: d.prefix, active: d.active,
  rateLimitPerMinute: d.rateLimitPerMinute ?? null,
  createdAt: d.createdAt?.toMillis?.() ?? null,
  lastUsedAt: d.lastUsedAt?.toMillis?.() ?? null,
  stats: { total: d.totalRequests || 0, success: d.successRequests || 0, failed: d.failedRequests || 0 }
});

export async function createKey({ name, rateLimitPerMinute, createdBy }) {
  const secret = generateSecret();
  const ref = db().collection(COL.keys).doc();
  await ref.set({
    name: String(name || 'Untitled').slice(0, 60),
    hash: hashKey(secret),
    prefix: secret.slice(0, 15),
    active: true,
    rateLimitPerMinute: rateLimitPerMinute ? Number(rateLimitPerMinute) : null,
    totalRequests: 0, successRequests: 0, failedRequests: 0,
    createdBy, createdAt: FieldValue.serverTimestamp()
  });
  return { id: ref.id, secret };
}

export async function regenerateKey(id) {
  const ref = db().collection(COL.keys).doc(id);
  if (!(await ref.get()).exists) return null;
  const secret = generateSecret();
  await ref.update({ hash: hashKey(secret), prefix: secret.slice(0, 15), regeneratedAt: FieldValue.serverTimestamp() });
  return { id, secret };
}

export const setActive = (id, active) => db().collection(COL.keys).doc(id).update({ active: !!active });
export const deleteKey = (id) => db().collection(COL.keys).doc(id).delete();

export async function listKeys() {
  const snap = await db().collection(COL.keys).orderBy('createdAt', 'desc').limit(200).get();
  return snap.docs.map((d) => publicView(d.id, d.data()));
}

export async function validateKey(secret) {
  if (typeof secret !== 'string' || !FORMAT.test(secret)) return null;
  const snap = await db().collection(COL.keys).where('hash', '==', hashKey(secret)).limit(1).get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  return { id: doc.id, ...doc.data() };
}

export async function keyUsage(id) {
  // Tanpa orderBy agar tidak butuh composite index
  const snap = await db().collection(COL.requests).where('keyId', '==', id).limit(200).get();
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data(), at: d.data().at?.toMillis?.() ?? 0 }))
    .sort((a, b) => b.at - a.at).slice(0, 50);
}
