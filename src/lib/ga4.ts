import { importPKCS8, SignJWT } from 'jose';

// GA4 realtime helper.
// Reads whatever the admin stored on the client's `ga4` integration and returns
// the live active-user count. Supports either a pre-issued access token or a
// Google service-account (JWT -> OAuth token exchange). Never throws: callers
// get `null` when realtime isn't available so the UI can fall back gracefully.

export type Ga4Credentials = {
  property_id?: string;
  propertyId?: string;
  access_token?: string;
  client_email?: string;
  private_key?: string;
  service_account?: { client_email?: string; private_key?: string };
};

export type Ga4RealtimeResult = {
  activeUsers: number;
  topPages: { path: string; users: number }[];
} | null;

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';

function normalizeKey(key: string): string {
  return key.includes('\\n') ? key.replace(/\\n/g, '\n') : key;
}

function resolveServiceAccount(creds: Ga4Credentials) {
  const sa = creds.service_account || {};
  const clientEmail = sa.client_email || creds.client_email;
  const privateKey = sa.private_key || creds.private_key;
  if (!clientEmail || !privateKey) return null;
  return { clientEmail, privateKey: normalizeKey(privateKey) };
}

async function getAccessToken(creds: Ga4Credentials): Promise<string | null> {
  if (creds.access_token) return creds.access_token;

  const sa = resolveServiceAccount(creds);
  if (!sa) return null;

  const now = Math.floor(Date.now() / 1000);
  const assertion = await new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(sa.clientEmail)
    .setSubject(sa.clientEmail)
    .setAudience(TOKEN_URL)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(await importPKCS8(sa.privateKey, 'RS256'));

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) return null;
  const json = await res.json().catch(() => null);
  return json?.access_token || null;
}

export async function fetchGa4Realtime(creds: Ga4Credentials | null | undefined): Promise<Ga4RealtimeResult> {
  try {
    if (!creds) return null;
    const propertyId = creds.property_id || creds.propertyId;
    if (!propertyId) return null;

    const token = await getAccessToken(creds);
    if (!token) return null;

    const res = await fetch(
      `https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runRealtimeReport`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          metrics: [{ name: 'activeUsers' }],
          dimensions: [{ name: 'unifiedScreenName' }],
          limit: 5,
        }),
      }
    );
    if (!res.ok) return null;

    const json = await res.json().catch(() => null);
    const rows: any[] = json?.rows || [];
    if (!rows.length) return { activeUsers: 0, topPages: [] };

    let total = 0;
    const topPages = rows.map((r) => {
      const users = Number(r?.metricValues?.[0]?.value || 0);
      total += users;
      return { path: r?.dimensionValues?.[0]?.value || '/', users };
    });

    return { activeUsers: total, topPages: topPages.sort((a, b) => b.users - a.users) };
  } catch {
    return null;
  }
}
