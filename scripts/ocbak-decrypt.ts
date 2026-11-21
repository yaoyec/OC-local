/**
 * 解密用口令加密的 `.ocbak`，把明文 JSON 写到文件（或 stdout）。
 *
 * 用法：
 *   npx tsx scripts/ocbak-decrypt.ts <backup.ocbak> <口令> [输出路径]
 *
 * 参数与 `src/lib/export/encrypt.ts` 保持一致（AES-256-GCM + PBKDF2-SHA256），
 * 因此应用里导出的加密备份在没有导入器的情况下也能取出数据。
 */
import { readFile, writeFile } from 'node:fs/promises'
import { decryptBackup, isEncryptedBackup } from '../src/lib/export/encrypt'

async function main(): Promise<void> {
  const [inputPath, passphrase, outputPath] = process.argv.slice(2)
  if (!inputPath || !passphrase) {
    process.stderr.write('用法：npx tsx scripts/ocbak-decrypt.ts <backup.ocbak> <口令> [输出路径]\n')
    process.exit(1)
  }

  const raw = await readFile(inputPath, 'utf8')
  const parsed: unknown = JSON.parse(raw)
  if (!isEncryptedBackup(parsed)) {
    throw new Error('这个备份没有加密，直接当作 JSON 读取即可')
  }

  const payload = await decryptBackup(parsed, passphrase)
  const text = `${JSON.stringify(payload, null, 2)}\n`
  if (outputPath) {
    await writeFile(outputPath, text, 'utf8')
    process.stdout.write(`已解密到 ${outputPath}\n`)
    return
  }
  process.stdout.write(text)
}

main().catch((error: unknown) => {
  process.stderr.write(`解密失败：${error instanceof Error ? error.message : String(error)}\n`)
  process.exit(1)
})
