/**
 * `.ocbak` 加密封装（可选）。
 *
 * 为什么必须能解回来：备份里是整套世界观，明文发出去/同步到网盘就等于公开。加密用
 * WebCrypto 的 AES-256-GCM，口令经 PBKDF2-SHA256（210k 次）派生；salt 与 iv 都是随机值，
 * 与密文一起存进文件头。`scripts/ocbak-decrypt.ts` 用同一套参数还原明文。
 */

export interface EncryptedBackupEnvelope {
  format: 'ocbak-encrypted'
  version: 1
  cipher: 'AES-256-GCM'
  /** Optional plaintext reminder so a user can recognise (not recover) the passphrase. */
  hint?: string
  kdf: {
    name: 'PBKDF2-SHA256'
    iterations: number
    salt: string
  }
  iv: string
  ciphertext: string
}

export const BACKUP_KDF_ITERATIONS = 210_000

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** WebCrypto 的 `BufferSource` 不接受 `SharedArrayBuffer` 视角的视图，这里复制成独立 buffer。 */
function toBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

async function deriveKey(passphrase: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: toBuffer(salt), iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export function isEncryptedBackup(value: unknown): value is EncryptedBackupEnvelope {
  if (value === null || typeof value !== 'object') return false
  const envelope = value as Partial<EncryptedBackupEnvelope>
  return envelope.format === 'ocbak-encrypted'
    && typeof envelope.ciphertext === 'string'
    && typeof envelope.iv === 'string'
    && typeof envelope.kdf?.salt === 'string'
    && typeof envelope.kdf?.iterations === 'number'
}

export async function encryptBackup(
  payload: unknown,
  passphrase: string,
  hint?: string,
): Promise<EncryptedBackupEnvelope> {
  if (passphrase.trim() === '') throw new Error('口令不能为空')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(passphrase, salt, BACKUP_KDF_ITERATIONS)
  const plaintext = new TextEncoder().encode(JSON.stringify(payload))
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toBuffer(iv) },
    key,
    plaintext,
  )
  return {
    format: 'ocbak-encrypted',
    version: 1,
    cipher: 'AES-256-GCM',
    ...(hint === undefined || hint.trim() === '' ? {} : { hint: hint.trim() }),
    kdf: { name: 'PBKDF2-SHA256', iterations: BACKUP_KDF_ITERATIONS, salt: toBase64(salt) },
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(cipher)),
  }
}

/**
 * Encrypts and immediately decrypts again before the file is written, so a broken/typoed passphrase
 * surfaces at export time instead of the day the backup is needed.
 */
export async function encryptBackupVerified(
  payload: unknown,
  passphrase: string,
  hint?: string,
): Promise<EncryptedBackupEnvelope> {
  const envelope = await encryptBackup(payload, passphrase, hint)
  const roundTrip = await decryptBackup(envelope, passphrase)
  if (JSON.stringify(roundTrip) !== JSON.stringify(payload)) {
    throw new Error('加密自检失败：解密结果与原始数据不一致')
  }
  return envelope
}

export async function decryptBackup(envelope: EncryptedBackupEnvelope, passphrase: string): Promise<unknown> {
  const key = await deriveKey(passphrase, fromBase64(envelope.kdf.salt), envelope.kdf.iterations)
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toBuffer(fromBase64(envelope.iv)) },
    key,
    toBuffer(fromBase64(envelope.ciphertext)),
  )
  return JSON.parse(new TextDecoder().decode(plain))
}
