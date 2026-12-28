import { adminAuth, db, COL, FieldValue } from './firebase.js';
import { config } from './config.js';

/** Verifikasi Firebase ID token + pastikan admin terdaftar. */
export async function adminOnly(req, res, next) {
  try {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ ok: false, error: { code: 'NO_TOKEN', message: 'Login diperlukan' } });
    const decoded = await adminAuth().verifyIdToken(token);
    const email = (decoded.email || '').toLowerCase();
    const ref = db().collection(COL.admins).doc(decoded.uid);
    let doc = await ref.get();
    if (!doc.exists && decoded.email_verified && config.admins.includes(email)) {
      await ref.set({ email, role: 'owner', createdAt: FieldValue.serverTimestamp() });
      doc = await ref.get();
    }
    if (!doc.exists) return res.status(403).json({ ok: false, error: { code: 'NOT_ADMIN', message: 'Akun ini bukan admin' } });
    req.admin = { uid: decoded.uid, email };
    next();
  } catch {
    res.status(401).json({ ok: false, error: { code: 'BAD_TOKEN', message: 'Sesi tidak valid' } });
  }
}
