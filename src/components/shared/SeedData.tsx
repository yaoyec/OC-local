'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { normalizeEncyclopediaDefinitionOrders } from '@/lib/encyclopedia/services'
import { loadFieldConfig } from '@/lib/fields'
import { seedSampleData } from '@/lib/seed'
import { isVaultEnabled } from '@/lib/vault/vault-registry'
import { isVaultSupported } from '@/lib/vault/vault-fs'

export interface BrowserBootstrapSteps {
  loadFieldConfig: () => Promise<unknown>
  shouldSeedSampleData: () => boolean
  seedSampleData: () => Promise<void>
  normalizeDefinitionOrders: () => Promise<unknown>
}

/** Runs the browser-only work in the required order. Exported for the focused safety check. */
export async function runBrowserBootstrapSteps(steps: BrowserBootstrapSteps): Promise<void> {
  await steps.loadFieldConfig()
  // 示例数据直接播种统一模型；legacy 四表已经退役，不再需要迁移步骤
  if (steps.shouldSeedSampleData()) await steps.seedSampleData()
  // Duplicate catalogue orders (migrations, same-tick creations) make the sidebar order slippery.
  await steps.normalizeDefinitionOrders()
}

interface BrowserBootstrapRuntime {
  isBrowser: () => boolean
  isVaultSupported: () => boolean
  steps: BrowserBootstrapSteps
}

/**
 * Creates one bounded bootstrap operation. Server and desktop calls return before touching a step;
 * concurrent browser callers share the same promise, including React Strict Mode remounts.
 */
export function createBrowserDataBootstrap(runtime: BrowserBootstrapRuntime): () => Promise<void> {
  let sharedPromise: Promise<void> | null = null

  return () => {
    if (!runtime.isBrowser() || runtime.isVaultSupported()) return Promise.resolve()
    sharedPromise ??= runBrowserBootstrapSteps(runtime.steps)
    return sharedPromise
  }
}

const startBrowserDataBootstrap = createBrowserDataBootstrap({
  isBrowser: () => typeof window !== 'undefined',
  isVaultSupported,
  steps: {
    loadFieldConfig,
    shouldSeedSampleData: () => !isVaultEnabled(),
    seedSampleData,
    normalizeDefinitionOrders: () => normalizeEncyclopediaDefinitionOrders(),
  },
})

export function bootstrapBrowserData(): Promise<void> {
  return startBrowserDataBootstrap()
}

/**
 * Browser Mock bootstrap barrier. Unified consumers are mounted only after field config,
 * optional sample seeding, and the one-time encyclopedia migration complete.
 *
 * Desktop Vault bypasses this barrier without reading or writing data. Its loader owns startup,
 * and legacy conversion must never run against a loaded Vault's numeric session identities.
 */
export function SeedData({ children }: { children: ReactNode }) {
  // Keep the server snapshot and the first client render identical; desktop resolves in one effect.
  const [state, setState] = useState<'pending' | 'ready' | 'error'>('pending')
  const [error, setError] = useState<unknown>(null)

  useEffect(() => {
    if (state !== 'pending') return

    let active = true
    void bootstrapBrowserData().then(
      () => {
        if (active) setState('ready')
      },
      (reason: unknown) => {
        console.error(reason)
        if (active) {
          setError(reason)
          setState('error')
        }
      },
    )
    return () => {
      active = false
    }
  }, [state])

  if (state === 'pending') return null
  if (state === 'error') {
    throw error instanceof Error ? error : new Error(String(error))
  }
  return children
}
