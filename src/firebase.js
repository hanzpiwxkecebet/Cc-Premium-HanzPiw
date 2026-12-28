import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

function credentials() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT belum diisi');
  const text = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
  const json = JSON.parse(text);
  json.private_key = json.private_key?.replace(/\\n/g, '\n');
  return json;
}

function app() {
  return getApps()[0] || initializeApp({ credential: cert(credentials()) });
}

export const db = () => getFirestore(app());
export const adminAuth = () => getAuth(app());
export { FieldValue };
export const COL = {
  users: 'users', keys: 'api_keys', logs: 'activity_logs',
  requests: 'api_requests', settings: 'settings', admins: 'admin_users'
};
