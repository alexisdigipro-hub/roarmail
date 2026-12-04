// Sealed blobs: everything the connector hands out (client ids, codes, tokens) is sealed with AES-GCM under the Worker's
// secret CONNECTOR_KEY, so nothing has to be stored and nothing handed out can be read or changed by whoever holds it.
const enc = new TextEncoder()
const dec = new TextDecoder()
const keys = new Map()

async function keyOf(secret, use) {
  const k = `${use}:${secret}`
  if (!keys.has(k)) {
    const raw = await crypto.subtle.digest('SHA-256', enc.encode(`roar-connector/${use}/${secret}`))
    keys.set(k, await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']))
  }
  return keys.get(k)
}

const b64u = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0))

/** seal any JSON value for one use ('client', 'code', 'access', 'refresh'); a blob of one use never opens as another */
export async function seal(secret, use, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyOf(secret, use), enc.encode(JSON.stringify(value))))
  const out = new Uint8Array(iv.length + body.length)
  out.set(iv); out.set(body, iv.length)
  return b64u(out)
}

/** open a sealed blob; null when it was not sealed by us for this use, or was changed */
export async function unseal(secret, use, blob) {
  try {
    const all = unb64u(String(blob || ''))
    if (all.length < 29) return null
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.slice(0, 12) }, await keyOf(secret, use), all.slice(12))
    return JSON.parse(dec.decode(plain))
  } catch { return null }
}

/** PKCE: base64url(sha256(verifier)) */
export async function s256(verifier) {
  return b64u(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(verifier))))
}
