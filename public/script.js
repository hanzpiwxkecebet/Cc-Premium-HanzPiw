const $ = (s) => document.querySelector(s);
const toasts = $('#toasts');
const ICON = { success: '✓', error: '✕', warning: '!', info: 'i', loading: '' };

function toast(type, msg, ms = 4200) {
  const el = document.createElement('div');
  el.className = `toast glass ${type}`;
  const ic = document.createElement('b');
  if (type === 'loading') ic.className = 'spin'; else ic.textContent = ICON[type];
  const tx = document.createElement('span'); tx.textContent = msg;
  el.append(ic, tx); toasts.append(el);
  const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 300); };
  if (type !== 'loading') setTimeout(close, ms);
  return close;
}

const history = JSON.parse(sessionStorage.getItem('hist') || '[]');
function renderHist() {
  const ul = $('#hist'); ul.replaceChildren();
  for (const h of history.slice(0, 8)) {
    const li = document.createElement('li');
    const a = document.createElement('span'); a.textContent = `${h.action} · ${h.email}`;
    const b = document.createElement('span'); b.className = h.ok ? 'ok' : 'err'; b.textContent = h.ok ? 'Berhasil' : h.msg;
    li.append(a, b); ul.append(li);
  }
}
renderHist();

const setStatus = (t) => { $('#status').textContent = t; };
const keyInput = $('#apikey');
keyInput.value = sessionStorage.getItem('k') || '';
keyInput.addEventListener('change', () => sessionStorage.setItem('k', keyInput.value.trim()));

async function call(action, path, method = 'GET', body) {
  const email = $('#email').value.trim();
  const key = keyInput.value.trim();
  if (!key) { toast('warning', 'Isi API Key dulu'); return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { toast('warning', 'Format email belum benar'); return; }
  const btns = [...document.querySelectorAll('.card .btn')]; btns.forEach((b) => (b.disabled = true));
  const done = toast('loading', 'Memproses…'); setStatus('Memproses…');
  try {
    const url = method === 'GET' ? `${path}?email=${encodeURIComponent(email)}` : path;
    const r = await fetch(url, { method, headers: { 'x-api-key': key, 'content-type': 'application/json' }, body: body ? JSON.stringify({ email, ...body }) : undefined });
    const j = await r.json().catch(() => ({ ok: false, error: { message: 'Respons server tidak valid' } }));
    done();
    if (!j.ok) {
      const msg = j.error?.message || 'Gagal';
      toast(r.status === 501 ? 'warning' : 'error', msg); setStatus(msg);
      history.unshift({ action, email, ok: false, msg: j.error?.code || 'Gagal' });
      return null;
    }
    history.unshift({ action, email, ok: true });
    return j.data;
  } catch {
    done(); toast('error', 'Tidak bisa terhubung ke server'); setStatus('Koneksi gagal');
    history.unshift({ action, email, ok: false, msg: 'Koneksi' });
  } finally {
    btns.forEach((b) => (b.disabled = false));
    sessionStorage.setItem('hist', JSON.stringify(history.slice(0, 20))); renderHist();
  }
}

$('#create').onclick = async () => { const d = await call('Kirim kode', '/api/capcut/register', 'POST', {}); if (d) { toast('success', d.message); setStatus('Kode dikirim. Masukkan kode lalu tekan Verify.'); } };
$('#verify').onclick = async () => {
  const code = $('#code').value.trim();
  if (!/^[A-Za-z0-9]{4,8}$/.test(code)) return toast('warning', 'Kode harus 4–8 karakter');
  const d = await call('Verifikasi', '/api/capcut/verify', 'POST', { code });
  if (d) { toast('success', d.message); setStatus(`Akun dibuat (ID: ${d.accountId}).`); }
};
$('#check').onclick = async () => { const d = await call('Cek status', '/api/capcut/status'); if (d) { setStatus(`Status: ${d.status}${d.accountId ? ` · akun ${d.accountId}` : ''}`); toast('info', `Status ${d.status}`); } };
$('#premium').onclick = async () => {
  const d = await call('Cek premium', '/api/capcut/premium');
  if (d) { const p = d.premium; setStatus(p.active ? `Premium aktif${p.plan ? ` (${p.plan})` : ''}${p.expiresAt ? ` sampai ${p.expiresAt}` : ''}` : 'Premium tidak aktif'); toast(p.active ? 'success' : 'info', p.active ? 'Premium aktif' : 'Premium tidak aktif'); }
};

$('#burger').onclick = (e) => { const o = $('#links').classList.toggle('open'); e.currentTarget.setAttribute('aria-expanded', o); };
document.querySelectorAll('#links a').forEach((a) => a.addEventListener('click', () => $('#links').classList.remove('open')));

fetch('/api/public-config').then((r) => r.json()).then((j) => {
  if (!j.ok) return;
  $('#siteName').textContent = j.data.site.name.replace(' by HanzPiw', '');
  $('#unavail').hidden = j.data.providerAvailable;
  if (j.data.site.maintenance) toast('warning', 'Layanan sedang maintenance', 8000);
}).catch(() => {});
