import { assert, assertEquals } from '@std/assert'
import { join } from '@std/path/join'

/**
 * End-to-end through the real `deno lint` driver, which is the only way to
 * verify the parts `Deno.lint.runPlugin` does not model: that a project
 * loads the plugin from its `deno.json`, that `deno-lint-ignore
 * skmtc/<rule>` suppresses a signed-off site, and that
 * `lint.rules.exclude` drops a rule wholesale (the escape hatch for the
 * informational checks, since `deno lint` has no warn severity).
 */

// A file URL, not an OS path: on Windows `deno lint` reads a bare `D:\...`
// as a module with scheme `d`.
const PLUGIN_PATH = import.meta.resolve('../../mod.ts')

const SOURCE = `// deno-lint-ignore skmtc/no-as-casts -- upstream types lack the narrowing
export const approved = raw as Narrowed
export const unapproved = raw as Other
export const stub = \`// TODO: fill this in\`
`

type Diagnostic = { code: string }

const lintProject = async (
  denoJson: Record<string, unknown>,
  source: string = SOURCE,
  checkout: string = '.'
): Promise<{ codes: string[]; exitCode: number }> => {
  const temp = await Deno.makeTempDir({ prefix: 'skmtc-lint-driver-' })
  const root = join(temp, checkout)
  try {
    await Deno.mkdir(root, { recursive: true })
    await Deno.writeTextFile(join(root, 'deno.json'), JSON.stringify(denoJson))
    await Deno.mkdir(join(root, 'src'))
    await Deno.writeTextFile(join(root, 'src', 'Value.ts'), source)

    const command = new Deno.Command(Deno.execPath(), {
      args: ['lint', '--json'],
      cwd: root,
      stdout: 'piped',
      stderr: 'piped'
    })
    const output = await command.output()
    const stdout = new TextDecoder().decode(output.stdout)
    assert(
      stdout.length > 0,
      `deno lint wrote no JSON (exit ${output.code}): ${new TextDecoder().decode(output.stderr)}`
    )
    const report: unknown = JSON.parse(stdout)
    assert(report !== null && typeof report === 'object' && 'diagnostics' in report)
    const { diagnostics } = report
    assert(Array.isArray(diagnostics))
    return {
      codes: diagnostics
        .filter((diagnostic: Diagnostic) => diagnostic.code.startsWith('skmtc/'))
        .map((diagnostic: Diagnostic) => diagnostic.code)
        .sort(),
      exitCode: output.code
    }
  } finally {
    await Deno.remove(temp, { recursive: true })
  }
}

Deno.test('deno lint: loads the plugin, honours the ignore directive, fails the run', async () => {
  const { codes, exitCode } = await lintProject({ lint: { plugins: [PLUGIN_PATH] } })
  assertEquals(codes, ['skmtc/no-as-casts', 'skmtc/no-emitted-todos'])
  assertEquals(exitCode, 1)
})

Deno.test('deno lint: an informational rule can be excluded wholesale', async () => {
  const { codes } = await lintProject({
    lint: { plugins: [PLUGIN_PATH], rules: { exclude: ['skmtc/no-emitted-todos'] } }
  })
  assertEquals(codes, ['skmtc/no-as-casts'])
})

// The trap: a rule that skips a file passes, so this checks that the rules
// report, not that the run is clean.
Deno.test('deno lint: a checkout under a dot-directory is linted like any other', async () => {
  const { codes, exitCode } = await lintProject(
    { lint: { plugins: [PLUGIN_PATH] } },
    SOURCE,
    join('.orbital', 'worktrees', 'x', 'repo')
  )
  assertEquals(codes, ['skmtc/no-as-casts', 'skmtc/no-emitted-todos'])
  assertEquals(exitCode, 1)
})

const toBranches = (count: number): string =>
  Array.from({ length: count }, (_value, index) => `  if (n === ${index}) return ${index}`).join(
    '\n'
  )

// The trap: `skmtc/complexity` reports when the file ends, at the function.
// Only the real driver shows that an ignore directive above that function
// still signs it off.
Deno.test('deno lint: skmtc/complexity reports one function, and the directive signs off the other', async () => {
  const source = `export function decide(n: number): number {
${toBranches(11)}
  return -1
}

// deno-lint-ignore skmtc/complexity -- a table of fixed codes, read top to bottom
export function approved(n: number): number {
${toBranches(11)}
  return -1
}
`

  const { codes, exitCode } = await lintProject({ lint: { plugins: [PLUGIN_PATH] } }, source)

  assertEquals(codes, ['skmtc/complexity'])
  assertEquals(exitCode, 1)
})

// The trap: a formatter moves a long arrow to the line below its name, and
// `deno lint` matches a directive to the line where the report starts. A
// report at the function left the directive above the name with no effect.
Deno.test('deno lint: the directive signs off a function whose arrow starts on a later line', async () => {
  const source = `// deno-lint-ignore skmtc/complexity -- a table of fixed codes, read top to bottom
export const curried =
  (m: number) =>
  (n: number): number => {
${toBranches(11)}
    return m
  }

export const table = {
  // deno-lint-ignore skmtc/complexity -- a table of fixed codes, read top to bottom
  toCode:
    (n: number): number => {
${toBranches(11)}
      return -1
    }
}
`

  const { codes, exitCode } = await lintProject({ lint: { plugins: [PLUGIN_PATH] } }, source)

  assertEquals(codes, [])
  assertEquals(exitCode, 0)
})

// The trap: the report was at the key of a member, one line below a
// decorator on its own line, so the directive above the decorator matched
// no report.
Deno.test('deno lint: the directive above a decorator signs off the member', async () => {
  const source = `const dec = () => (_value: unknown, _context: unknown) => {}

export class Table {
  // deno-lint-ignore skmtc/complexity -- a table of fixed codes, read top to bottom
  @dec()
  toCode(n: number): number {
${toBranches(11)}
    return -1
  }

  // deno-lint-ignore skmtc/complexity -- a table of fixed codes, read top to bottom
  @dec()
  codes = [1].map(n => {
${toBranches(11)}
    return -1
  })
}
`

  const { codes, exitCode } = await lintProject({ lint: { plugins: [PLUGIN_PATH] } }, source)

  assertEquals(codes, [])
  assertEquals(exitCode, 0)
})
