#!/bin/bash
# The real app, from end to end, against a made-up mail server on this computer. Linux, as root (a cloud session).
# Needs: apt-get update && apt-get install -y --no-install-recommends dovecot-core dovecot-imapd xvfb
#        npm install && npm run build
# APP=<folder> tests another copy, e.g. the app.asar of a release, unpacked. Pictures and logs stay in $E2E_DIR.
set -e
HERE=$(cd "$(dirname "$0")" && pwd); export E2E_DIR=${E2E_DIR:-/tmp/roarmail-e2e}; D=$E2E_DIR
rm -rf "$D"; mkdir -p "$D/run" "$D/mail"
id vmail >/dev/null 2>&1 || useradd -r -M vmail
U=$(id -u vmail); G=$(id -g vmail); chown vmail "$D/mail"
(cd "$D" && npm init -y >/dev/null && npm i smtp-server --no-audit --no-fund >/dev/null
 openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.crt -days 30 -subj "/CN=roarmail test" 2>/dev/null
 openssl req -newkey rsa:2048 -nodes -keyout s.key -out s.csr -subj "/CN=localhost" 2>/dev/null
 echo "subjectAltName=DNS:localhost" > ext
 openssl x509 -req -in s.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out s.crt -days 30 -extfile ext 2>/dev/null)
printf "alex:{PLAIN}pw1:$U:$G::$D/mail/alex\nmaria:{PLAIN}pw2:$U:$G::$D/mail/maria\n" > "$D/users"
box() { printf " mailbox $1 { \n  auto=subscribe\n  special_use=\\\\$1\n }\n"; }
{ cat <<C
listen=127.0.0.1
base_dir=$D/run
log_path=$D/dovecot.log
protocols=imap
ssl=required
ssl_cert=<$D/s.crt
ssl_key=<$D/s.key
mail_location=maildir:~/Maildir
first_valid_uid=1
passdb { 
 driver=passwd-file
 args=$D/users
}
userdb { 
 driver=passwd-file
 args=$D/users
}
namespace inbox {
 inbox=yes
 separator=/
C
for b in Drafts Sent Trash Junk Archive; do box $b; done
cat <<C
}
service imap-login { 
 inet_listener imap { 
  port=0
 }
 inet_listener imaps { 
  port=4993
  ssl=yes
 }
}
C
} > "$D/dovecot.conf"
stop() { dovecot -c "$D/dovecot.conf" stop 2>/dev/null || true; [ -n "$SMTP" ] && kill $SMTP 2>/dev/null || true; }
trap stop EXIT
dovecot -c "$D/dovecot.conf"
node "$HERE/smtp.cjs" > "$D/smtp-server.log" 2>&1 & SMTP=$!
sleep 1
node "$HERE/seed.cjs" 300
export PLAYWRIGHT=${PLAYWRIGHT:-$(node -p "require.resolve('playwright')" 2>/dev/null || echo playwright)}
xvfb-run -a node "$HERE/walk.cjs"
