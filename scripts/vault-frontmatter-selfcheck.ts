/**
 * frontmatter 手术原语的**自包含**回归（不需要真实 vault 路径）。
 *
 * 覆盖这些曾经踩过或容易踩的边界：
 *   1. frontmatter 前有前导空行时，新增键必须落进块内，不能写到正文前
 *   2. BOM + CRLF / 纯 LF 两种换行风格的写回
 *   3. 畸形 YAML 必须既有 error、又不被静默当成空对象
 *   4. 重复顶层键必须能被词法层发现（authority 校验以此为准）
 *   5. 无 frontmatter 的空更新必须逐字节恒等
 *
 * 用法：npx tsx scripts/vault-frontmatter-selfcheck.ts
 */
import { frontmatterKeys, parseFrontmatter, setBody, setFrontmatterKeys } from '../src/lib/vault/frontmatter'

let checks = 0
const failures: string[] = []

function check(condition: boolean, message: string): void {
  checks += 1
  if (!condition) failures.push(message)
}

function equal(actual: unknown, expected: unknown, message: string): void {
  checks += 1
  if (actual !== expected) {
    failures.push(`${message}（期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}）`)
  }
}

// ── 1. 前导空行 ────────────────────────────────────────────────────────
{
  const source = '\n\n---\ntitle: 旧\n---\n\n正文\n'
  const updated = setFrontmatterKeys(source, { added: '新' })
  equal(
    updated,
    '\n\n---\ntitle: 旧\nadded: 新\n---\n\n正文\n',
    '前导空行时新增键应追加在块内末尾',
  )
  check(updated.indexOf('added') < updated.lastIndexOf('---'), '新增键必须位于 frontmatter 块内')
  equal(parseFrontmatter(updated).data.added, '新', '前导空行写回后仍可解析出新增键')
  equal(parseFrontmatter(updated).body, '正文\n', '前导空行写回不得影响正文')
  equal(setFrontmatterKeys(source, {}), source, '前导空行时空更新逐字节恒等')
}

// ── 2. CRLF（无 BOM） ─────────────────────────────────────────────────
{
  const source = '---\r\ntitle: 旧\r\nunknown: 保留\r\n---\r\n\r\n正文\r\n'
  const updated = setFrontmatterKeys(source, { title: '新' })
  equal(updated, '---\r\ntitle: 新\r\nunknown: 保留\r\n---\r\n\r\n正文\r\n', 'CRLF 写回保留换行风格')
  equal(setBody(updated, '新正文\n'), '---\r\ntitle: 新\r\nunknown: 保留\r\n---\r\n\r\n新正文\r\n', 'CRLF 正文写回保留换行风格')
}

// ── 3. LF ────────────────────────────────────────────────────────────
{
  const source = '---\ntitle: 旧\n---\n正文'
  equal(setBody(source, '新\n'), '---\ntitle: 旧\n---\n新\n', '无空行分隔时 LF 写回不补空行')
  equal(setFrontmatterKeys(source, { title: undefined }), '---\n---\n正文', '删除键后其余排版不变')
}

// ── 4. 畸形 YAML ─────────────────────────────────────────────────────
{
  const malformed = '---\ntitle: [坏\n---\n正文\n'
  const parsed = parseFrontmatter(malformed)
  check(parsed.error !== null, '畸形 YAML 必须报告 error')
  equal(parsed.raw, 'title: [坏', '畸形 YAML 仍保留原始块')
  equal(parsed.body, '正文\n', '畸形 YAML 不得吞掉正文')

  const scalarTop = parseFrontmatter('---\n只是一个字符串\n---\n正文\n')
  equal(scalarTop.error, 'frontmatter 顶层不是键值对', '顶层非映射应报告结构错误')
}

// ── 5. 重复顶层键 ────────────────────────────────────────────────────
{
  const duplicated = '---\ntitle: 一\ntitle: 二\n---\n正文\n'
  const keys = frontmatterKeys(duplicated)
  equal(keys.filter((key) => key === 'title').length, 2, '词法层必须看到重复顶层键')
  check(
    frontmatterKeys('---\n# 注释\n嵌套:\n  子: 1\ntitle: 一\n---\n').join(',') === '嵌套,title',
    '注释与缩进行不得被误认成顶层键',
  )
}

// ── 6. 无 frontmatter 的空更新 ───────────────────────────────────────
{
  const bare = '只有正文\n'
  equal(setFrontmatterKeys(bare, {}), bare, '无 frontmatter 时空更新逐字节恒等')
  equal(
    setFrontmatterKeys(bare, { key: undefined }),
    bare,
    '全部为删除的空更新不得创建空 frontmatter 块',
  )
  equal(
    setFrontmatterKeys(bare, { key: '值' }),
    '---\nkey: 值\n---\n\n只有正文\n',
    '需要时才新建 frontmatter 块',
  )
}

// ── 7. 恶意 frontmatter 的资源上限 ───────────────────────────────────
{
  const huge = `---\nbig: ${'x'.repeat(70 * 1024)}\n---\n正文\n`
  const parsedHuge = parseFrontmatter(huge)
  check(parsedHuge.error !== null, '超大 frontmatter 必须报错而不是尝试解析')
  equal(parsedHuge.data.big, undefined, '超大 frontmatter 不得产出任何键值')

  const aliasBomb = `---\na: &a [1,2,3]\n${Array.from({ length: 80 }, (_, i) => `k${i}: *a`).join('\n')}\n---\n正文\n`
  const parsedAlias = parseFrontmatter(aliasBomb)
  check(parsedAlias.error !== null, '超量别名必须被拒绝，避免别名展开吃满内存')

  const normal = parseFrontmatter('---\ntitle: 正常\ncount: 2\n---\n正文\n')
  equal(normal.error, null, '正常 frontmatter 不受上限影响')
  equal(normal.data.title, '正常', '正常 frontmatter 仍能解析')
}

if (failures.length > 0) {
  process.stderr.write(`frontmatter 自检失败 ${failures.length} 项：\n`)
  for (const failure of failures) process.stderr.write(`  · ${failure}\n`)
  process.exit(1)
}

process.stdout.write(`vault-frontmatter-selfcheck: ${checks} 项断言通过\n`)
