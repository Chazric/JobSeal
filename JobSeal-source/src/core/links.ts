const env = import.meta.env;

export const PRIVACY_URL: string = env.VITE_PRIVACY_URL || 'https://dropproof-legal.onrender.com/privacy.html';
export const TERMS_URL: string = env.VITE_TERMS_URL || 'https://dropproof-legal.onrender.com/terms.html';
export const SUPPORT_URL: string = env.VITE_SUPPORT_URL || 'https://dropproof-legal.onrender.com/support.html';
export const SUPPORT_EMAIL: string = env.VITE_SUPPORT_EMAIL || 'redreishilife+jobseal@gmail.com';

export const supportMailto = (version: string) =>
  `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`JobSeal ${version} support`)}`;
