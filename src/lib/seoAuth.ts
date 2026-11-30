// Edge-safe helpers for the password-gated public SEO dashboards.
// The session cookie holds "<clientId>.<hmac>" signed with a server secret,
// so it cannot be forged without the secret.

const encoder = new TextEncoder();

const getSecret = () =>
  process.env.SEO_COOKIE_SECRET ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'seo-dashboard-dev-secret';

async function getKey(): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(getSecret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

function toBase64Url(bytes: Uint8Array): string {
  let str = '';
  for (const b of bytes) str += String.fromCharCode(b);
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const seoCookieName = (slug: string) => `seo_${slug.toLowerCase()}`;

export async function signSeoToken(clientId: string): Promise<string> {
  const key = await getKey();
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(clientId));
  return `${clientId}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifySeoToken(token: string | null | undefined): Promise<string | null> {
  if (!token) return null;
  const idx = token.lastIndexOf('.');
  if (idx < 1) return null;

  const clientId = token.slice(0, idx);
  const provided = token.slice(idx + 1);
  const key = await getKey();
  const expected = toBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(clientId))));

  if (provided.length !== expected.length) return null;
  let diff = 0;
  for (let i = 0; i < provided.length; i++) {
    diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0 ? clientId : null;
}
