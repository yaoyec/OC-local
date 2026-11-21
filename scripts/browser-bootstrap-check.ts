import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import {
  SeedData,
  createBrowserDataBootstrap,
  runBrowserBootstrapSteps,
  type BrowserBootstrapSteps,
} from '../src/components/shared/SeedData'

function stepRecorder(events: string[]): BrowserBootstrapSteps {
  return {
    loadFieldConfig: async () => {
      events.push('load-fields')
    },
    shouldSeedSampleData: () => {
      events.push('check-seed')
      return true
    },
    seedSampleData: async () => {
      events.push('seed')
    },
    normalizeDefinitionOrders: async () => {
      events.push('normalize-orders')
    },
  }
}

async function main(): Promise<void> {
  const ordered: string[] = []
  await runBrowserBootstrapSteps(stepRecorder(ordered))
  assert.deepEqual(
    ordered,
    ['load-fields', 'check-seed', 'seed', 'normalize-orders'],
    'field config, optional sample data, and normalization must finish in order',
  )

  const withoutSeed: string[] = []
  await runBrowserBootstrapSteps({
    ...stepRecorder(withoutSeed),
    shouldSeedSampleData: () => {
      withoutSeed.push('check-seed')
      return false
    },
  })
  assert.deepEqual(
    withoutSeed,
    ['load-fields', 'check-seed', 'normalize-orders'],
    'normalization must still follow field loading when sample seeding is disabled',
  )

  let releaseFields: (() => void) | undefined
  const fieldsReady = new Promise<void>((resolve) => {
    releaseFields = resolve
  })
  const concurrentEvents: string[] = []
  let seedCalls = 0
  const bootstrap = createBrowserDataBootstrap({
    isBrowser: () => true,
    isVaultSupported: () => false,
    steps: {
      loadFieldConfig: async () => {
        concurrentEvents.push('load-start')
        await fieldsReady
        concurrentEvents.push('load-finish')
      },
      shouldSeedSampleData: () => true,
      seedSampleData: async () => {
        seedCalls += 1
        concurrentEvents.push('seed')
      },
      normalizeDefinitionOrders: async () => {
        concurrentEvents.push('normalize-orders')
      },
    },
  })
  const first = bootstrap()
  const second = bootstrap()
  assert.equal(first, second, 'Strict Mode/concurrent callers must share one bootstrap promise')
  assert.equal(seedCalls, 0, 'seeding must not start before field loading resolves')
  releaseFields?.()
  await Promise.all([first, second, bootstrap()])
  assert.equal(seedCalls, 1, 'the bounded seed must run exactly once')
  assert.deepEqual(concurrentEvents, ['load-start', 'load-finish', 'seed', 'normalize-orders'])

  for (const runtime of [
    { isBrowser: () => false, isVaultSupported: () => false },
    { isBrowser: () => true, isVaultSupported: () => true },
  ]) {
    const touched: string[] = []
    const bypass = createBrowserDataBootstrap({ ...runtime, steps: stepRecorder(touched) })
    await bypass()
    assert.deepEqual(touched, [], 'server and desktop Vault bypasses must not read or write bootstrap data')
  }

  const withheld = renderToStaticMarkup(
    createElement(SeedData, null, createElement('span', null, 'unified-consumer')),
  )
  assert.equal(withheld, '', 'unified consumers must be withheld in the hydration-stable initial render')

  console.log('Browser bootstrap safety check passed (9 assertions).')
}

void main()
