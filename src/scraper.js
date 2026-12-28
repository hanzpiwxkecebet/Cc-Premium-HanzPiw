import axios from 'axios';
import { config } from './config.js';

/**
 * Adapter ke provider CapCut yang BERIZIN (mitra/API resmi).
 * CapCut tidak menyediakan API publik untuk registrasi akun atau cek Premium,
 * jadi file ini TIDAK memakai endpoint internal. Isi CAPCUT_PROVIDER_URL dan
 * CAPCUT_PROVIDER_TOKEN jika kamu punya akses resmi. Kontrak ada di README.
 *
 * Provider harus menyediakan:
 *   POST {url}/send            {email}               -> {ok, message}
 *   POST {url}/verify          {email, code}         -> {ok, message}
 *   POST {url}/accounts        {email}               -> {ok, accountId, message}
 *   GET  {url}/premium?account=ID                    -> {ok, premium, plan, expiresAt}
 */
export class UnavailableError extends Error {
  constructor(message = 'Integrasi CapCut resmi belum dikonfigurasi.') {
    super(message);
    this.code = 'PROVIDER_UNAVAILABLE';
    this.status = 501;
  }
}

export const providerConfigured = () => Boolean(config.provider.url && config.provider.token);

function client() {
  if (!providerConfigured()) throw new UnavailableError();
  return axios.create({
    baseURL: config.provider.url,
    timeout: config.provider.timeout,
    headers: { Authorization: `Bearer ${config.provider.token}` }
  });
}

async function call(fn) {
  try {
    const { data } = await fn(client());
    if (!data || data.ok !== true) {
      const err = new Error(data?.message || 'Provider menolak permintaan');
      err.code = 'PROVIDER_REJECTED'; err.status = 422;
      throw err;
    }
    return data;
  } catch (e) {
    if (e.code === 'PROVIDER_UNAVAILABLE' || e.code === 'PROVIDER_REJECTED') throw e;
    const err = new Error(e.code === 'ECONNABORTED' ? 'Provider timeout' : 'Provider tidak dapat dihubungi');
    err.code = e.code === 'ECONNABORTED' ? 'PROVIDER_TIMEOUT' : 'PROVIDER_ERROR';
    err.status = e.code === 'ECONNABORTED' ? 504 : 502;
    throw err;
  }
}

export const send = (email) => call((c) => c.post('/send', { email }));
export const verify = (email, code) => call((c) => c.post('/verify', { email, code }));
export const createAccount = (email) => call((c) => c.post('/accounts', { email }));
export const checkPremium = (account) => call((c) => c.get('/premium', { params: { account } }));
