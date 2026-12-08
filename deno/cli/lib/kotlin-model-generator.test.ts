import { assertEquals } from '@std/assert/equals'
import { KotlinModelGenerator } from '@/lib/kotlin-model-generator.ts'
import { Generator } from '@/lib/generator.ts'
import { join } from '@std/path/join'
import { dirname } from '@std/path/dirname'
import { fromFileUrl } from '@std/path/from-file-url'

Deno.test('KotlinModelGenerator - the scaffold typechecks against the workspace', async () => {
  const generator = Generator.create({
    projectName: 'compile-probe',
    scopeName: '@local',
    packageName: 'schema-meta',
    version: '0.0.1'
  })

  // `bundle` and `generate` do not type-check, so a scaffold that reads a field
  // of core in an older shape still runs, and renders the wrong Kotlin type.
  // The files are in the deno workspace, so `@skmtc/core` and
  // `@skmtc/lang-kotlin` resolve to the workspace members.
  const workspaceDir = join(dirname(fromFileUrl(import.meta.url)), '..', '..')
  const tempDir = await Deno.makeTempDir({ dir: workspaceDir, prefix: '.scaffold-check-' })

  try {
    await new KotlinModelGenerator(generator).createModelFiles(tempDir)
    // `Generator.createFiles` writes the package's `deno.json`, which `src/mod.ts` reads the id from.
    await Deno.writeTextFile(
      join(tempDir, 'deno.json'),
      JSON.stringify({ name: generator.toModuleName(), version: generator.version })
    )

    const check = await new Deno.Command('deno', {
      args: ['check', '--quiet', join(tempDir, 'mod.ts')],
      cwd: workspaceDir,
      env: { NO_COLOR: '1' },
      stdout: 'piped',
      stderr: 'piped'
    }).output()

    const output = new TextDecoder().decode(check.stderr)
    assertEquals(check.code, 0, `the scaffolded Kotlin model generator does not typecheck:\n${output}`)
  } finally {
    await Deno.remove(tempDir, { recursive: true })
  }
})
