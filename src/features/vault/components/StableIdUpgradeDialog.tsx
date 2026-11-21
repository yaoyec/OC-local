'use client'

import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, DatabaseBackup, LoaderCircle } from 'lucide-react'

import { useVault } from '@/lib/vault/vault-provider'
import { BTN_PRIMARY, BTN_QUIET, ROUND_CONTROL } from '@/lib/ui-tokens'
import { VaultOverlay } from './VaultOverlay'

const TABLE_LABEL = {
  characters: '角色',
  events: '事件',
  countries: '国家',
  worldEntries: '词条',
} as const

export function StableIdUpgradeDialog() {
  const vault = useVault()
  const notes = useMemo(() => vault.upgradePreview?.plan.notes ?? [], [vault.upgradePreview])
  const [selected, setSelected] = useState<Set<string>>(() => new Set(notes.map((note) => note.key)))
  const [confirmed, setConfirmed] = useState(false)

  useEffect(() => {
    if (!vault.upgradeOpen || vault.upgradePreview === null) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 打开弹窗/切换数据源时同步重置本地状态是刻意的单次同步；去掉反而会残留上一条数据
    setSelected(new Set(vault.upgradePreview.plan.notes.map((note) => note.key)))
    setConfirmed(false)
  }, [vault.upgradeOpen, vault.upgradePreview])

  const result = vault.upgradeResult
  const failures = result?.noteResults.filter((item) => !item.ok) ?? []
  const allSelected = selected.size === notes.length && notes.every((note) => selected.has(note.key))

  return (
    <VaultOverlay
      open={vault.upgradeOpen}
      title="升级稳定 ID"
      description={vault.root ?? undefined}
      onClose={vault.upgradeRunning ? () => {} : vault.hideStableIdUpgrade}
      widthClass="max-w-xl"
      footer={
        <>
          <button type="button" className={BTN_QUIET} disabled={vault.upgradeRunning} onClick={vault.hideStableIdUpgrade}>
            {result === null ? '取消' : '关闭'}
          </button>
          {result === null ? (
            <button
              type="button"
              className={BTN_PRIMARY}
              disabled={vault.upgradeRunning || selected.size === 0 || !confirmed}
              onClick={() => void vault.confirmStableIdUpgrade(selected)}
            >
              {vault.upgradeRunning ? <LoaderCircle size={13} strokeWidth={2} className="animate-spin" /> : <DatabaseBackup size={13} strokeWidth={2} />}
              确认并升级
            </button>
          ) : null}
        </>
      }
    >
      {result === null ? (
        <div className="flex flex-col gap-4">
          <p className="text-[13px] text-ink">
            已找到 {notes.length} 篇可升级笔记。先写入并逐字节验证备份，再改所选笔记。
          </p>

          <div className="flex items-center justify-between border-b border-line pb-2">
            <span className="text-[12px] text-ink-muted">已选 {selected.size} / {notes.length}</span>
            <button
              type="button"
              className={BTN_QUIET}
              onClick={() => setSelected(allSelected ? new Set() : new Set(notes.map((note) => note.key)))}
            >
              {allSelected ? '全部取消' : '全部选择'}
            </button>
          </div>

          <div className="flex max-h-64 flex-col overflow-y-auto">
            {notes.map((note) => (
              <label key={note.key} className="flex items-center gap-3 border-b border-line py-2 last:border-b-0">
                <input
                  type="checkbox"
                  className={`h-4 w-4 accent-ink ${ROUND_CONTROL}`}
                  checked={selected.has(note.key)}
                  onChange={(event) => {
                    setSelected((previous) => {
                      const next = new Set(previous)
                      if (event.target.checked) next.add(note.key)
                      else next.delete(note.key)
                      return next
                    })
                    setConfirmed(false)
                  }}
                />
                <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{note.title}</span>
                <span className="shrink-0 text-[11px] text-ink-faint">{TABLE_LABEL[note.table]}</span>
              </label>
            ))}
          </div>

          {!allSelected ? (
            <p className="flex items-center gap-2 text-[12px] text-warning">
              <AlertTriangle size={14} strokeWidth={2} />
              部分升级不会启用统一权威。
            </p>
          ) : null}

          <label className="flex items-start gap-3 text-[12px] text-ink-muted">
            <input
              type="checkbox"
              className={`mt-0.5 h-4 w-4 accent-ink ${ROUND_CONTROL}`}
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            <span>我已确认：升级会写入备份及所选笔记。</span>
          </label>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="flex items-center gap-2 text-[13px] text-ink">
            {result.markerWritten ? <CheckCircle2 size={15} strokeWidth={2} /> : <AlertTriangle size={15} strokeWidth={2} />}
            {result.markerWritten ? '稳定 ID 升级完成。' : '升级未完成，未启用统一权威。'}
          </p>
          <p className="text-[12px] text-ink-muted">已验证备份：{result.backupRelPath}</p>
          {failures.map((failure) => (
            <p key={failure.key} className="text-[12px] text-error">
              {failure.relPath} · {failure.error ?? '写入失败'}
            </p>
          ))}
          {result.markerError === undefined ? null : (
            <p className="text-[12px] text-error">oc-studio.json · {result.markerError}</p>
          )}
        </div>
      )}
    </VaultOverlay>
  )
}
