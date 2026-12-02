import { assertEquals, assertStringIncludes } from '@std/assert'
import { fromFileUrl } from '@std/path'

const hookPath = fromFileUrl(new URL('../../.githooks/pre-push', import.meta.url))
const repoDir = fromFileUrl(new URL('../..', import.meta.url))

const zeros40 = '0'.repeat(40)
const zeros64 = '0'.repeat(64)
const sha = 'a'.repeat(40)

const deleteLine = `(delete) ${zeros40} refs/heads/old ${sha}`
const updateLine = `refs/heads/main ${sha} refs/heads/main ${'b'.repeat(40)}`

type HookResult = { code: number; stdout: string; stderr: string; denoArgs: string | undefined }

// Runs the hook under sh with a stub `deno` first on PATH. The stub writes its
// arguments to a marker file, so the test can see whether the hook ran
// `deno task check`. The stub exits with `denoExitCode`.
const runHook = async ({ stdin, denoExitCode = 0 }: { stdin: string; denoExitCode?: number }): Promise<HookResult> => {
  const binDir = await Deno.makeTempDir()
  const marker = `${binDir}/deno-called`
  const stub = `${binDir}/deno`
  await Deno.writeTextFile(stub, `#!/bin/sh\necho "$@" > "${marker}"\nexit ${denoExitCode}\n`)
  await Deno.chmod(stub, 0o755)

  try {
    const child = new Deno.Command('sh', {
      args: [hookPath, 'origin', 'https://example.invalid/repo.git'],
      cwd: repoDir,
      env: { PATH: `${binDir}:${Deno.env.get('PATH') ?? ''}` },
      stdin: 'piped',
      stdout: 'piped',
      stderr: 'piped'
    }).spawn()

    const writer = child.stdin.getWriter()
    await writer.write(new TextEncoder().encode(stdin))
    await writer.close()

    const output = await child.output()
    const denoArgs = await Deno.readTextFile(marker).then((text) => text.trim(), () => undefined)

    return {
      code: output.code,
      stdout: new TextDecoder().decode(output.stdout),
      stderr: new TextDecoder().decode(output.stderr),
      denoArgs
    }
  } finally {
    await Deno.remove(binDir, { recursive: true })
  }
}

Deno.test('pre-push - a push of only deletes skips the check', async () => {
  const result = await runHook({ stdin: `${deleteLine}\n(delete) ${zeros40} refs/heads/other ${sha}\n` })

  assertEquals(result.code, 0, result.stderr)
  assertEquals(result.denoArgs, undefined, result.stderr)
  assertStringIncludes(result.stdout, 'pre-push: only deletes, no check.')
})

Deno.test('pre-push - a push with one update runs the check', async () => {
  const result = await runHook({ stdin: `${updateLine}\n` })

  assertEquals(result.code, 0, result.stderr)
  assertEquals(result.denoArgs, 'task check', result.stderr)
})

Deno.test('pre-push - a push of a delete and an update runs the check', async () => {
  const result = await runHook({ stdin: `${deleteLine}\n${updateLine}\n` })

  assertEquals(result.code, 0, result.stderr)
  assertEquals(result.denoArgs, 'task check', result.stderr)
})

Deno.test('pre-push - a delete in a SHA-256 repo skips the check', async () => {
  const result = await runHook({ stdin: `(delete) ${zeros64} refs/heads/old ${'c'.repeat(64)}\n` })

  assertEquals(result.code, 0, result.stderr)
  assertEquals(result.denoArgs, undefined, result.stderr)
})

Deno.test('pre-push - an empty stdin runs the check', async () => {
  const result = await runHook({ stdin: '' })

  assertEquals(result.code, 0, result.stderr)
  assertEquals(result.denoArgs, 'task check', result.stderr)
})

Deno.test('pre-push - a last line with no newline is still read', async () => {
  const result = await runHook({ stdin: deleteLine })

  assertEquals(result.code, 0, result.stderr)
  assertEquals(result.denoArgs, undefined, result.stderr)
})

Deno.test('pre-push - a failing check fails the push', async () => {
  const result = await runHook({ stdin: `${updateLine}\n`, denoExitCode: 1 })

  assertEquals(result.code, 1)
  assertEquals(result.denoArgs, 'task check')
  assertEquals(result.stdout.includes('pre-push: checks passed.'), false)
})

Deno.test('pre-push - a zero sha of the wrong length counts as an update', async () => {
  const result = await runHook({ stdin: `(delete) 00000 refs/heads/old ${sha}\n` })

  assertEquals(result.code, 0, result.stderr)
  assertEquals(result.denoArgs, 'task check', result.stderr)
})
