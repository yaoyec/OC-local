'use client'

import { useState, useRef, useCallback } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'

import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
} from '@/components/ui/alert-dialog'

import { downloadFullBackup } from '@/lib/export'
import { decryptBackup, isEncryptedBackup, type EncryptedBackupEnvelope } from '@/lib/export/encrypt'
import { validateImportData, importData } from '@/lib/import'
import type { ImportResult, ImportSummary, MergeStrategy } from '@/lib/import'
import { notifyDataUpdated } from '@/lib/data-events'
import { isVaultEnabled } from '@/lib/vault/vault-registry'
import { drainVaultWrites } from '@/lib/vault/vault-persist'
import { BTN_DANGER, BTN_PRIMARY, INPUT_LINE } from '@/lib/ui-tokens'
import { MergeStrategyPicker } from './merge-strategy'

/** 导入导出。备份格式只有一种：`.ocbak`（可被 `.json` 后缀兼容），版本字段由 `validateImportData` 判定 */
export function useImportExport(options?: {
  /** 导入成功后的回调：启动闸门用它接着把数据落到文件夹里 */
  onImported?: (result: ImportResult, strategy: MergeStrategy) => void
}) {
  const onImported = options?.onImported
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [pendingJson, setPendingJson] = useState<unknown>(null)
  const [summary, setSummary] = useState<ImportSummary | null>(null)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [importing, setImporting] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [strategy, setStrategy] = useState<MergeStrategy>('skip')
  const [exportOpen, setExportOpen] = useState(false)
  const [exportPassphrase, setExportPassphrase] = useState('')
  const [exportConfirm, setExportConfirm] = useState('')
  const [exportHint, setExportHint] = useState('')
  const [exportError, setExportError] = useState('')
  const [unlockEnvelope, setUnlockEnvelope] = useState<EncryptedBackupEnvelope | null>(null)
  const [unlockPassphrase, setUnlockPassphrase] = useState('')
  const [unlocking, setUnlocking] = useState(false)

  const runExport = useCallback(async (passphrase: string, hint: string) => {
    if (exporting) return
    setExporting(true)
    try {
      // 备份只有一种：完整备份（.ocbak，图片内联）。留空口令 = 明文备份（原行为）。
      const name = await downloadFullBackup(passphrase === '' ? undefined : passphrase, hint)
      toast.success(`完整备份导出成功：${name}`)
      setExportOpen(false)
      setExportPassphrase('')
      setExportConfirm('')
      setExportHint('')
      setExportError('')
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      if (message !== '已取消') toast.error(message === '' ? '导出失败' : message)
    } finally {
      setExporting(false)
    }
  }, [exporting])

  const submitExport = useCallback(() => {
    if (exportPassphrase === '') {
      void runExport('', '')
      return
    }
    if (exportPassphrase !== exportConfirm) {
      setExportError('两次口令不一致')
      return
    }
    setExportError('')
    void runExport(exportPassphrase, exportHint)
  }, [exportConfirm, exportHint, exportPassphrase, runExport])

  const handleExport = useCallback(() => {
    setExportPassphrase('')
    setExportConfirm('')
    setExportHint('')
    setExportError('')
    setExportOpen(true)
  }, [])

  const handleImportClick = useCallback(() => {
    fileInputRef.current?.click()
  }, [])

  const acceptPayload = useCallback((json: unknown) => {
    const s = validateImportData(json)
    setPendingJson(json)
    setSummary(s)
    setStrategy('skip')
    setConfirmOpen(true)
  }, [])

  const handleFileSelected = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    const reader = new FileReader()
    reader.onload = () => {
      try {
        const json: unknown = JSON.parse(reader.result as string)
        if (isEncryptedBackup(json)) {
          setUnlockPassphrase('')
          setUnlockEnvelope(json)
          return
        }
        acceptPayload(json)
      } catch (err) {
        const message = err instanceof Error ? err.message : '无效的数据格式'
        toast.error(message)
      }
    }
    reader.onerror = () => {
      toast.error('文件读取失败')
    }
    reader.readAsText(file)
    e.target.value = ''
  }, [acceptPayload])

  const handleUnlock = useCallback(async () => {
    if (unlockEnvelope === null) return
    setUnlocking(true)
    try {
      const decrypted = await decryptBackup(unlockEnvelope, unlockPassphrase)
      setUnlockEnvelope(null)
      setUnlockPassphrase('')
      acceptPayload(decrypted)
    } catch {
      toast.error('口令错误或文件已损坏')
    } finally {
      setUnlocking(false)
    }
  }, [acceptPayload, unlockEnvelope, unlockPassphrase])

  const handleConfirmImport = useCallback(async () => {
    if (!pendingJson) return
    setImporting(true)
    try {
      const result = await importData(pendingJson, strategy, queryClient)
      notifyDataUpdated()

      // In vault mode the import only touched Dexie; flush it so notes actually reach the folder.
      if (isVaultEnabled()) {
        const report = await drainVaultWrites()
        if (report.errors.length > 0) {
          toast.error(`导入已写入缓存，但 ${report.errors.length} 个文件落盘失败`)
        }
      }

      const parts: string[] = []
      if (result.added > 0) parts.push(`新增 ${result.added} 条`)
      if (result.skipped > 0) parts.push(`跳过 ${result.skipped} 条`)
      if (result.overwritten > 0) parts.push(`覆盖 ${result.overwritten} 条`)

      toast.success(`导入完成：${parts.join('，')}`)
      setConfirmOpen(false)
      setPendingJson(null)
      setSummary(null)
      onImported?.(result, strategy)
    } catch {
      toast.error('导入失败')
    } finally {
      setImporting(false)
    }
  }, [pendingJson, strategy, queryClient, onImported])

  const handleCancel = useCallback(() => {
    setConfirmOpen(false)
    setPendingJson(null)
    setSummary(null)
  }, [])

  const summaryText = summary
    ? summary.version >= 2
      ? `图鉴 ${summary.encyclopediaDefinitions} 个，字段 ${summary.fieldDefinitions} 个，词条 ${summary.entries} 条，关系 ${summary.entryRelations} 条，标签 ${summary.tags} 条，时期 ${summary.periods} 条`
      : `角色 ${summary.characters} 条，事件 ${summary.events} 条，国家 ${summary.countries} 条，词条 ${summary.worldEntries} 条，标签 ${summary.tags} 条，时期 ${summary.periods} 条`
    : ''

  const dialog = (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept=".ocbak,.json"
        className="hidden"
        onChange={handleFileSelected}
      />

      <AlertDialog open={exportOpen} onOpenChange={(open) => { if (!exporting) setExportOpen(open) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>导出完整备份</AlertDialogTitle>
            <AlertDialogDescription>
              留空口令则导出明文备份；填写口令后文件用 AES-256-GCM 加密，口令丢失无法恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>

          <input
            type="password"
            value={exportPassphrase}
            onChange={(event) => { setExportPassphrase(event.target.value); setExportError('') }}
            placeholder="口令（可留空）"
            aria-label="备份口令"
            className={INPUT_LINE}
          />
          {exportPassphrase === '' ? null : (
            <>
              <input
                type="password"
                value={exportConfirm}
                onChange={(event) => { setExportConfirm(event.target.value); setExportError('') }}
                placeholder="再输一次口令"
                aria-label="确认口令"
                className={INPUT_LINE}
              />
              <input
                type="text"
                value={exportHint}
                onChange={(event) => setExportHint(event.target.value)}
                placeholder="口令提示（会写进文件，可留空）"
                aria-label="口令提示"
                className={INPUT_LINE}
              />
            </>
          )}
          {exportError === '' ? null : <p className="text-[11px] text-error">{exportError}</p>}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={exporting}>取消</AlertDialogCancel>
            <button
              type="button"
              onClick={submitExport}
              disabled={exporting}
              className={BTN_PRIMARY}
            >
              {exporting ? '导出中…' : '导出'}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={unlockEnvelope !== null} onOpenChange={(open) => { if (!open && !unlocking) setUnlockEnvelope(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>输入备份口令</AlertDialogTitle>
            <AlertDialogDescription>
              这个备份已加密，需要导出时设置的口令才能读取。
              {unlockEnvelope?.hint ? `口令提示：${unlockEnvelope.hint}` : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <input
            autoFocus
            type="password"
            value={unlockPassphrase}
            onChange={(event) => setUnlockPassphrase(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') void handleUnlock() }}
            placeholder="口令"
            aria-label="备份口令"
            className={INPUT_LINE}
          />

          <AlertDialogFooter>
            <AlertDialogCancel disabled={unlocking}>取消</AlertDialogCancel>
            <button
              type="button"
              onClick={() => void handleUnlock()}
              disabled={unlocking || unlockPassphrase === ''}
              className={BTN_PRIMARY}
            >
              {unlocking ? '解密中…' : '解密'}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>确认导入数据</AlertDialogTitle>
            <AlertDialogDescription>
              {summaryText ? (
                <span className="mt-1 block">导入数据包含：{summaryText}</span>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <MergeStrategyPicker value={strategy} onChange={setStrategy} />

          <AlertDialogFooter>
            <AlertDialogCancel onClick={handleCancel}>取消</AlertDialogCancel>
            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={importing}
              className={strategy === 'replace' ? BTN_DANGER : BTN_PRIMARY}
            >
              {importing ? '导入中...' : '确认导入'}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )

  return { handleExport, handleImportClick, dialog }
}
