#!/usr/bin/env python3
"""Developer ID signing for the RoarMail desktop app outside the App Store (Alex, 3 Dec: "the downloaded apps must open
with no warning"). Run on GitHub's Mac before electron-builder.

No signing key is ever stored: the RSA key is derived, always the same, from the App Store Connect key that is already
a repository secret (ASC_KEY_P8), so whoever holds that key could make certificates anyway. The Developer ID
Application certificate for that key is found among the account's certificates (its public key matches), or made once
through the App Store Connect API. Out comes a .p12 (the key, the certificate and Apple's intermediate) for
electron-builder (CSC_LINK / CSC_KEY_PASSWORD) and the API key as a file for notarization.

Reads ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8; writes $OUT/devid.p12 and $OUT/asc.p8 and prints the export lines to
$GITHUB_ENV.
"""
import base64, hashlib, hmac, json, os, secrets, sys, time, urllib.request, urllib.error
from cryptography import x509
from cryptography.x509.oid import NameOID
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa, utils
from cryptography.hazmat.primitives.serialization import pkcs12

KEY_ID = os.environ.get('ASC_KEY_ID', '')
ISSUER = os.environ.get('ASC_ISSUER_ID', '')
P8 = os.environ.get('ASC_KEY_P8', '')
OUT = os.environ.get('OUT') or os.environ.get('RUNNER_TEMP') or '/tmp'
if not (KEY_ID and ISSUER and P8):
    print('::error::ASC_KEY_ID, ASC_ISSUER_ID and ASC_KEY_P8 are needed'); sys.exit(1)

# ---- the signing key, the same every run ----
class Drbg:
    def __init__(self, seed): self.k, self.n = seed, 0
    def take(self, size):
        out = b''
        while len(out) < size:
            self.n += 1
            out += hmac.new(self.k, self.n.to_bytes(8, 'big'), hashlib.sha256).digest()
        return out[:size]
    def num(self, bits): return int.from_bytes(self.take(bits // 8), 'big')

def probable_prime(n, rnd):
    if n < 2: return False
    for p in (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37):
        if n % p == 0: return n == p
    d, s = n - 1, 0
    while d % 2 == 0: d //= 2; s += 1
    for _ in range(48):
        a = 2 + rnd.num(1024) % (n - 3)
        x = pow(a, d, n)
        if x in (1, n - 1): continue
        for _ in range(s - 1):
            x = pow(x, 2, n)
            if x == n - 1: break
        else: return False
    return True

def prime(rnd, bits, e):
    while True:
        c = rnd.num(bits) | (3 << (bits - 2)) | 1
        for _ in range(20000):
            if (c - 1) % e and probable_prime(c, rnd): return c
            c += 2

seed = hmac.new(P8.strip().encode(), b'roarme-developer-id-v1', hashlib.sha256).digest()
rnd = Drbg(seed)
E = 65537
p = prime(rnd, 1024, E)
q = prime(rnd, 1024, E)
if p < q: p, q = q, p
n = p * q
d = pow(E, -1, (p - 1) * (q - 1))
key = rsa.RSAPrivateNumbers(p, q, d, d % (p - 1), d % (q - 1), pow(q, -1, p), rsa.RSAPublicNumbers(E, n)).private_key()
print(f'Signing key ready ({n.bit_length()} bits)')

# ---- App Store Connect ----
asc_key = serialization.load_pem_private_key(P8.encode(), None)
def jwt():
    b = lambda x: base64.urlsafe_b64encode(x).rstrip(b'=')
    now = int(time.time())
    head = b(json.dumps({'alg': 'ES256', 'kid': KEY_ID, 'typ': 'JWT'}).encode())
    body = b(json.dumps({'iss': ISSUER, 'iat': now, 'exp': now + 1100, 'aud': 'appstoreconnect-v1'}).encode())
    r, s = utils.decode_dss_signature(asc_key.sign(head + b'.' + body, ec.ECDSA(hashes.SHA256())))
    return (head + b'.' + body + b'.' + b(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))).decode()

def api(method, path, body=None):
    req = urllib.request.Request('https://api.appstoreconnect.apple.com' + path, method=method,
                                 data=json.dumps(body).encode() if body else None,
                                 headers={'Authorization': 'Bearer ' + jwt(), 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(req) as r: return json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        raise RuntimeError(f'{method} {path.split("?")[0]}: {e.code} {e.read().decode()[:600]}')

TYPES = ('DEVELOPER_ID_APPLICATION_G2', 'DEVELOPER_ID_APPLICATION')
mine = key.public_key().public_numbers().n
cert = None
for c in api('GET', '/v1/certificates?limit=200').get('data', []):
    a = c['attributes']
    if a.get('certificateType') not in TYPES or not a.get('certificateContent'): continue
    x = x509.load_der_x509_certificate(base64.b64decode(a['certificateContent']))
    if getattr(x.public_key().public_numbers(), 'n', None) == mine:
        cert = x; print(f'Developer ID certificate found: {a.get("name")} until {a.get("expirationDate")}'); break

if cert is None:
    csr = (x509.CertificateSigningRequestBuilder()
           .subject_name(x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, 'RoarMe GitHub Developer ID'),
                                    x509.NameAttribute(NameOID.COUNTRY_NAME, 'GR')]))
           .sign(key, hashes.SHA256()))
    pem = csr.public_bytes(serialization.Encoding.PEM).decode()
    last = None
    for t in TYPES:
        try:
            made = api('POST', '/v1/certificates', {'data': {'type': 'certificates', 'attributes': {'certificateType': t, 'csrContent': pem}}})
            cert = x509.load_der_x509_certificate(base64.b64decode(made['data']['attributes']['certificateContent']))
            print(f'Developer ID certificate made ({t})'); break
        except RuntimeError as e:
            last = e; print(f'{t}: {e}')
    if cert is None:
        # Apple lets only the Account Holder make a Developer ID certificate. The request below carries only the public
        # key: uploaded once at developer.apple.com > Certificates > + > Developer ID Application, the certificate it
        # gives is found by the next run (the private key never leaves this script).
        print('----- CSR FOR DEVELOPER.APPLE.COM -----')
        print(pem.strip())
        print('----- END CSR -----')
        print(f'::error title=Developer ID::Apple did not give a Developer ID Application certificate to this API key. {last}')
        sys.exit(2)

# ---- Apple's intermediate for the chain ----
issuer = cert.issuer.rfc4514_string()
ca_url = 'https://www.apple.com/certificateauthority/DeveloperIDG2CA.cer' if 'G2' in issuer else 'https://www.apple.com/certificateauthority/DeveloperIDCA.cer'
with urllib.request.urlopen(ca_url) as r: ca = x509.load_der_x509_certificate(r.read())
print(f'Issuer: {issuer}')

pw = secrets.token_urlsafe(24)
enc = (serialization.PrivateFormat.PKCS12.encryption_builder().kdf_rounds(50000)
       .key_cert_algorithm(pkcs12.PBES.PBESv1SHA1And3KeyTripleDESCBC).hmac_hash(hashes.SHA1()).build(pw.encode()))
p12 = pkcs12.serialize_key_and_certificates(b'RoarMe Developer ID', key, cert, [ca], enc)
p12_path = os.path.join(OUT, 'devid.p12')
p8_path = os.path.join(OUT, 'asc.p8')
open(p12_path, 'wb').write(p12)
open(p8_path, 'w').write(P8)
os.chmod(p12_path, 0o600); os.chmod(p8_path, 0o600)
# Our own keychain: electron-builder's temporary one failed to unlock on GitHub's Mac (set-key-partition-list,
# 3 Dec), so the identity goes into a keychain made here and electron-builder is told its name (CSC_NAME, CSC_KEYCHAIN).
import subprocess
cn = cert.subject.get_attributes_for_oid(NameOID.COMMON_NAME)[0].value
name = cn.split(': ', 1)[1] if ': ' in cn else cn
kc = os.path.join(OUT, 'roarme-sign.keychain-db')
kpw = secrets.token_urlsafe(24)
print(f'::add-mask::{pw}'); print(f'::add-mask::{kpw}')
def sec(*a): subprocess.run(['security', *a], check=True, stdout=subprocess.DEVNULL)
if os.path.exists(kc): os.remove(kc)
sec('create-keychain', '-p', kpw, kc)
sec('set-keychain-settings', '-lut', '21600', kc)
sec('unlock-keychain', '-p', kpw, kc)
sec('import', p12_path, '-k', kc, '-P', pw, '-T', '/usr/bin/codesign', '-T', '/usr/bin/security', '-T', '/usr/bin/productbuild')
sec('set-key-partition-list', '-S', 'apple-tool:,apple:,codesign:', '-s', '-k', kpw, kc)
listed = subprocess.run(['security', 'list-keychains', '-d', 'user'], capture_output=True, text=True).stdout
kcs = [x.strip().strip('"') for x in listed.split() if x.strip()]
sec('list-keychains', '-d', 'user', '-s', kc, *[k for k in kcs if k != kc])
found = subprocess.run(['security', 'find-identity', '-v', '-p', 'codesigning', kc], capture_output=True, text=True).stdout
print(found.strip())
env = os.environ.get('GITHUB_ENV')
if env:
    with open(env, 'a') as f:
        f.write(f'CSC_NAME={name}\nCSC_KEYCHAIN={kc}\nAPPLE_API_KEY={p8_path}\nAPPLE_API_KEY_ID={KEY_ID}\nAPPLE_API_ISSUER={ISSUER}\n')
print('Ready to sign and notarize')
