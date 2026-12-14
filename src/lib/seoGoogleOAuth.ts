// Edge-safe Google OAuth helpers for linking a client's GA4 + Search Console
// to their SEO dashboard. Reuses the app's existing Google OAuth client
// (NEXT_PUBLIC_GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).
//
// The OAuth `state` is a signed, short-lived blob (HMAC, same secret as the
// dashboard session cookie) that carries which seo_client the tokens belong to,
// so the callback can't be pointed at another client.

const encoder = new TextEncoder();

export const SEO_GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/analytics.readonly',
  'https://www.googleapis.com/auth/webmasters.readonly',
  'openid',
  'email',
];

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

const toBase64Url = (bytes: Uint8Array): string => {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const encodePayload = (obj: unknown): string => toBase64Url(encoder.encode(JSON.stringify(obj)));

const decodePayload = <T>(value: string): T => {
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
};

export const googleRedirectUri = (origin: string) =>
  `${origin}/api/seo/oauth/google/callback`;

export type SeoOAuthState = { clientId: string; ts: number };

export async function signState(payload: SeoOAuthState): Promise<string> {
  const data = encodePayload(payload);
  const sig = await crypto.subtle.sign('HMAC', await getKey(), encoder.encode(data));
  return `${data}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifyState(state: string | null): Promise<SeoOAuthState | null> {
  if (!state) return null;
  const idx = state.lastIndexOf('.');
  if (idx < 1) return null;

  const data = state.slice(0, idx);
  const provided = state.slice(idx + 1);
  const expected = toBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', await getKey(), encoder.encode(data))));
  if (provided.length !== expected.length) return null;

  let diff = 0;
  for (let i = 0; i < provided.length; i++) diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff !== 0) return null;

  try {
    const parsed = decodePayload<SeoOAuthState>(data);
    if (!parsed?.clientId) return null;
    if (parsed.ts && Date.now() - parsed.ts > 15 * 60 * 1000) return null; // 15 min
    return parsed;
  } catch {
    return null;
  }
}

export const googleConfigured = () =>
  Boolean(process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

export function googleAuthUrl(origin: string, state: string): string {
  const params = new URLSearchParams({
    client_id: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || '',
    redirect_uri: googleRedirectUri(origin),
    response_type: 'code',
    scope: SEO_GOOGLE_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export type GoogleTokens = {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
};

export async function exchangeGoogleCode(origin: string, code: string): Promise<GoogleTokens | null> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || '',
      client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
      redirect_uri: googleRedirectUri(origin),
      grant_type: 'authorization_code',
    }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.access_token) {
    console.error('[seo/oauth/google] token exchange failed:', json);
    return null;
  }
  return json as GoogleTokens;
}

// Returns a valid access token, refreshing via the stored refresh token when the
// current one has expired. Throws when there is no usable refresh token.
export async function refreshGoogleToken(refreshToken: string): Promise<GoogleTokens> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || '',
      client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.access_token) {
    throw new Error(json?.error_description || json?.error || 'Failed to refresh Google token');
  }
  return json as GoogleTokens;
}

// Discovery helpers used right after a successful consent.
type DiscoveryFetch =
  | { ok: true; status: number; json: any; message: '' }
  | { ok: false; status: number; json: null; message: string };

async function fetchJson(url: string, headers: Record<string, string>): Promise<DiscoveryFetch> {
  try {
    const res = await fetch(url, { headers });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        json: null,
        message: json?.error?.message || text.slice(0, 300) || `HTTP ${res.status}`,
      };
    }
    return { ok: true, status: res.status, json, message: '' };
  } catch (e: any) {
    return { ok: false, status: 0, json: null, message: e?.message || 'network error' };
  }
}

export interface Ga4PropertyOption {
  /** Numeric GA4 property id, e.g. "123456789". */
  id: string;
  name: string;
  account: string | null;
  /** Pre-composed "Account — Property" label for the picker. */
  label: string;
}

export interface GscSiteOption {
  siteUrl: string;
  permissionLevel: string | null;
}

export interface GoogleDiscovery {
  email: string | null;
  /** Defaults (first item of each list) used when nobody has picked yet. */
  ga4PropertyId: string | null;
  siteUrl: string | null;
  /** Every GA4 property + Search Console site the account can see. */
  ga4Properties: Ga4PropertyOption[];
  gscSites: GscSiteOption[];
  /** Why each provider came back empty, so the callback can report it. */
  reasons: { ga4: string | null; gsc: string | null };
}

// Lists every GA4 property and Search Console site the connected account can
// access. An account commonly holds several of each, so the admin picks the one
// that belongs to a given SEO client.
export async function discoverGoogleAccount(accessToken: string): Promise<GoogleDiscovery> {
  const headers = { Authorization: `Bearer ${accessToken}` };

  const [userinfo, ga4, gsc] = await Promise.all([
    fetchJson('https://www.googleapis.com/oauth2/v3/userinfo', headers),
    fetchJson('https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200', headers),
    fetchJson('https://www.googleapis.com/webmasters/v3/sites', headers),
  ]);

  const ga4Properties: Ga4PropertyOption[] = [];
  for (const account of ga4.json?.accountSummaries || []) {
    const accountName = (account?.displayName as string | undefined) || null;
    for (const prop of account?.propertySummaries || []) {
      const raw = prop?.property as string | undefined;
      if (!raw) continue;
      const id = raw.replace(/^properties\//, '');
      const name = (prop?.displayName as string | undefined) || id;
      ga4Properties.push({
        id,
        name,
        account: accountName,
        label: accountName ? `${accountName} — ${name}` : name,
      });
    }
  }

  const gscSites: GscSiteOption[] = (gsc.json?.siteEntry || [])
    .filter((s: any) => s?.siteUrl)
    .map((s: any) => ({
      siteUrl: s.siteUrl as string,
      permissionLevel: (s.permissionLevel as string | undefined) || null,
    }));

  const ga4PropertyId = ga4Properties[0]?.id ?? null;
  const siteUrl = gscSites[0]?.siteUrl ?? null;

  return {
    email: (userinfo.json?.email as string | undefined) || null,
    ga4PropertyId,
    siteUrl,
    ga4Properties,
    gscSites,
    reasons: {
      ga4: ga4.ok
        ? ga4Properties.length ? null : 'GA4 returned an empty property list'
        : `GA4 HTTP ${ga4.status}: ${ga4.message}`,
      gsc: gsc.ok
        ? gscSites.length ? null : 'Search Console returned an empty site list'
        : `Search Console HTTP ${gsc.status}: ${gsc.message}`,
    },
  };
}

