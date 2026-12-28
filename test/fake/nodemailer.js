// what would have been sent; `fail` makes the next sends refuse, as a server or a dead line would
const POST = (globalThis.MAIL_POST ||= { sent: [], fail: null })
module.exports = { createTransport: () => ({ async sendMail(m) { if (POST.fail) throw new Error(POST.fail); POST.sent.push({ envelope: m.envelope, raw: String(m.raw) }); return { rejected: POST.rejected || [] } }, close() {}, async verify() { return true } }) }
