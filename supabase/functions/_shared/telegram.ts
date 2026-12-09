const encoder = new TextEncoder();
const initMaxAgeSeconds = 12 * 60 * 60;

export async function hmac(key: Uint8Array<ArrayBuffer>, value: string) {
  const credential = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', credential, encoder.encode(value)));
}

export function sameText(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length,b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export async function telegramProfile(raw: string, botToken: string, now = Date.now()) {
  if (!raw || raw.length > 8192 || !botToken) return null;
  const data = new URLSearchParams(raw);
  if (new Set(data.keys()).size !== [...data.keys()].length) return null;
  const hash = data.get('hash') ?? '';
  if (!/^[a-f0-9]{64}$/.test(hash)) return null;
  const timestamp = data.get('auth_date') ?? '';
  if (!/^\d{1,12}$/.test(timestamp)) return null;
  const age = Math.floor(now / 1000) - Number(timestamp);
  if (age < -30 || age > initMaxAgeSeconds) return null;
  data.delete('hash');
  data.sort();
  const key = await hmac(encoder.encode('WebAppData'), botToken);
  const bytes = await hmac(key, [...data].map(([k, v]) => k + '=' + v).join('\n'));
  const actual = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
  if (!sameText(actual, hash)) return null;
  try {
    const user = JSON.parse(data.get('user') ?? 'null');
    if (!Number.isSafeInteger(user?.id) || user.id <= 0) return null;
    const username = typeof user.username === 'string' && /^[A-Za-z0-9_]{1,32}$/.test(user.username) ? user.username : null;
    const name = [user.first_name,user.last_name].filter(x=>typeof x==='string').join(' ').replaceAll('\0','').trim().slice(0,200);
    return {id:user.id as number,username,name:name||null};
  } catch {
    return null;
  }
}

export async function telegramUser(raw: string, botToken: string, now = Date.now()) {
  return (await telegramProfile(raw,botToken,now))?.id ?? null;
}
