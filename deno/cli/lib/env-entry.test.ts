import { assertEquals, assertStringIncludes } from '@std/assert'
import { fromFileUrl } from '@std/path/from-file-url'
import { join } from '@std/path/join'
import {
  makeLinkRepo,
  PUBLISH_ACTION_WORKFLOW,
  PUBLISH_CLI_WORKFLOW
} from '@/tests/mocks/link-repo.mock.ts'

const cliDirectory = fromFileUrl(new URL('..', import.meta.url))

const runCli = async (
  args: string[],
  env: Record<string, string>,
  permissions: string[] = ['--allow-all']
) => {
  // `--quiet`: with a module that the Deno cache lacks, `deno run` prints
  // a `Download` line for it on stderr, and a test here counts those lines.
  const output = await new Deno.Command(Deno.execPath(), {
    args: ['run', '--quiet', ...permissions, 'mod.ts', ...args],
    cwd: cliDirectory,
    env,
    stdout: 'piped',
    stderr: 'piped'
  }).output()

  return {
    code: output.code,
    stdout: new TextDecoder().decode(output.stdout),
    stderr: new TextDecoder().decode(output.stderr).trim()
  }
}

Deno.test('mod.ts - a malformed JSR_URL in agent-context is one readable line, exit 1', async () => {
  const { code, stdout, stderr } = await runCli(['agent-context', '--json'], {
    JSR_URL: 'not-a-url'
  })

  assertEquals(code, 1)
  assertEquals(stdout, '')
  assertStringIncludes(stderr, 'JSR_URL')
  assertEquals(stderr.includes('Uncaught'), false)
  assertEquals(stderr.split('\n').length, 1)
})

Deno.test('mod.ts - an unknown SKMTC_ENV in pull is one readable line, exit 1', async () => {
  const { code, stderr } = await runCli(['pull', 'demo', '--json', '--no-input'], {
    SKMTC_ENV: 'prod',
    SKMTC_HUB_TOKEN: 'pat-123'
  })

  assertEquals(code, 1)
  assertStringIncludes(stderr, 'SKMTC_ENV')
  assertEquals(stderr.includes('Uncaught'), false)
})

Deno.test('mod.ts - whoami with no token exits 2 with the login recipe', async () => {
  const home = await Deno.makeTempDir()
  try {
    const { code, stdout, stderr } = await runCli(['whoami', '--json', '--env', 'staging'], {
      HOME: home,
      USERPROFILE: home,
      SKMTC_HUB_TOKEN: '',
      SKMTC_ENV: '',
      SKMTC_API_ORIGIN: ''
    })

    assertEquals(code, 2)
    assertEquals(stdout, '')
    assertStringIncludes(stderr, 'Run `skmtc login --env staging`, set $SKMTC_HUB_TOKEN')
  } finally {
    await Deno.remove(home, { recursive: true })
  }
})

Deno.test('mod.ts - feedback refuses an unknown --kind and exits 2 on a missing --summary', async () => {
  const unknownKind = await runCli(['feedback', '--kind', 'bug', '--json'], {})
  assertEquals(unknownKind.code, 2)
  assertStringIncludes(unknownKind.stderr, 'problem')

  const noSummary = await runCli(['feedback', '--kind', 'feature_request', '--json'], {})
  assertEquals(noSummary.code, 2)
  assertStringIncludes(noSummary.stderr, 'missing required argument: --summary')
})

Deno.test('mod.ts - promote with no --version exits 2 with the usage line and needs no network', async () => {
  const home = await Deno.realPath(await Deno.makeTempDir())
  try {
    // The network is denied, so any request, also the registry check, is
    // another error. On Windows, `ansi-escapes`, which Ink imports, reads
    // the OS release when it loads.
    const { code, stdout, stderr } = await runCli(
      ['promote', 'my-api', '--token', 'made-up-token'],
      {
        DENO_DIR: await toDenoDir(),
        HOME: home,
        USERPROFILE: home,
        SKMTC_HUB_TOKEN: '',
        SKMTC_ENV: '',
        SKMTC_API_ORIGIN: ''
      },
      [
        '--no-prompt',
        '--deny-net',
        '--allow-sys=homedir,osRelease',
        ...INSTALL_PERMISSIONS.filter(
          permission => permission !== '--allow-net' && !permission.startsWith('--allow-sys')
        )
      ]
    )

    // Before the exit code, so a failure shows the output of the child.
    assertStringIncludes(stderr, 'missing required argument: --version')
    assertStringIncludes(stderr, 'Usage:   skmtc promote <project> --version <semver>')
    assertEquals(code, 2)
    assertEquals(stdout, '')
    assertEquals(stderr.includes('made-up-token'), false)
  } finally {
    await Deno.remove(home, { recursive: true })
  }
})

// --- api publish from GitHub Actions ---------------------------------------------

const toDenoDir = async (): Promise<string> => {
  const output = await new Deno.Command(Deno.execPath(), {
    args: ['info', '--json'],
    stdout: 'piped',
    stderr: 'null'
  }).output()
  const info: unknown = JSON.parse(new TextDecoder().decode(output.stdout))
  if (typeof info !== 'object' || info === null || !('denoDir' in info)) {
    throw new Error('deno info --json gave no denoDir')
  }
  return String(info.denoDir)
}

/**
 * Run `api publish` with no token from anywhere: a home folder of its own and
 * every token variable set, an empty value counting as unset (the child
 * inherits the parent's environment, which on CI is a GitHub Actions run).
 * The document sits in the home folder: the command reads it before any
 * sign-in.
 */
const runApiPublish = async (variables: Record<string, string>, args: string[] = []) => {
  const home = await Deno.realPath(await Deno.makeTempDir())
  const document = join(home, 'openapi.yaml')
  await Deno.writeTextFile(document, 'openapi: 3.1.0\n')
  try {
    return await runCli(['api', 'publish', document, '--api', '@acme/pets', ...args], {
      // The cache follows the home folder; keep the parent's, or the child
      // downloads every dependency again and logs it to stderr.
      DENO_DIR: await toDenoDir(),
      HOME: home,
      USERPROFILE: home,
      SKMTC_HUB_TOKEN: '',
      SKMTC_ENV: '',
      SKMTC_API_ORIGIN: '',
      GITHUB_ACTIONS: '',
      ACTIONS_ID_TOKEN_REQUEST_URL: '',
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: '',
      ...variables
    })
  } finally {
    await Deno.remove(home, { recursive: true })
  }
}

/** A local stand-in for GitHub's OIDC provider that counts its requests. */
const withOidcProvider = async (
  status: number,
  run: (requestUrl: string, requests: () => number) => Promise<void>
): Promise<void> => {
  let requests = 0
  const server = Deno.serve({ hostname: '127.0.0.1', port: 0, onListen: () => {} }, () => {
    requests++
    return new Response('provider down', { status })
  })
  try {
    await run(`http://127.0.0.1:${server.addr.port}/token?api-version=2.0`, () => requests)
  } finally {
    await server.shutdown()
  }
}

Deno.test('mod.ts - a malformed ACTIONS_ID_TOKEN_REQUEST_URL in api publish is one readable line, exit 1', async () => {
  const { code, stdout, stderr } = await runApiPublish({
    GITHUB_ACTIONS: 'true',
    ACTIONS_ID_TOKEN_REQUEST_URL: 'not-a-url',
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request-token'
  })

  assertEquals(code, 1)
  assertEquals(stdout, '')
  assertStringIncludes(stderr, 'ACTIONS_ID_TOKEN_REQUEST_URL')
  assertEquals(stderr.includes('Uncaught'), false)
  assertEquals(stderr.split('\n').length, 1)
})

Deno.test('mod.ts - api publish in GitHub Actions without id-token: write exits 2 and names it', async () => {
  const { code, stdout, stderr } = await runApiPublish({ GITHUB_ACTIONS: 'true' })

  assertEquals(code, 2)
  assertEquals(stdout, '')
  assertStringIncludes(stderr, '`permissions: id-token: write`')
})

Deno.test('mod.ts - api publish outside GitHub Actions ignores the OIDC variables', async () => {
  await withOidcProvider(200, async (requestUrl, requests) => {
    const { code, stderr } = await runApiPublish({
      ACTIONS_ID_TOKEN_REQUEST_URL: requestUrl,
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request-token'
    })

    assertEquals(code, 2)
    assertStringIncludes(stderr, 'Run `skmtc login`, set $SKMTC_HUB_TOKEN, or pass --token.')
    assertEquals(stderr.includes('id-token'), false)
    assertEquals(requests(), 0)
  })
})

Deno.test('mod.ts - api publish with a failing OIDC provider exits 1 with code oidc-token', async () => {
  await withOidcProvider(500, async (requestUrl, requests) => {
    const { code, stdout, stderr } = await runApiPublish(
      {
        GITHUB_ACTIONS: 'true',
        ACTIONS_ID_TOKEN_REQUEST_URL: requestUrl,
        ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request-token-secret'
      },
      ['--json']
    )

    assertEquals(code, 1)
    assertEquals(requests(), 1)
    assertEquals(JSON.parse(stdout), {
      type: 'failed',
      code: 'oidc-token',
      message: "GitHub's OIDC provider answered 500: provider down",
      origin: 'https://api.skmtc.dev',
      env: 'production'
    })
    assertEquals(`${stdout}${stderr}`.includes('request-token-secret'), false)
  })
})

// --- api link ---------------------------------------------------------------------

/** The permissions of the recommended install: it spawns only `deno` and `sh`. */
const INSTALL_PERMISSIONS = [
  '--allow-read',
  '--allow-write',
  '--allow-net',
  '--allow-env',
  '--allow-run=deno,sh',
  '--allow-sys=homedir',
  '--allow-ffi'
]

/**
 * Run `api link` under the install's permissions in a repository made by
 * `makeLinkRepo`, with no token from anywhere and no CI variables.
 */
const runApiLink = async (repo: Parameters<typeof makeLinkRepo>[0], args: string[] = []) => {
  const root = await makeLinkRepo(repo)
  const home = await Deno.realPath(await Deno.makeTempDir())
  try {
    const output = await new Deno.Command(Deno.execPath(), {
      args: [
        'run',
        ...INSTALL_PERMISSIONS,
        '--config',
        join(cliDirectory, 'deno.json'),
        join(cliDirectory, 'mod.ts'),
        'api',
        'link',
        '--api',
        '@acme/pets',
        '--no-open',
        ...args
      ],
      cwd: root,
      env: {
        DENO_DIR: await toDenoDir(),
        HOME: home,
        USERPROFILE: home,
        SKMTC_HUB_TOKEN: '',
        SKMTC_ENV: '',
        SKMTC_API_ORIGIN: '',
        GITHUB_ACTIONS: '',
        CI: '',
        // A hook exports these; git would read the repository the hook runs in.
        GIT_DIR: join(root, '.git'),
        GIT_WORK_TREE: root
      },
      stdout: 'piped',
      stderr: 'piped'
    }).output()
    return {
      code: output.code,
      stdout: new TextDecoder().decode(output.stdout),
      stderr: new TextDecoder().decode(output.stderr).trim()
    }
  } finally {
    await Deno.remove(root, { recursive: true })
    await Deno.remove(home, { recursive: true })
  }
}

const ONE_WORKFLOW = { 'publish.yml': PUBLISH_ACTION_WORKFLOW }

Deno.test('mod.ts - api link reads the remote through sh and, with no login, exits 2 naming skmtc login', async () => {
  const { code, stdout, stderr } = await runApiLink({
    remote: 'git@github.com:acme/pets.git',
    workflows: ONE_WORKFLOW
  })

  assertEquals(code, 2)
  assertEquals(stdout, '')
  assertStringIncludes(stderr, 'Run `skmtc login`')
  assertEquals(stderr.includes('Uncaught'), false)
})

Deno.test('mod.ts - api link with a non-GitHub remote exits 2 naming --repo', async () => {
  const { code, stderr } = await runApiLink({
    remote: 'https://gitlab.com/acme/pets.git',
    workflows: ONE_WORKFLOW
  })

  assertEquals(code, 2)
  assertStringIncludes(stderr, 'is not a GitHub repository. Pass --repo')
})

Deno.test('mod.ts - api link with no remote exits 2 naming --repo', async () => {
  const { code, stderr } = await runApiLink({ workflows: ONE_WORKFLOW })

  assertEquals(code, 2)
  assertStringIncludes(stderr, 'no git remote')
  assertStringIncludes(stderr, '--repo')
})

Deno.test('mod.ts - api link with two publish workflows exits 2 naming --workflow', async () => {
  const { code, stderr } = await runApiLink({
    remote: 'https://github.com/acme/pets',
    workflows: { 'a.yml': PUBLISH_ACTION_WORKFLOW, 'b.yml': PUBLISH_CLI_WORKFLOW }
  })

  assertEquals(code, 2)
  assertStringIncludes(stderr, '2 workflows publish')
  assertStringIncludes(stderr, '--workflow')
})

Deno.test('mod.ts - api link with a --workflow outside .github/workflows/ exits 2', async () => {
  const { code, stderr } = await runApiLink(
    { remote: 'https://github.com/acme/pets', workflows: ONE_WORKFLOW },
    ['--workflow', 'ci/publish.yml', '--token', 'pat-123']
  )

  assertEquals(code, 2)
  assertStringIncludes(stderr, 'invalid --workflow "ci/publish.yml"')
})

// --- the API ref after api -------------------------------------------------------

Deno.test('mod.ts - an API given after api and as a different --api exits 2 naming both', async () => {
  const { code, stdout, stderr } = await runCli(
    ['api', '@acme/pets', 'source', '--api', '@acme/birds', '--no-input'],
    { SKMTC_HUB_TOKEN: '' },
    ['--deny-net', '--allow-read', '--allow-env', '--allow-sys']
  )

  // Before the exit code, so a failure shows the output of the child.
  assertStringIncludes(stderr, '@acme/pets')
  assertStringIncludes(stderr, '--api @acme/birds')
  assertEquals(code, 2)
  assertEquals(stdout, '')
})

Deno.test('mod.ts - the usage line of an api command names skmtc and puts the API first', async () => {
  const { code, stdout } = await runCli(['api', 'publish', '--help'], { NO_COLOR: '1' })

  assertStringIncludes(stdout, 'Usage: skmtc api <@account/slug> publish [file-or-url]')
  assertEquals(code, 0)
})

Deno.test('mod.ts - --help after an API ref prints the help and exits 0', async () => {
  for (const command of ['publish', 'link', 'source']) {
    const { code, stdout, stderr } = await runCli(['api', '@acme/pets', command, '--help'], {
      NO_COLOR: '1'
    })

    assertStringIncludes(stdout, `Usage: skmtc api <@account/slug> ${command}`)
    assertEquals(stderr, '')
    assertEquals(code, 0)
  }
})
