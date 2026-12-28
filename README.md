# CapCut Premium Free by HanzPiw

Full-stack (Express + Axios + Firebase Firestore/Auth) dengan UI Apple iOS Liquid Glass, sistem API Key sendiri, dan admin dashboard. Siap deploy ke Vercel.

> Bukan layanan resmi CapCut. Project ini **tidak** membypass pembayaran, tidak memakai endpoint internal CapCut, dan tidak memalsukan status Premium.

## Status integrasi CapCut (baca dulu)
CapCut tidak punya API publik untuk registrasi akun atau cek Premium. Karena itu `src/scraper.js` adalah **adapter ke provider berizin** (API mitra/resmi). Selama `CAPCUT_PROVIDER_URL` dan `CAPCUT_PROVIDER_TOKEN` kosong, endpoint `/api/capcut/*` membalas `501 PROVIDER_UNAVAILABLE` dan UI menampilkan "belum tersedia". Semua bagian lain (API key, rate limit, log, admin, Firebase) berjalan nyata.

Kontrak provider (semua pakai `Authorization: Bearer <token>`):

| Method | Path | Body/Query | Respons |
|---|---|---|---|
| POST | `/send` | `{email}` | `{ok, message}` |
| POST | `/verify` | `{email, code}` | `{ok, message}` |
| POST | `/accounts` | `{email}` | `{ok, accountId, message}` |
| GET | `/premium` | `?account=ID` | `{ok, premium, plan, expiresAt}` |

## Setup lokal
1. `npm install`
2. Salin `.env.example` ke `.env`, isi semua nilainya (lihat Firebase di bawah).
3. `npm run dev` lalu buka `http://localhost:3000` (admin: `/admin`).

## Setup Firebase
1. Buat project di Firebase Console, aktifkan **Firestore** (mode production) dan **Authentication > Email/Password**.
2. Project settings > Service accounts > *Generate new private key*. Isi JSON-nya (atau base64-nya: `base64 -w0 key.json`) ke `FIREBASE_SERVICE_ACCOUNT`.
3. Project settings > Your apps > Web app: salin `apiKey`, `authDomain`, `projectId`, `appId` ke `FIREBASE_WEB_*`.
4. Authentication > Users: tambah akun admin (email + password), lalu isi emailnya di `ADMIN_EMAILS` dan **verifikasi emailnya** (admin pertama otomatis jadi owner saat login).
5. Publish `firestore.rules` (menolak semua akses client; backend memakai Admin SDK).
6. `API_KEY_PEPPER`: string acak panjang (`openssl rand -hex 32`). Jangan diganti setelah ada key aktif.

## Deploy Vercel
1. Push ke GitHub, import di Vercel (Framework: Other).
2. Isi semua variabel dari `.env.example` di Settings > Environment Variables.
3. Deploy. `vercel.json` sudah mengarahkan `/api/*` ke `api/index.js` dan `/admin` ke halaman admin.
4. Tambahkan domain Vercel ke Firebase Auth > Settings > Authorized domains.

## Koleksi Firestore
`users` (email, status, accountId, premium), `api_keys` (name, hash, prefix, active, counter), `activity_logs`, `api_requests`, `settings/site`, `admin_users`.

## API
Header: `x-api-key: HP-CAPCUT-XXXX-XXXX-XXXX`. Respons: `{ok:true,data,requestId}` atau `{ok:false,error:{code,message},requestId}`.

- `POST /api/capcut/register` `{email}`: kirim kode verifikasi
- `POST /api/capcut/verify` `{email, code}`: verifikasi dan buat akun
- `GET /api/capcut/status?email=`: status akun di layanan ini
- `GET /api/capcut/premium?email=`: cek Premium lewat provider
- `GET /api/health`: status server/database

Kode error: `NO_API_KEY`, `INVALID_API_KEY`, `KEY_DISABLED` (403), `RATE_LIMITED` (429), `INVALID_EMAIL`, `USER_BLOCKED`, `PROVIDER_UNAVAILABLE` (501), `PROVIDER_TIMEOUT` (504), `MAINTENANCE` (503).

Admin API (`/api/admin/*`) memakai Firebase ID token dan hanya untuk dokumen di `admin_users`.

## Keamanan
- API key disimpan sebagai HMAC-SHA256 (dengan pepper); secret hanya tampil sekali saat dibuat/regenerate.
- Tidak ada secret di frontend; config Firebase web memang publik.
- Rate limit disimpan **in-memory per instance** (Vercel serverless bisa punya banyak instance, jadi limit bersifat perkiraan). Untuk limit ketat lintas instance, pindahkan counter ke Upstash/Redis.

## Catatan
- `public/logo.svg` hanya placeholder. Ganti dengan aset logo CapCut yang sah jika kamu berhak memakainya.
- CSS/JS belum di-minify; jalankan `npx esbuild` atau aktifkan minify di build pipeline kalau perlu.
