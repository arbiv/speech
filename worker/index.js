// Minimal backend for the vehicles-game admin recorder.
// Two endpoints:
//   POST /login  { password }                     -> { token, exp }
//   POST /save   { vehicleId, audioBase64, token } -> commits the recording to GitHub
//
// Secrets (set via `wrangler secret put <NAME>`, never committed):
//   ADMIN_PASSWORD  - the admin login password
//   GITHUB_TOKEN    - fine-grained PAT scoped to this repo only, Contents: read & write
//   SESSION_SECRET  - random string used to sign session tokens
//
// Non-secret config lives in wrangler.toml under [vars].

const VEHICLE_IDS = [
  'sailboat', 'motorboat', 'yacht', 'cruise-ship', 'cargo-ship',
  'car', 'bus', 'truck', 'motorcycle', 'bicycle', 'police-car',
  'airplane', 'helicopter', 'hot-air-balloon',
];

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12h
const MAX_AUDIO_BASE64_LENGTH = 8 * 1024 * 1024; // ~6MB decoded, plenty for a short sentence clip

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
  });
}

function bufToBase64Url(buf) {
  let binary = '';
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBuf(str) {
  str = str.replace(/-/g, '+').replace(/_/g, '/');
  while (str.length % 4) str += '=';
  const binary = atob(str);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

async function hmacKey(secret) {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

async function signToken(secret, exp) {
  const payloadB64 = bufToBase64Url(new TextEncoder().encode(JSON.stringify({ exp })));
  const key = await hmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  return `${payloadB64}.${bufToBase64Url(sig)}`;
}

async function verifyToken(secret, token) {
  if (typeof token !== 'string' || !token.includes('.')) return false;
  const [payloadB64, sigB64] = token.split('.');
  try {
    const key = await hmacKey(secret);
    const valid = await crypto.subtle.verify(
      'HMAC', key, base64UrlToBuf(sigB64), new TextEncoder().encode(payloadB64)
    );
    if (!valid) return false;
    const payload = JSON.parse(new TextDecoder().decode(base64UrlToBuf(payloadB64)));
    return typeof payload.exp === 'number' && Date.now() < payload.exp;
  } catch {
    return false;
  }
}

// Not truly constant-time (early length exit), but sufficient to avoid a
// naive early-byte-mismatch timing leak for a low-value internal admin tool.
function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

async function handleLogin(request, env, origin) {
  const body = await request.json().catch(() => null);
  if (!body || !timingSafeEqual(body.password, env.ADMIN_PASSWORD)) {
    return json({ error: 'invalid_password' }, 401, origin);
  }
  const exp = Date.now() + TOKEN_TTL_MS;
  const token = await signToken(env.SESSION_SECRET, exp);
  return json({ token, exp }, 200, origin);
}

async function ghRequest(env, path, options = {}) {
  return fetch(`https://api.github.com${path}`, {
    ...options,
    headers: {
      'Authorization': `Bearer ${env.GITHUB_TOKEN}`,
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'speech-vehicles-admin-worker',
      ...(options.headers || {}),
    },
  });
}

async function ensureRecordingsBranch(env) {
  const branchPath = `/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/git/ref/heads/${env.GITHUB_BRANCH}`;
  const check = await ghRequest(env, branchPath);
  if (check.status === 200) return;
  if (check.status !== 404) throw new Error(`Unexpected branch check status ${check.status}`);

  const mainRef = await ghRequest(env, `/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/git/ref/heads/main`);
  if (!mainRef.ok) throw new Error('Failed to read main ref');
  const { object } = await mainRef.json();

  const create = await ghRequest(env, `/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/git/refs`, {
    method: 'POST',
    body: JSON.stringify({ ref: `refs/heads/${env.GITHUB_BRANCH}`, sha: object.sha }),
  });
  if (!create.ok) throw new Error('Failed to create recordings branch');
}

async function handleSave(request, env, origin) {
  const body = await request.json().catch(() => null);
  if (!body) return json({ error: 'invalid_body' }, 400, origin);
  const { vehicleId, audioBase64, token } = body;

  if (!(await verifyToken(env.SESSION_SECRET, token))) {
    return json({ error: 'unauthorized' }, 401, origin);
  }
  if (!VEHICLE_IDS.includes(vehicleId)) {
    return json({ error: 'unknown_vehicle' }, 400, origin);
  }
  if (typeof audioBase64 !== 'string' || audioBase64.length === 0) {
    return json({ error: 'missing_audio' }, 400, origin);
  }
  if (audioBase64.length > MAX_AUDIO_BASE64_LENGTH) {
    return json({ error: 'audio_too_large' }, 413, origin);
  }

  try {
    await ensureRecordingsBranch(env);

    const path = `audio/vehicles/${vehicleId}.webm`;
    const existing = await ghRequest(
      env,
      `/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/${path}?ref=${env.GITHUB_BRANCH}`
    );
    let sha;
    if (existing.status === 200) {
      sha = (await existing.json()).sha;
    } else if (existing.status !== 404) {
      throw new Error(`Unexpected content check status ${existing.status}`);
    }

    const put = await ghRequest(env, `/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/contents/${path}`, {
      method: 'PUT',
      body: JSON.stringify({
        message: `admin: record ${vehicleId} sentence`,
        content: audioBase64,
        branch: env.GITHUB_BRANCH,
        ...(sha ? { sha } : {}),
      }),
    });
    if (!put.ok) {
      const detail = await put.text();
      return json({ error: 'github_write_failed', detail }, 502, origin);
    }
    const result = await put.json();
    return json({ ok: true, path, commit: result.commit && result.commit.sha }, 200, origin);
  } catch (err) {
    return json({ error: 'server_error', detail: String(err) }, 500, origin);
  }
}

export default {
  async fetch(request, env) {
    const origin = env.ALLOWED_ORIGIN || '*';

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders(origin) });
    }

    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/login') {
      return handleLogin(request, env, origin);
    }
    if (request.method === 'POST' && url.pathname === '/save') {
      return handleSave(request, env, origin);
    }
    return json({ error: 'not_found' }, 404, origin);
  },
};
