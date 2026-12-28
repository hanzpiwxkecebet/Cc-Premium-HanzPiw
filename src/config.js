const env = process.env;
export const config = {
  port: Number(env.PORT || 3000),
  admins: (env.ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  pepper: env.API_KEY_PEPPER || '',
  provider: {
    url: (env.CAPCUT_PROVIDER_URL || '').replace(/\/$/, ''),
    token: env.CAPCUT_PROVIDER_TOKEN || '',
    timeout: Number(env.PROVIDER_TIMEOUT_MS || 10000)
  },
  firebaseWeb: {
    apiKey: env.FIREBASE_WEB_API_KEY || '',
    authDomain: env.FIREBASE_AUTH_DOMAIN || '',
    projectId: env.FIREBASE_PROJECT_ID || '',
    appId: env.FIREBASE_APP_ID || ''
  },
  defaults: {
    siteName: 'CapCut Premium Free by HanzPiw',
    description: 'Layanan pendaftaran dan pengecekan akun CapCut melalui integrasi yang berizin.',
    maintenance: false,
    apiEnabled: true,
    rateLimitPerMinute: 30
  }
};
