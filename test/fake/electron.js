// what the mail engine asks of Electron, for the tests
const os = require('os'), path = require('path'), fs = require('fs')
const dir = process.env.ROARMAIL_TEST_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'roarmail-test-'))
module.exports = {
  app: { getPath: () => dir, getVersion: () => 'test', setBadgeCount() {}, on() {}, dock: { setBadge() {} } },
  safeStorage: { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: (b) => Buffer.from(b).toString() },
  net: { fetch: async () => { throw new Error('no network in the tests') } },
  shell: { openExternal: async () => {} }, dialog: {}, BrowserWindow: class {}, Notification: class { show() {} on() {} static isSupported() { return false } },
}
