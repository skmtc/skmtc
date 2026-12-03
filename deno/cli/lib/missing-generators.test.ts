import { assertRejects } from '@std/assert'
import { join } from '@std/path/join'
import * as v from 'valibot'
import { rootDenoJson } from '@skmtc/core/DenoJson'
import { findMissingGenerators, StackReadError } from '@/lib/missing-generators.ts'
import { withJsrRegistryServer } from '@/tests/mocks/jsr-registry-server.mock.ts'
import { toStackRegistry, withStackProject } from '@/tests/mocks/stack-registry.mock.ts'

const endlessEntries = [
  // The timer keeps the worker alive, so Deno does not end the wait itself.
  { name: 'never settles', code: 'setInterval(() => {}, 1000)\nawait new Promise(() => {})' },
  { name: 'has a loop without an end', code: 'while (true) {}' }
]

endlessEntries.forEach(({ name, code }) => {
  Deno.test(`findMissingGenerators - an entry that ${name}: fails with the cause`, async () => {
    await withJsrRegistryServer(toStackRegistry([]), async () => {
      await withStackProject(
        {
          imports: { '@acme/gen-a': './gen-a/mod.ts' },
          files: { 'gen-a/mod.ts': `${code}\nexport default { id: '@acme/gen-a' }\n` }
        },
        async ({ projectPath }) => {
          const configPath = join(projectPath, 'deno.json')
          const contents = v.parse(rootDenoJson, JSON.parse(await Deno.readTextFile(configPath)))

          // A short limit: the default is 10 seconds, and the wait is the whole test.
          await assertRejects(
            () =>
              findMissingGenerators({
                projectPath,
                configPath,
                contents,
                timeoutMs: 60_000,
                runTimeoutMs: 500
              }),
            StackReadError,
            'an entry did not finish loading in 0.5 seconds'
          )
        }
      )
    })
  })
})
