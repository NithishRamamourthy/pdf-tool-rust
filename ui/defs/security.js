// Security: passwords, keys, 2FA codes, encryption and inspection. Everything runs on this computer.
import { t } from './_helpers.js';
const C = 'security';
const s = (id, name, desc, mode, meta = {}, cfg = {}) => t(C, id, name, desc, 'secgen', { mode, ...cfg }, meta);
const share = (id, ...also) => ({ share: id, also: also.length ? also : [C] });
export default [
  s('password-generator', 'Password Generator', 'Strong random passwords with the length and characters you choose.', 'password', { prio: 5, kw: 'strong random secure password' }),
  s('passphrase-generator', 'Passphrase Generator', 'Memorable passphrases of random words from the EFF wordlist.', 'passphrase', { prio: 3, kw: 'diceware words memorable' }),
  s('random-string-generator', 'Random String Generator', 'Random strings from letters, digits, hex, Base58 or your own characters.', 'string', { also: ['dev'], kw: 'random characters id' }),
  s('secret-key-generator', 'Secret Key Generator', 'Keys for JWT, sessions, AES, Django, Laravel, Rails and webhooks.', 'secret', { also: ['dev'], kw: 'api key env secret jwt' }),
  s('random-hex-generator', 'Random Hex Generator', 'Random bytes as hex, for keys, salts and IDs.', 'hexr', { kw: 'hex bytes salt nonce' }),
  s('random-base64-key-generator', 'Random Base64 / Key Generator', 'Random bytes as Base64 or Base64URL.', 'b64key', { kw: 'base64 key bytes' }),
  s('pin-generator', 'PIN Generator', 'Random number PINs that skip easy ones like 1234 and 1111.', 'pin', { kw: 'pin code digits' }),
  s('token-inspector', 'Token Inspector', 'Find out what a token, key or ID is: JWT, UUID, hash, API key and more.', 'token', { kw: 'api key identify jwt uuid secret scanner' }),
  s('totp-generator', '2FA Code Generator (TOTP)', 'Make a two-factor secret with QR code, and show live 6-digit codes.', 'totp', { also: ['dev'], kw: 'totp 2fa authenticator otp google authenticator' }),
  s('key-pair-generator', 'Key Pair Generator', 'ECDSA, Ed25519, X25519 or RSA key pairs as PEM and JWK.', 'keypair', { also: ['dev'], kw: 'public private key ecdsa ed25519 jwk pem' }),
  s('ssh-key-generator', 'SSH Key Generator', 'Ed25519 or RSA SSH keys in OpenSSH format, with fingerprint.', 'ssh', { also: ['dev'], kw: 'ssh-keygen id_rsa id_ed25519 github' }),
  s('rsa-key-generator', 'RSA Key Generator', 'RSA 2048 to 4096-bit keys as PKCS#8, PKCS#1 and JWK.', 'rsa', { also: ['dev'], kw: 'rsa pem pkcs1 pkcs8' }),
  t(C, 'exif-viewer', 'EXIF Viewer', 'See the camera, date and GPS location stored inside a photo.', 'imginfo', { mode: 'meta' }, { accepts: 'image/*,.heic,.tif,.tiff', also: ['image'], kw: 'exif gps location camera' }),
  t(C, 'exif-remover', 'EXIF Remover', 'Remove GPS location and camera data from photos before sharing.', 'imgbatch', { op: 'strip' }, { accepts: 'image/*', multi: true, also: ['image'], kw: 'exif gps privacy strip' }),
  t(C, 'encrypt-text', 'Encrypt Text', 'Turn a message into password-locked text with AES-256-GCM.', 'crypt', { mode: 'text', dir: 'enc' }, { also: ['text'], kw: 'aes encrypt message password' }),
  t(C, 'decrypt-text', 'Decrypt Text', 'Read text made with Encrypt Text, using the password.', 'crypt', { mode: 'text', dir: 'dec' }, { also: ['text'], kw: 'aes decrypt message password' }),
  ...['text-redactor', 'image-metadata', 'remove-metadata', 'blur-redact', 'remove-pdf-metadata', 'redact-pdf', 'unlock-pdf', 'protect-pdf', 'change-pdf-password', 'restrict-pdf-permissions', 'jwt-decoder', 'base64-encode', 'hash-generator', 'uuid-generator', 'url-cleaner', 'jwt-generator'].map(id => share(id)),
];
