import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';

const $ = (s) => document.querySelector(s);
const view = $('#view');
let auth;

/* ---------- helpers ---------- */
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat().filter((x) => x != null));
  return n;
}
function toast(type, msg) {
  const t = el('div', { class: `toast glass ${type}` }, el('span', {}, msg));
  $('#toasts').append(t); setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 4000);
}
async function api(path, method = 'GET', body) {
  const token = await auth.currentUser.getIdToken();
  const r = await fetch(`/api/admin${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error?.message || 'Gagal');
  return j.data;
}
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast('error', e.message); } };
const fmt = (ms) => (ms ? new Date(ms).toLocaleString('id-ID') : '-');
const tag = (v) => el('span', { class: `tag ${v}` }, String(v));
const table = (head, rows) => el('div', { class: 'tbl' }, el('table', {}, el('thead', {}, el('tr', {}, head.map((h) => el('th', {}, h)))), el('tbody', {}, rows.length ? rows : el('tr', {}, el('td', { colspan: head.length }, 'Belum ada data')))));
const copy = (t) => navigator.clipboard.writeText(t).then(() => toast('success', 'Disalin'));

/* ---------- views ---------- */
const views = {
  async overview() {
    const d = await api('/overview');
    const s = (n, v) => el('div', { class: 'stat glass' }, el('b', {}, String(v)), el('span', {}, n));
    return [el('h2', {}, 'Overview'), el('div', { class: 'stats' },
      s('Total Users', d.users), s('Total API Keys', d.apiKeys), s('Total API Requests', d.requests),
      s('Accounts Processed', d.accounts), s('Successful', d.success), s('Failed', d.failed), s('Server', d.server))];
  },

  async keys() {
    const root = el('div');
    const box = el('div'), usage = el('div'), list = el('div');
    const name = el('input', { placeholder: 'Nama key (mis. Bot Telegram)', maxlength: 60 });
    const lim = el('input', { type: 'number', min: 1, max: 10000, placeholder: 'Limit/menit (opsional)' });
    const reveal = (k, title) => box.replaceChildren(el('div', { class: 'secret' }, el('b', {}, `${title}. Simpan sekarang, tidak akan ditampilkan lagi.`), el('code', {}, k.secret), el('button', { class: 'btn sm', onclick: () => copy(k.secret) }, 'Copy API Key')));
    const load = guard(async () => {
      const { keys } = await api('/keys');
      const rows = keys.map((k) => el('tr', {},
        el('td', {}, k.name), el('td', {}, el('code', {}, `${k.prefix}…`)), el('td', {}, tag(k.active ? 'on' : 'off')),
        el('td', {}, `${k.stats.total} (${k.stats.success} ok, ${k.stats.failed} gagal)`), el('td', {}, k.rateLimitPerMinute ?? 'default'), el('td', {}, fmt(k.lastUsedAt)),
        el('td', {}, el('div', { class: 'acts' },
          el('button', { class: 'btn sm', onclick: guard(async () => { await api(`/keys/${k.id}`, 'PATCH', { active: !k.active }); await load(); }) }, k.active ? 'Revoke' : 'Aktifkan'),
          el('button', { class: 'btn sm', onclick: guard(async () => { if (!confirm('Regenerate? Key lama langsung tidak berlaku.')) return; reveal(await api(`/keys/${k.id}/regenerate`, 'POST'), 'API Key baru'); await load(); }) }, 'Regenerate'),
          el('button', { class: 'btn sm', onclick: guard(async () => {
            const { requests } = await api(`/keys/${k.id}/usage`);
            usage.replaceChildren(el('div', { class: 'panel glass' }, el('h3', {}, `Request terakhir: ${k.name}`), table(['Waktu', 'Path', 'Status', 'ms'], requests.map((r) => el('tr', {}, el('td', {}, fmt(r.at)), el('td', {}, r.path), el('td', {}, tag(r.success ? 'ok' : 'error'), ` ${r.status}`), el('td', {}, r.ms))))));
          }) }, 'Usage'),
          el('button', { class: 'btn sm danger', onclick: guard(async () => { if (!confirm('Hapus key ini permanen?')) return; await api(`/keys/${k.id}`, 'DELETE'); await load(); }) }, 'Hapus')))));
      list.replaceChildren(el('div', { class: 'panel glass' }, table(['Nama', 'Key', 'Status', 'Request', 'Limit', 'Terakhir dipakai', 'Aksi'], rows)));
    });
    const create = guard(async () => { const k = await api('/keys', 'POST', { name: name.value, rateLimitPerMinute: lim.value }); reveal(k, 'API Key dibuat'); name.value = ''; lim.value = ''; await load(); });
    root.append(el('h2', {}, 'API Keys'), box,
      el('div', { class: 'panel glass' }, el('div', { class: 'inline' }, name, lim, el('button', { class: 'btn primary', onclick: create }, 'Generate API Key'))), list, usage);
    await load();
    return [root];
  },

  async users() {
    const { users } = await api('/users');
    const detail = el('div');
    const rows = users.map((u) => el('tr', {}, el('td', {}, u.email), el('td', {}, tag(u.status)), el('td', {}, u.accountId || '-'), el('td', {}, u.premium ? tag(u.premium.active ? 'on' : 'off') : '-'), el('td', {}, fmt(u.createdAt)),
      el('td', {}, el('div', { class: 'acts' },
        el('button', { class: 'btn sm', onclick: guard(async () => { const d = await api(`/users/${u.id}`); detail.replaceChildren(el('div', { class: 'panel glass' }, el('h3', {}, `Riwayat · ${d.user.email}`), table(['Waktu', 'Aktivitas'], d.activity.map((a) => el('tr', {}, el('td', {}, fmt(a.at)), el('td', {}, a.type)))))); }) }, 'Detail'),
        el('button', { class: 'btn sm', onclick: guard(async () => { await api(`/users/${u.id}`, 'PATCH', { status: u.status === 'blocked' ? 'active' : 'blocked' }); toast('success', 'Akses diperbarui'); show('users'); }) }, u.status === 'blocked' ? 'Buka blokir' : 'Blokir')))));
    return [el('h2', {}, 'Users'), el('div', { class: 'panel glass' }, table(['Email', 'Status', 'Account ID', 'Premium', 'Dibuat', 'Aksi'], rows)), detail];
  },

  async monitor() {
    const d = await api('/monitoring');
    const s = (n, v) => el('div', { class: 'stat glass' }, el('b', {}, el('span', { class: `tag ${v}` }, String(v))), el('span', {}, n));
    return [el('h2', {}, 'Monitoring'), el('div', { class: 'stats' },
      s('Server', d.server), s('Database', d.database), s('Provider CapCut', d.provider),
      el('div', { class: 'stat glass' }, el('b', {}, `${d.avgMs} ms`), el('span', {}, `Rata-rata dari ${d.recent} request terakhir`)),
      el('div', { class: 'stat glass' }, el('b', {}, `${Math.floor(d.uptime / 60)} m`), el('span', {}, 'Uptime instance'))),
      el('div', { class: 'panel glass' }, el('h3', {}, 'Error Logs'), table(['Waktu', 'Path', 'Status', 'Kode'], d.errors.map((e) => el('tr', {}, el('td', {}, fmt(e.at)), el('td', {}, e.path), el('td', {}, e.status), el('td', {}, e.error || '-')))))];
  },

  async settings() {
    const { settings: s } = await api('/settings');
    const f = { name: el('input', { value: s.siteName }), desc: el('textarea', { rows: 3 }, s.description), rl: el('input', { type: 'number', min: 1, max: 10000, value: s.rateLimitPerMinute }), mt: el('input', { type: 'checkbox' }), ap: el('input', { type: 'checkbox' }) };
    f.mt.checked = !!s.maintenance; f.ap.checked = s.apiEnabled !== false;
    const save = guard(async () => { await api('/settings', 'PUT', { siteName: f.name.value, description: f.desc.value, rateLimitPerMinute: f.rl.value, maintenance: f.mt.checked, apiEnabled: f.ap.checked }); toast('success', 'Pengaturan disimpan'); });
    return [el('h2', {}, 'Website Settings'), el('div', { class: 'panel glass' },
      el('label', {}, 'Nama website'), f.name, el('label', {}, 'Deskripsi'), f.desc, el('label', {}, 'Rate limit default (request/menit)'), f.rl,
      el('label', { class: 'sw' }, f.mt, 'Mode maintenance'), el('label', { class: 'sw' }, f.ap, 'API aktif'),
      el('button', { class: 'btn primary', style: 'margin-top:18px', onclick: save }, 'Save changes'))];
  }
};

async function show(name) {
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === name));
  view.replaceChildren(el('div', { class: 'spin' }));
  try { view.replaceChildren(...(await views[name]())); } catch (e) { view.replaceChildren(el('p', { class: 'err' }, e.message)); }
}
$('#tabs').addEventListener('click', (e) => { if (e.target.dataset.t) show(e.target.dataset.t); });

/* ---------- auth ---------- */
const cfg = await fetch('/api/public-config').then((r) => r.json());
if (!cfg.ok || !cfg.data.firebase.apiKey) {
  toast('error', 'Firebase web config belum diisi di environment variables');
} else {
  auth = getAuth(initializeApp(cfg.data.firebase));
  onAuthStateChanged(auth, async (u) => {
    $('#login').hidden = !!u; $('#app').hidden = !u;
    if (u) {
      try { await api('/overview'); show('overview'); }
      catch (e) { toast('error', e.message); await signOut(auth); }
    }
  });
}
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault(); const b = $('#loginBtn'); b.disabled = true;
  try { await signInWithEmailAndPassword(auth, $('#em').value.trim(), $('#pw').value); }
  catch { toast('error', 'Email atau password salah'); }
  b.disabled = false;
});
$('#logout').onclick = () => signOut(auth);
