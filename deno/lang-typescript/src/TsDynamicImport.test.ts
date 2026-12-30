import { normalizeWorkspacePath } from '@skmtc/core/normalizeWorkspacePath'
import { assertEquals } from '@std/assert'
import type { GenerateContextType } from '@skmtc/core'
import type { RunSettings } from '@skmtc/core/Settings'
import { fillers } from '@skmtc/core/testing'
import { TsDynamicImport } from './TsDynamicImport.ts'
import { TsFile } from './TsFile.ts'
import { TsImport } from './TsImport.ts'

const contextWith = (settings: RunSettings): GenerateContextType =>
  ({ settings }) as GenerateContextType

Deno.test('a dynamic import writes the module text a header import in the same file gets', () => {
  // Packages turn a workspace path into a package name, per destination file.
  const settings = { ...fillers.RunSettings, packages: [{ rootPath: 'packages/sdk/src', moduleName: '@company/sdk' }] }
  const destinationPath = normalizeWorkspacePath('apps/cli/src/index.generated.ts')
  const module = '@/packages/sdk/src/config.generated.ts'

  const header = new TsFile({ path: destinationPath, settings })
  header.addImports([TsImport.fromConcise(module, ['config'])])

  const dynamic = new TsDynamicImport({ context: contextWith(settings), module, destinationPath })

  assertEquals(header.toString(), `import {config} from '@company/sdk'`)
  assertEquals(`${dynamic}`, `import('@company/sdk')`)
})

Deno.test('with no packages, a dynamic import writes the module as registered', () => {
  const dynamic = new TsDynamicImport({
    context: contextWith(fillers.RunSettings),
    module: '@/cli/d1/index.generated.ts',
    destinationPath: normalizeWorkspacePath('@/cli/index.generated.ts')
  })

  assertEquals(`${dynamic}`, `import('@/cli/d1/index.generated.ts')`)
})

Deno.test('settings.imports reaches a header import and a dynamic import', () => {
  const settings: RunSettings = {
    ...fillers.RunSettings,
    imports: { style: 'relative', extension: '.js' }
  }
  const destinationPath = normalizeWorkspacePath('@/client/runs/getRun.ts')
  const module = '@/client/types/run.ts'

  const header = new TsFile({ path: destinationPath, settings })
  header.addImports([TsImport.fromConcise(module, ['run'])])

  const dynamic = new TsDynamicImport({ context: contextWith(settings), module, destinationPath })

  assertEquals(header.toString(), `import {run} from '../types/run.js'`)
  assertEquals(`${dynamic}`, `import('../types/run.js')`)
})
