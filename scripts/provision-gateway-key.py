#!/usr/bin/env python3
"""
P-deploy: provision the non-personal `svc-documents` Gateway account and the HebatAI Documents production API key
(pattern of the CRM C12.4 script; D-032, ADR-0001). Run it yourself:  python3 scripts/provision-gateway-key.py
- Admin email/password are asked interactively (password hidden) and are never stored or printed.
- The svc-documents password and the API key are written ONLY to ~/.prisma-secrets/documents-production.env (mode 600).
- Output shows HTTP statuses and the key prefix only.
- Safe to re-run: if svc-documents already exists, its stored password is reused.
"""
import getpass, json, os, secrets, string, sys, time, urllib.error, urllib.request

GW = 'https://hebatai-ai-server.vercel.app/api/v1'
APP_ID = 'document-management'
SVC_EMAIL = 'svc-documents@hebatai.example'
SECRETS = os.path.expanduser('~/.prisma-secrets/documents-production.env')


def call(method, path, body=None, token=None):
    # Only send content-type with a body: Fastify rejects an empty body declared as JSON (400).
    headers = {**({'content-type': 'application/json'} if body is not None else {}), **({'authorization': f'Bearer {token}'} if token else {})}
    req = urllib.request.Request(GW + path, method=method, data=None if body is None else json.dumps(body).encode(), headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return r.status, json.loads(r.read() or b'{}')
    except urllib.error.HTTPError as e:
        try: data = json.loads(e.read() or b'{}')
        except ValueError: data = {}
        return e.code, data


def load_secrets():
    out = {}
    if os.path.exists(SECRETS):
        for line in open(SECRETS):
            if '=' in line and not line.startswith('#'):
                k, v = line.rstrip('\n').split('=', 1); out[k] = v
    return out


def save_secrets(values):
    values = {**load_secrets(), **values}  # merge: keep other entries (e.g. DEMO_PASSWORD)
    os.makedirs(os.path.dirname(SECRETS), mode=0o700, exist_ok=True)
    fd = os.open(SECRETS, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'w') as f:
        f.write('# HebatAI Documents production secrets. Move to a password manager, then delete this file.\n')
        for k, v in values.items(): f.write(f'{k}={v}\n')


def die(msg):
    print('STOP:', msg); sys.exit(1)


stored = load_secrets()
print('Gateway:', GW)
admin_email = input('Admin Gateway email: ').strip()
admin_pw = getpass.getpass('Admin Gateway password (hidden): ')
s, d = call('POST', '/auth/login', {'email': admin_email, 'password': admin_pw})
admin_pw = None
if s != 200: die(f'admin login failed ({s}): {d.get("error", {}).get("message")}')
if d['user'].get('role') != 'admin': die('this account is not a Gateway admin')
admin = d['token']; print('admin login: 200')

# 1. svc-documents account (register, or reuse the stored password on re-run)
if 'SVC_DOCUMENTS_PASSWORD' in stored:
    svc_pw = stored['SVC_DOCUMENTS_PASSWORD']
    s, d = call('POST', '/auth/login', {'email': SVC_EMAIL, 'password': svc_pw}); print('svc-documents login (existing):', s)
else:
    svc_pw = ''.join(secrets.choice(string.ascii_letters + string.digits) for _ in range(40))
    s, d = call('POST', '/auth/register', {'email': SVC_EMAIL, 'password': svc_pw, 'fullName': 'Service Account - HebatAI Documents'})
    print('svc-documents register:', s)
    if s == 201: save_secrets({'SVC_DOCUMENTS_EMAIL': SVC_EMAIL, 'SVC_DOCUMENTS_PASSWORD': svc_pw})
if s not in (200, 201): die(f'svc-documents account unavailable ({s}): {d.get("error", {}).get("message")} (if it exists without a stored password, an admin must reset or remove it)')
svc_id, svc_tok = d['user']['id'], d['token']
if d['user'].get('role') != 'user': die('svc-documents must have the plain "user" role')

# 2. Membership of the application (admin)
s, d = call('PUT', f'/applications/{APP_ID}/members/{svc_id}', token=admin); print(f'grant {APP_ID} membership:', s)
if s != 200: die(f'membership grant failed: {d.get("error", {}).get("message")}')
s, app = call('GET', f'/applications/{APP_ID}', token=admin); print(f'{APP_ID} status:', s, '| tenantMode:', app.get('tenantMode'))
if app.get('tenantMode') != 'required': die(f'{APP_ID} tenant_mode is not "required" yet (run the SQL from PROGRESS.md in the Gateway Neon SQL Editor)')

# 3. API key owned by svc-documents, bound to the app, scopes chat + tenants:manage
if 'AI_GATEWAY_API_KEY' in stored:
    key = stored['AI_GATEWAY_API_KEY']; print('API key: reusing stored key, prefix', key[:12])
else:
    s, d = call('POST', '/api-keys', {'name': 'prisma-documents-production', 'appId': APP_ID, 'scopes': ['chat', 'tenants:manage']}, token=svc_tok)
    print('create API key:', s, '| prefix:', d.get('keyPrefix'))
    if s != 201: die(f'key creation failed: {d.get("error", {}).get("message")}')
    key = d['key']
    save_secrets({'SVC_DOCUMENTS_EMAIL': SVC_EMAIL, 'SVC_DOCUMENTS_PASSWORD': svc_pw, 'AI_GATEWAY_API_KEY': key})

# 4. Verification with the new key
tid = f'smoke-{int(time.time())}'
s, _ = call('POST', f'/applications/{APP_ID}/tenants', {'externalId': tid, 'name': 'Smoke test documents'}, token=key); print('register smoke tenant (expect 201):', s)
s, d = call('POST', '/ai/chat', {'appId': APP_ID, 'tenantId': tid, 'externalUserId': 'smoke-user', 'message': 'Tes singkat: balas dengan satu kata.'}, token=key)
print('chat with tenant (expect 200):', s, '| model:', (d.get('model') or {}).get('name'), '| error:', (d.get('error') or {}).get('message'))
s, _ = call('POST', '/ai/chat', {'appId': APP_ID, 'message': 'x'}, token=key); print('chat without tenant (expect 400):', s)
s, _ = call('POST', '/ai/chat', {'appId': 'ai-assistant', 'message': 'x'}, token=key); print('key on another app (expect 404):', s)
s, _ = call('PATCH', f'/applications/{APP_ID}/tenants/{tid}', {'status': 'suspended'}, token=key); print('suspend smoke tenant:', s)
print('Done. Secrets file:', SECRETS, '(mode 600). Nothing secret was printed.')
