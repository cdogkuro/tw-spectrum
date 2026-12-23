/**
 * Browser-safe stub replacing Node-stream-dependent browserify-aes / create-hash
 * inside mdb-reader. These crypto helpers are only invoked when opening
 * password-encrypted Microsoft Access files; standard ETABS .accdb exports
 * are unencrypted and parse natively in the browser.
 */
function unsupportedEncryptedAccess(): never {
  throw new Error('此 .accdb / .mdb 檔案受密碼加密保護，請先於 Microsoft Access 解除密碼保護後再匯入。');
}

export function createDecipheriv(): never {
  return unsupportedEncryptedAccess();
}

export function createHash(): never {
  return unsupportedEncryptedAccess();
}

const mdbCryptoStub = Object.assign(createHash, {
  createDecipheriv,
  createHash,
});

export default mdbCryptoStub;
