// Linux in the cloud has no key store: for this test alone the made-up passwords are kept as they are
const { app, safeStorage } = require('electron')
app.whenReady().then(() => safeStorage.setUsePlainTextEncryption(true))
