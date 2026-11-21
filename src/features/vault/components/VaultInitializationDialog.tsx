'use client'

import { LoaderCircle, Sparkles } from 'lucide-react'

import { useVault } from '@/lib/vault/vault-provider'
import { BTN_PRIMARY, BTN_QUIET, ROUND_CONTROL } from '@/lib/ui-tokens'
import { VaultOverlay } from './VaultOverlay'

/**
 * 打开一个只有笔记、没有图鉴结构的文件夹时，先问一句再初始化。
 *
 * 初始化只读笔记、不改笔记：结构写进 `oc-studio.json`，条目按文件路径认回。
 */
export function VaultInitializationDialog() {
  const vault = useVault()
  const plan = vault.initializationPlan
  const running = vault.initializationRunning

  return (
    <VaultOverlay
      open={vault.initializationOpen}
      title="初始化图鉴结构"
      description={vault.root ?? undefined}
      onClose={running ? () => {} : vault.dismissInitialization}
      widthClass="max-w-md"
      footer={
        <>
          <button
            type="button"
            className={BTN_QUIET}
            disabled={running}
            onClick={vault.dismissInitialization}
          >
            取消
          </button>
          <button
            type="button"
            className={BTN_PRIMARY}
            disabled={running}
            onClick={() => { void vault.confirmInitialization() }}
          >
            {running ? <LoaderCircle size={14} strokeWidth={2} className="animate-spin" /> : null}
            初始化
          </button>
        </>
      }
    >
      <div className={`${ROUND_CONTROL} flex flex-col gap-3 border border-line px-4 py-3`}>
        <div className="flex items-center gap-2 text-sm text-ink">
          <Sparkles size={15} strokeWidth={2} />
          <span>{plan?.legacyCount ?? 0} 篇笔记将按分类生成条目</span>
        </div>
        <p className="text-[13px] text-ink-muted">
          角色 / 事件 / 国家 / 词条会按目录归类；笔记正文与 frontmatter 不会被改写。
        </p>
        <p className="text-[12px] text-ink-faint">
          初始化会写入 <span className="text-ink-muted">oc-studio.json</span>，之后每次打开都会直接读到图鉴结构。
        </p>
      </div>
    </VaultOverlay>
  )
}
