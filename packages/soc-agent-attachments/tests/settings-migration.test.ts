import assert from 'node:assert/strict'
import test from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { SettingsProvider } from '@deepseek-ai/dsh-settings'
import { settingsDescribeValueSchema } from '../../../vendor/deepseek-harness/packages/host/apiproxy/src/api/settings.schema.ts'
import { apply, DOCUMENT_ATTACHMENTS_NAMESPACE } from '../src/index.ts'

test('settings.describe survives a JSON round trip with no saved attachment settings', async (t) => {
  class EmptySettings extends SettingsProvider {
    get writable(): boolean { return false }
    protected async load(): Promise<Record<string, unknown>> { return {} }
    protected async persist(): Promise<void> { throw new Error('Unexpected settings write') }
  }

  const ctx = new Context()
  const provider = await ctx.plugin(EmptySettings)
  const attachments = await ctx.plugin({ apply })
  t.after(async () => {
    await attachments.dispose()
    await provider.dispose()
  })

  const response = JSON.parse(JSON.stringify({
    writable: false,
    hasDocument: false,
    namespaces: ctx.settings.describe({ redactSecrets: true }),
  }))
  const settings = settingsDescribeValueSchema.parse(response)
  assert.deepEqual(settings.namespaces.find(row => row.ns === 'soc-agent-markitdown-attachments')?.value, {})
  assert.equal(settings.namespaces.some(row => row.ns === DOCUMENT_ATTACHMENTS_NAMESPACE), true)
})

test('saved upload preferences migrate once and obsolete text limits are retired', async () => {
  const legacy = 'soc-agent-markitdown-attachments'
  const sections = new Map<string, Record<string, unknown>>([[legacy, {
    maxFiles: 3, maxBytesPerFile: 1234, maxTotalBytes: 4321,
    maxCharsPerFile: 2000, maxTotalChars: 4000,
  }]])
  let initialized: Promise<unknown> | undefined
  const settings = {
    register(ns: string) {
      return {
        async update(value: Record<string, unknown>) { sections.set(ns, { ...sections.get(ns), ...value }) },
        async replace(value: Record<string, unknown>) { sections.set(ns, value) },
      }
    },
    describe: () => [...sections].map(([ns, user]) => ({ ns, user })),
  }
  const context = { inject(_services: unknown, callback: (ctx: unknown) => Promise<void>) {
    initialized = callback({ settings })
  } }
  apply(context as never)
  await initialized
  assert.deepEqual(sections.get(DOCUMENT_ATTACHMENTS_NAMESPACE), { maxFiles: 3, maxBytesPerFile: 1234, maxTotalBytes: 4321 })
  assert.deepEqual(sections.get(legacy), {})
  sections.set(DOCUMENT_ATTACHMENTS_NAMESPACE, { maxFiles: 2 })
  apply(context as never)
  await initialized
  assert.deepEqual(sections.get(DOCUMENT_ATTACHMENTS_NAMESPACE), { maxFiles: 2 })
})
