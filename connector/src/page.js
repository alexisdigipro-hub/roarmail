// The sign-in page Claude opens when the connector is added: the Roar Account's email and password (and the 6 digits for
// two steps), what Claude will be able to do, Allow or Cancel. Roar's dark glass; buttons are real buttons.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

export function page({ to, keep, error, email, mfa }) {
  const hidden = Object.entries(keep).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('')
  const fields = mfa
    ? `<input type="hidden" name="mfa" value="${esc(mfa)}">
       <p class="lead">Two-step sign in: the 6 digits from your authenticator app.</p>
       <input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="9" pattern="\\s*[0-9]{3}\\s?[0-9]{3}\\s*" title="The 6 digits" placeholder="6-digit code" required autofocus>`
    : `<input name="email" type="email" autocomplete="username" placeholder="Email" value="${esc(email)}" required autofocus>
       <input name="password" type="password" autocomplete="current-password" placeholder="Password" required>`
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sign in · Roar for Claude</title><link rel="icon" href="/icon.svg">
<style>
:root{color-scheme:dark}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;color:#f4f4f7;font:15px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;
 background:radial-gradient(60% 50% at 20% 15%,rgba(58,167,232,.35),transparent 70%),radial-gradient(50% 45% at 85% 85%,rgba(123,77,255,.28),transparent 70%),#0b0c10}
.card{width:100%;max-width:400px;padding:30px 26px 24px;border-radius:28px;background:rgba(255,255,255,.07);
 box-shadow:inset 0 1px 0 rgba(255,255,255,.22),inset 0 0 0 1px rgba(255,255,255,.1),0 24px 60px rgba(0,0,0,.45);-webkit-backdrop-filter:blur(24px);backdrop-filter:blur(24px)}
.mark{text-align:center;font-weight:300;letter-spacing:.2em;font-size:20px;margin:0}
.mark b{font-weight:700;color:#3aa7e8}
.sub{text-align:center;margin:4px 0 20px;color:#a9abb6;font-size:13px}
.sub b{color:#e7e7ec;font-weight:600}
.lead{margin:0 0 12px;color:#c9cad2;font-size:14px;text-align:center}
.can{margin:0 0 18px;padding:12px 14px;border-radius:16px;background:rgba(255,255,255,.05);font-size:13px;color:#c9cad2}
.can b{color:#fff;font-weight:600}
.can ul{margin:6px 0 0;padding-left:18px}
input:not([type=hidden]){display:block;width:100%;height:46px;margin:0 0 10px;padding:0 18px;border:0;border-radius:999px;color:#fff;font:inherit;
 background:rgba(255,255,255,.08);box-shadow:inset 0 0 0 1px rgba(255,255,255,.12);outline:none}
input::placeholder{color:#8d8f9a}
.err{margin:0 0 12px;padding:10px 14px;border-radius:14px;background:rgba(229,72,63,.16);color:#ffb3ad;font-size:13px;text-align:center}
.row{display:flex;flex-direction:row-reverse;gap:10px;margin-top:6px}
button{flex:1;height:46px;border:0;border-radius:999px;font:600 15px/1 inherit;font-family:inherit;cursor:pointer}
.go{background:linear-gradient(170deg,#55b4ee,#3aa1e2);color:#fff;box-shadow:0 6px 18px rgba(58,161,226,.35)}
.no{background:rgba(255,255,255,.08);color:#e7e7ec;box-shadow:inset 0 0 0 1px rgba(255,255,255,.12)}
button:active{transform:scale(.98)}
.foot{margin:16px 0 0;text-align:center;font-size:12px;color:#8d8f9a}
</style></head><body>
<form class="card" method="post" action="/authorize">
<h1 class="mark">ROAR<b>ACCOUNT</b></h1>
<p class="sub">Claude wants to reach your Roar apps<br><b>${/^claude\.(ai|com)$/.test(to) ? esc(to) : 'on this computer'}</b></p>
<div class="can"><b>Claude will be able to</b><ul>
<li>read and search your mail in RoarMail (the accounts you have in RoarMe)</li>
<li>write drafts, mark, star and move mail. Nothing is sent without your yes</li>
<li>read and search your RoarMe chats, and write replies into a chat's box. It never sends them</li>
<li>read your PROjects and add or tick off their tasks</li>
<li>see your RoarTransfer transfers and their downloads</li></ul></div>
${error ? `<p class="err">${esc(error)}</p>` : ''}
${hidden}${fields}
<div class="row"><button class="go" type="submit">${mfa ? 'Confirm' : 'Allow'}</button><button class="no" name="cancel" value="1" formnovalidate>Cancel</button></div>
<p class="foot">Your password stays with RoarMe. Claude only gets a key to your own data, which you can remove in Claude at any time.</p>
</form></body></html>`
}
