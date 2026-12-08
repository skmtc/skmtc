import { assertEquals, assertObjectMatch, assertRejects, assertStringIncludes } from '@std/assert'
import { stripAnsiCode } from '@std/fmt/colors'
import type { ApiActions } from '@/commands/api-command.ts'
import { parseApiCli } from '@/tests/mocks/api-cli.mock.ts'
import { withCapturedExit } from '@/tests/mocks/exit.mock.ts'

type Call = { action: keyof ApiActions; args: unknown }

/** Parse `args` against actions that only record what they receive. */
const parseCalls = async (args: string[]): Promise<Call[]> => {
  const calls: Call[] = []
  const record =
    (action: keyof ApiActions) =>
    (received: unknown): Promise<void> => {
      calls.push({ action, args: received })
      return Promise.resolve()
    }
  await parseApiCli(args, {
    publish: record('publish'),
    link: record('link'),
    source: record('source')
  })
  return calls
}

/** What `skmtc api <path…> --help` prints, without colors. */
const toHelp = async (path: string[]): Promise<string> => {
  const run = await withCapturedExit(() => parseApiCli(['api', ...path, '--help']))
  assertEquals(run.exitCode, 0)
  return stripAnsiCode(run.stdout)
}

Deno.test('api command - api @x/y publish <file> is api publish <file> --api @x/y', async () => {
  const flags = ['--visibility', 'public', '--origin-url', 'https://x', '--json']
  const refFirst = await parseCalls(['api', '@acme/pets', 'publish', 'openapi.yaml', ...flags])
  const option = await parseCalls([
    'api',
    'publish',
    'openapi.yaml',
    ...flags,
    '--api',
    '@acme/pets'
  ])

  assertEquals(refFirst, [
    {
      action: 'publish',
      args: {
        input: 'openapi.yaml',
        api: '@acme/pets',
        visibility: 'public',
        originUrl: 'https://x',
        refetch: true,
        token: undefined,
        env: undefined,
        jsonFlag: true,
        noInputFlag: false
      }
    }
  ])
  assertEquals(option, refFirst)
})

Deno.test('api command - --no-refetch passes refetch false to publish', async () => {
  const calls = await parseCalls(['api', '@acme/pets', 'publish', 'https://x', '--no-refetch'])

  assertEquals(
    calls.map(({ action, args }) => [action, args]),
    [
      [
        'publish',
        {
          input: 'https://x',
          api: '@acme/pets',
          visibility: undefined,
          originUrl: undefined,
          refetch: false,
          token: undefined,
          env: undefined,
          jsonFlag: undefined,
          noInputFlag: false
        }
      ]
    ]
  )
})

Deno.test('api command - api @x/y link is api link --api @x/y', async () => {
  const flags = ['--repo', 'acme/pets', '--no-open', '--env', 'staging']
  const refFirst = await parseCalls(['api', '@acme/pets', 'link', ...flags])
  const option = await parseCalls(['api', 'link', '--api', '@acme/pets', ...flags])

  assertEquals(refFirst, [
    {
      action: 'link',
      args: {
        api: '@acme/pets',
        repo: 'acme/pets',
        workflow: undefined,
        environment: undefined,
        open: false,
        token: undefined,
        env: 'staging',
        jsonFlag: undefined,
        noInputFlag: false
      }
    }
  ])
  assertEquals(option, refFirst)
})

Deno.test('api command - api @x/y source shows; with a url it is publish <url>', async () => {
  assertEquals(await parseCalls(['api', '@acme/pets', 'source']), [
    {
      action: 'source',
      args: {
        api: '@acme/pets',
        token: undefined,
        env: undefined,
        jsonFlag: undefined,
        noInputFlag: false
      }
    }
  ])
  assertEquals(
    await parseCalls(['api', '@acme/pets', 'source', 'https://x', '--token', 'pat']),
    await parseCalls(['api', '@acme/pets', 'publish', 'https://x', '--token', 'pat'])
  )
  assertEquals(await parseCalls(['api', '@acme/pets', 'source', 'https://x', '--token', 'pat']), [
    {
      action: 'publish',
      args: {
        input: 'https://x',
        api: '@acme/pets',
        visibility: undefined,
        originUrl: undefined,
        refetch: true,
        token: 'pat',
        env: undefined,
        jsonFlag: undefined,
        noInputFlag: false
      }
    }
  ])
})

Deno.test('api command - the old api source set <url> --api @x/y is still publish <url>', async () => {
  assertEquals(
    await parseCalls([
      'api',
      'source',
      'set',
      'https://x',
      '--api',
      '@acme/pets',
      '--token',
      'pat'
    ]),
    await parseCalls(['api', '@acme/pets', 'source', 'https://x', '--token', 'pat'])
  )
})

Deno.test('api command - usage lines put the API ref before the command', async () => {
  assertStringIncludes(
    await toHelp(['publish']),
    'Usage: skmtc api <@account/slug> publish [file-or-url]'
  )
  assertStringIncludes(await toHelp(['link']), 'Usage: skmtc api <@account/slug> link')
  assertStringIncludes(
    await toHelp(['source']),
    'Usage: skmtc api <@account/slug> source [options]'
  )
  assertStringIncludes(await toHelp([]), 'Usage: skmtc api <@account/slug> <command>')
})

Deno.test('api command - help shows neither --api nor source set', async () => {
  for (const path of [[], ['publish'], ['link'], ['source']]) {
    const help = await toHelp(path)

    assertStringIncludes(help, 'Usage: skmtc api')
    assertEquals(help.includes('--api'), false, `--api in the help of api ${path.join(' ')}`)
  }
  const sourceHelp = await toHelp(['source'])
  assertEquals(/^\s+set\b/m.test(sourceHelp), false, 'set in the help of api source')
  // `source <url>` is a hidden form of `publish <url>`.
  assertEquals(sourceHelp.includes('url]'), false, '[url] in the help of api source')
})

Deno.test('api command - publish help shows --public and --private, and hides --visibility', async () => {
  const help = await toHelp(['publish'])

  assertStringIncludes(help, '--public')
  assertStringIncludes(help, '--private')
  assertEquals(help.includes('--visibility'), false)
})

Deno.test('api command - --public, --private and the hidden --visibility pass one visibility', async () => {
  const cases: Array<{ flags: string[]; visibility: string | undefined }> = [
    { flags: [], visibility: undefined },
    { flags: ['--public'], visibility: 'public' },
    { flags: ['--private'], visibility: 'private' },
    { flags: ['--visibility', 'private'], visibility: 'private' },
    { flags: ['--visibility', 'public', '--public'], visibility: 'public' }
  ]
  for (const { flags, visibility } of cases) {
    const calls = await parseCalls(['api', '@acme/pets', 'publish', 'openapi.yaml', ...flags])

    assertEquals(calls.length, 1)
    assertObjectMatch(calls[0], { action: 'publish', args: { visibility } }, flags.join(' '))
  }
})

Deno.test('api command - an option with no value at the end names that option, not the API', async () => {
  const error = await assertRejects(() => parseCalls(['api', '@acme/pets', 'source', '--token']))

  assertStringIncludes(String(error), '--token')
  assertEquals(String(error).includes('@acme/pets'), false)
})

Deno.test('api command - api @x/y with no command prints the usage and exits 2', async () => {
  const run = await withCapturedExit(() => parseCalls(['api', '@acme/pets']))

  assertEquals(run.exitCode, 2)
  assertStringIncludes(run.stderr, 'Usage: skmtc api <@account/slug> <command>')
})

Deno.test('api command - --api before the command is an unknown option of api', async () => {
  const error = await assertRejects(() =>
    parseCalls(['api', '--api', '@acme/pets', 'publish', 'openapi.yaml'])
  )

  assertStringIncludes(String(error), 'Unknown option "--api"')
})
