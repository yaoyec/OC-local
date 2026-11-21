'use client'

import { useVault } from '@/lib/vault/vault-provider'
import { VaultScanReportDialog } from './VaultScanReportDialog'
import { StableIdUpgradeDialog } from './StableIdUpgradeDialog'
import { VaultInitializationDialog } from './VaultInitializationDialog'

/**
 * 挂在应用壳里一次，集中渲染全局浮层。
 * 引导页已经归 `VaultGate` 管（没有文件夹时直接渲染引导，不再是浮层）。
 */
export function VaultSurfaces() {
  const vault = useVault()
  const previewKey = vault.upgradePreview?.plan.notes.map((note) => note.key).join('|') ?? 'none'
  return (
    <>
      <VaultScanReportDialog />
      <StableIdUpgradeDialog key={previewKey} />
      <VaultInitializationDialog />
    </>
  )
}