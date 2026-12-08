/**
 * End to end: generate a CLI from the Forge-annotated fixture into a
 * temporary project, type-check it, and run it. Needs to spawn `deno`, so it
 * runs apart from the engine tests: `deno task test:e2e`.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import { dirname, fromFileUrl, join } from '@std/path'
import { assertNoResultErrors } from '../support.ts'
import { bodyDocument } from '../bodyFixtures.ts'
import { run } from '../run.ts'

// The app that this project generates into: `cli-sandbox` in the Skmtc root,
// five levels up from this folder. Its base files (spec §6.2) and its import
// map are the project's.
const sandbox = fromFileUrl(new URL('../../../../../cli-sandbox/', import.meta.url))

/** The output of one `deno` call in the project. */
type Output = {
  code: number
  stdout: string
  stderr: string
}

/** The part of the sandbox's `deno.json` that the temporary project needs. */
type SandboxConfig = {
  imports: Record<string, string>
}

const isSandboxConfig = (value: unknown): value is SandboxConfig =>
  typeof value === 'object' && value !== null && 'imports' in value

const project = await Deno.makeTempDir({ prefix: 'gen-cli-e2e-' })

// The broken operation is covered by the engine tests. Here, generate only
// what a project would keep.
const generated = run({ document: { ...bodyDocument, paths: { ...bodyDocument.paths, '/broken': {} } } })
const { artifacts } = generated

const writeFile = async (path: string, content: string): Promise<void> => {
  await Deno.mkdir(dirname(path), { recursive: true })
  await Deno.writeTextFile(path, content)
}

for (const [path, content] of Object.entries(artifacts)) {
  await writeFile(join(project, path), content)
}

// The base files of the CLI, and those of the SDK that its commands call.
for (const lib of ['src/cli/lib', 'src/sdk/lib']) {
  for await (const entry of Deno.readDir(join(sandbox, lib))) {
    if (entry.isFile) {
      await writeFile(join(project, lib, entry.name), await Deno.readTextFile(join(sandbox, lib, entry.name)))
    }
  }
}

const sandboxConfig: unknown = JSON.parse(await Deno.readTextFile(join(sandbox, 'deno.json')))

if (!isSandboxConfig(sandboxConfig)) {
  throw new Error(`${sandbox}deno.json has no imports`)
}

await writeFile(join(project, 'deno.json'), JSON.stringify({ imports: sandboxConfig.imports }))
await writeFile(join(project, 'bin.ts'), await Deno.readTextFile(join(sandbox, 'src/bin.ts')))

/** Arguments for {@link deno}. */
type DenoArgs = {
  args: string[]
  /** Extra environment variables for the call. */
  env?: Record<string, string>
  /** Text for stdin. Without it, stdin is closed. */
  input?: string
}

const deno = async ({ args, env, input }: DenoArgs): Promise<Output> => {
  const child = new Deno.Command(Deno.execPath(), {
    args,
    cwd: project,
    env,
    stdin: input === undefined ? 'null' : 'piped',
    stdout: 'piped',
    stderr: 'piped',
  }).spawn()

  if (input !== undefined) {
    const writer = child.stdin.getWriter()

    await writer.write(new TextEncoder().encode(input))
    await writer.close()
  }

  const { code, stdout, stderr } = await child.output()

  return { code, stdout: new TextDecoder().decode(stdout), stderr: new TextDecoder().decode(stderr) }
}

const cli = (args: string[], env?: Record<string, string>, input?: string): Promise<Output> =>
  deno({ args: ['run', '--quiet', '--allow-read', '--allow-env', '--allow-net', 'bin.ts', ...args], env, input })

Deno.test('the generated CLI type-checks', async () => {
  assertNoResultErrors(generated.manifest)

  const check = await deno({ args: ['check', '--quiet', 'bin.ts'] })

  assertEquals(check.code, 0, check.stderr)
})

Deno.test('--help works at the root, and points agents at --schema', async () => {
  const help = await cli(['--help'])

  assertEquals(help.code, 0, help.stderr)
  assertStringIncludes(help.stdout, 'd1')
  assertStringIncludes(help.stdout, 'run the command with --schema')
})

Deno.test('--help on a group lists its commands, hides the hidden one, and shows the group text', async () => {
  const help = await cli(['d1', '--help'])

  assertEquals(help.code, 0, help.stderr)
  assertStringIncludes(help.stdout, 'D1 databases.')

  for (const command of ['list', 'delete', 'query', 'time-travel']) {
    assertStringIncludes(help.stdout, command)
  }

  // The trap: `get` is hidden but callable. It must not be listed.
  assertEquals(/^\s+get\b/m.test(help.stdout), false)
  assertStringIncludes(help.stdout, '[beta] List D1 Databases')
})

Deno.test('--help on a command shows its options, the operation and the --schema hint', async () => {
  const help = await cli(['d1', 'list', '--help'])

  assertEquals(help.code, 0, help.stderr)
  assertStringIncludes(help.stdout, '--page <value>')
  assertStringIncludes(help.stdout, '(default: 1)')
  assertStringIncludes(help.stdout, 'choices: "asc", "desc"')
  assertStringIncludes(help.stdout, 'Runs: GET /accounts/{account_id}/d1/database')
  assertStringIncludes(help.stdout, 'To see the request, run: fixture-api d1 list --schema')
})

Deno.test('--schema prints the request with no positionals and no required options, and exits 0', async () => {
  // The trap: `restore` needs a positional, --account-id and --bookmark.
  // --schema must print before commander checks for them.
  const schema = await cli(['d1', 'time-travel', 'restore', '--schema'])

  assertEquals(schema.code, 0, schema.stderr)
  assertEquals(JSON.parse(schema.stdout), {
    command: 'd1 time-travel restore',
    method: 'POST',
    path: '/accounts/{account_id}/d1/database/{database_id}/time_travel/restore',
    // Spec R7: the subject is the one positional; its parent is a required option.
    positionals: [
      { name: 'database-id', in: 'path', wire: 'database_id', required: true, kind: 'string' },
    ],
    options: [
      { name: 'account-id', in: 'path', wire: 'account_id', required: true, kind: 'string' },
      { name: 'bookmark', in: 'query', wire: 'bookmark', required: true, kind: 'string' },
      { name: 'force-query', in: 'query', wire: 'force', required: false, kind: 'boolean' },
      { name: 'cf-version', in: 'header', wire: 'cf-version', required: false, kind: 'string' },
    ],
    body: null,
    confirm: null,
    availability: null,
  })
})

Deno.test('a value that does not parse is a usage error: exit code 2, and nothing is sent (spec R35)', async () => {
  const refused = await cli(['d1', 'list', '--account-id', 'account', '--page', 'two', '--base-url', baseUrl])

  assertEquals(refused.code, 2, refused.stderr)
  assertStringIncludes(refused.stderr, 'Not a number.')
  assertEquals(received.length, 0)
})

/** One request the mock API received. */
type Received = {
  method: string
  url: string
  authorization: string | null
}

const received: Received[] = []

/** The body of one request the mock API received. */
type ReceivedBody = {
  path: string
  contentType: string | null
  text: string
}

const receivedBodies: ReceivedBody[] = []

/** The mock API: Cloudflare-style envelopes, as the sandbox's `output.ts` expects them. */
const server = Deno.serve({ hostname: '127.0.0.1', port: 0, onListen: () => {} }, async (request) => {
  const url = new URL(request.url)
  const hasBody = request.method === 'POST' || request.method === 'PUT' || request.method === 'PATCH'

  received.push({
    method: request.method,
    url: `${url.pathname}${url.search}`,
    authorization: request.headers.get('authorization'),
  })

  if (hasBody) {
    receivedBodies.push({
      path: url.pathname,
      contentType: request.headers.get('content-type'),
      text: await request.text(),
    })
  }

  if (request.headers.get('authorization') !== 'Bearer secret') {
    return Response.json({ success: false, errors: [{ message: 'Unauthorized' }] }, { status: 401 })
  }

  if (url.pathname === '/client/v4/accounts/acc/d1/database' && request.method === 'GET') {
    return Response.json({ success: true, errors: [], result: [{ uuid: 'db1' }], result_info: { page: 2 } })
  }

  if (url.pathname === '/client/v4/accounts/acc/d1/database/refused/query') {
    return Response.json({ success: false, errors: [{ message: 'Query refused' }] })
  }

  const accepts = url.pathname.startsWith('/client/v4/accounts/acc/d1/database') ||
    url.pathname === '/client/v4/accounts/acc/pools' || url.pathname === '/client/v4/accounts/acc/options/o1' ||
    url.pathname === '/client/v4/accounts/acc/hyperdrive/configs'

  if (hasBody && accepts) {
    return Response.json({ success: true, errors: [], result: { accepted: true } })
  }

  if (request.method === 'DELETE' && url.pathname === '/client/v4/accounts/acc/d1/database/db1') {
    return Response.json({ success: true, errors: [], result: { deleted: 'db1' } })
  }

  return Response.json({ success: false, errors: [{ message: 'Not found' }] }, { status: 404 })
})

const baseUrl = `http://127.0.0.1:${server.addr.port}/client/v4`
const token = { FIXTURE_API_TOKEN: 'secret' }

/** The tests that use the mock API leave its listener open between them. */
const withServer = { sanitizeOps: false, sanitizeResources: false }

Deno.test({
  ...withServer,
  name: 'a command sends its request with the query and the bearer token, and prints the result (spec R28, R31)',
  fn: async () => {
    received.length = 0

    const list = await cli(['d1', 'list', '--account-id', 'acc', '--page', '2', '--order', 'asc', '--base-url', baseUrl], token)

    assertEquals(list.code, 0, list.stderr)
    assertEquals(received, [
      { method: 'GET', url: '/client/v4/accounts/acc/d1/database?page=2&order=asc', authorization: 'Bearer secret' },
    ])
    // Not a terminal, so one line. The Cloudflare envelope is unwrapped to its result.
    assertEquals(list.stdout, '[{"uuid":"db1"}]\n')
    assertStringIncludes(list.stderr, 'result_info: {"page":2}')
  },
})

Deno.test({
  ...withServer,
  name: '--dry-run prints the request with the token masked, and sends nothing (spec R23)',
  fn: async () => {
    received.length = 0

    const dryRun = await cli(['d1', 'list', '--account-id', 'acc', '--page', '2', '--dry-run', '--base-url', baseUrl], token)

    assertEquals(dryRun.code, 0, dryRun.stderr)
    assertEquals(JSON.parse(dryRun.stdout), {
      method: 'GET',
      url: `${baseUrl}/accounts/acc/d1/database?page=2`,
      headers: { accept: 'application/json', authorization: 'Bearer <redacted>' },
    })
    assertEquals(received, [])
  },
})

Deno.test({
  ...withServer,
  name:
    'a status that is not 2xx, or a Cloudflare body with success: false, exits 1 with the body on stderr (spec R34)',
  fn: async () => {
    const missing = await cli(['d1', 'get', 'nope', '--account-id', 'acc', '--base-url', baseUrl], token)

    assertEquals(missing.code, 1, missing.stderr)
    assertEquals(missing.stdout, '')
    assertEquals(JSON.parse(missing.stderr).status, 404)

    const refused = await cli(['d1', 'query', 'refused', '--account-id', 'acc', '--base-url', baseUrl], token)

    assertEquals(refused.code, 1, refused.stderr)
    assertStringIncludes(refused.stderr, 'Query refused')
  },
})

Deno.test({
  ...withServer,
  name: 'a missing credential does not stop the request: the API answers 401 (spec R30)',
  fn: async () => {
    received.length = 0

    const anonymous = await cli(['d1', 'list', '--account-id', 'acc', '--base-url', baseUrl])

    assertEquals(anonymous.code, 1, anonymous.stderr)
    assertEquals(received.map(({ authorization }) => authorization), [null])
  },
})

Deno.test({
  ...withServer,
  name: 'the base URL comes from <PREFIX>_BASE_URL when --base-url is not given (spec R26)',
  fn: async () => {
    received.length = 0

    const fromEnv = await cli(['d1', 'list', '--account-id', 'acc'], { ...token, FIXTURE_API_BASE_URL: baseUrl })

    assertEquals(fromEnv.code, 0, fromEnv.stderr)
    assertEquals(received.length, 1)
  },
})

Deno.test({
  ...withServer,
  name: 'a value the params schema refuses is a usage error, named by its option, and nothing is sent (spec R36)',
  fn: async () => {
    received.length = 0

    // The trap: `0` parses as an integer, so commander lets it through. Only
    // the gen-zod schema knows `minimum: 1`.
    const tooLow = await cli(['d1', 'list', '--account-id', 'acc', '--page', '0', '--base-url', baseUrl], token)

    assertEquals(tooLow.code, 2, tooLow.stderr)
    assertStringIncludes(tooLow.stderr, '--page must be at least 1')
    assertEquals(received, [])
  },
})

await writeFile(join(project, 'query.json'), '{"sql":"select 1"}')
await writeFile(join(project, 'dump.sql'), 'create table t (id integer);\n')

Deno.test({
  ...withServer,
  name: '--body is the whole body: the field options given with it are left out, as in cf (spec R16)',
  fn: async () => {
    receivedBodies.length = 0

    const create = await cli([
      'd1',
      'create',
      'acc',
      '--body',
      '{"name":"old","primary_location_hint":"weur"}',
      '--name',
      'main',
      '--force-body',
      '--base-url',
      baseUrl,
    ], token)

    assertEquals(create.code, 0, create.stderr)
    assertEquals(receivedBodies.map(({ contentType }) => contentType), ['application/json'])
    // The trap: the options replaced the same keys in --body, a second way to send one value. cf ignores them.
    assertEquals(JSON.parse(receivedBodies[0].text), { name: 'old', primary_location_hint: 'weur' })
  },
})

Deno.test({
  ...withServer,
  name: '--body reads a file with @path, and stdin with - (spec R16)',
  fn: async () => {
    receivedBodies.length = 0

    const fromFile = await cli(['d1', 'query', 'db1', '--account-id', 'acc', '--body', '@query.json', '--base-url', baseUrl], token)
    const fromStdin = await cli(
      ['d1', 'query', 'db1', '--account-id', 'acc', '--body', '-', '--base-url', baseUrl],
      token,
      '{"sql":"x"}',
    )

    assertEquals(fromFile.code, 0, fromFile.stderr)
    assertEquals(fromStdin.code, 0, fromStdin.stderr)
    assertEquals(receivedBodies.map(({ text }) => JSON.parse(text)), [{ sql: 'select 1' }, { sql: 'x' }])
  },
})

Deno.test({
  ...withServer,
  name: '--content-type selects the form body, and a repeated option sends each value (spec R19, R20)',
  fn: async () => {
    receivedBodies.length = 0

    const form = await cli([
      'd1',
      'query',
      'db1',
      '--account-id',
      'acc',
      '--content-type',
      'application/x-www-form-urlencoded',
      '--sql',
      'select 1',
      '--params',
      'a',
      '--params',
      'b',
      '--base-url',
      baseUrl,
    ], token)

    assertEquals(form.code, 0, form.stderr)
    assertEquals(receivedBodies, [{
      path: '/client/v4/accounts/acc/d1/database/db1/query',
      contentType: 'application/x-www-form-urlencoded',
      text: 'sql=select+1&params=a&params=b',
    }])
  },
})

Deno.test({
  ...withServer,
  name: 'a multipart file option sends the file as a file part (spec R19)',
  fn: async () => {
    receivedBodies.length = 0

    const upload = await cli(
      ['d1', 'import', 'db1', '--account-id', 'acc', '--file', 'dump.sql', '--label', 'nightly', '--base-url', baseUrl],
      token,
    )

    assertEquals(upload.code, 0, upload.stderr)
    assertEquals(receivedBodies.length, 1)
    // `fetch` writes the boundary, so the CLI sets no content-type of its own.
    assertStringIncludes(receivedBodies[0].contentType ?? '', 'multipart/form-data; boundary=')
    assertStringIncludes(receivedBodies[0].text, 'name="file"; filename="dump.sql"')
    assertStringIncludes(receivedBodies[0].text, 'create table t (id integer);')
    assertStringIncludes(receivedBodies[0].text, 'nightly')
  },
})

Deno.test({
  ...withServer,
  name: 'a raw body sends the file as it is, and refuses inline text (spec R19)',
  fn: async () => {
    receivedBodies.length = 0

    const dump = await cli(['d1', 'upload', 'db1', '--account-id', 'acc', '--body', '@dump.sql', '--base-url', baseUrl], token)

    assertEquals(dump.code, 0, dump.stderr)
    assertEquals(receivedBodies, [{
      path: '/client/v4/accounts/acc/d1/database/db1/dump',
      contentType: 'application/octet-stream',
      text: 'create table t (id integer);\n',
    }])

    const inline = await cli(['d1', 'upload', 'db1', '--account-id', 'acc', '--body', 'create table', '--base-url', baseUrl], token)

    assertEquals(inline.code, 2, inline.stderr)
    assertStringIncludes(inline.stderr, '--body @file or --body -')
    assertEquals(receivedBodies.length, 1)
  },
})

Deno.test({
  ...withServer,
  name: '--dry-run prints the body with sensitive values masked, and sends nothing (spec R23)',
  fn: async () => {
    received.length = 0

    const dryRun = await cli(
      ['d1', 'create', 'acc', '--name', 'main', '--token', 's3cret', '--dry-run', '--base-url', baseUrl],
      token,
    )

    assertEquals(dryRun.code, 0, dryRun.stderr)
    assertEquals(JSON.parse(dryRun.stdout), {
      method: 'POST',
      url: `${baseUrl}/accounts/acc/d1/database`,
      headers: { accept: 'application/json', authorization: 'Bearer <redacted>', 'content-type': 'application/json' },
      body: { name: 'main', token: '<redacted>' },
    })
    assertEquals(dryRun.stdout.includes('s3cret'), false)
    assertEquals(received, [])
  },
})

Deno.test({
  ...withServer,
  name: 'a missing required body, bad JSON or a missing file is a usage error, and nothing is sent',
  fn: async () => {
    received.length = 0

    const missing = await cli(['d1', 'create', 'acc', '--base-url', baseUrl], token)
    const badJson = await cli(['d1', 'create', 'acc', '--body', '{', '--base-url', baseUrl], token)
    const noFile = await cli(['d1', 'import', 'db1', '--account-id', 'acc', '--file', 'nope.sql', '--base-url', baseUrl], token)

    assertEquals([missing.code, badJson.code, noFile.code], [2, 2, 2])
    // As cf: the body's required option is named, as its prompt says it with no terminal.
    assertStringIncludes(missing.stderr, '--name is required. Pass --name <value> or run interactively.')
    assertStringIncludes(badJson.stderr, '--body is not valid JSON')
    assertStringIncludes(noFile.stderr, "No file at 'nope.sql'")
    assertEquals(received, [])
  },
})

Deno.test({
  ...withServer,
  name: 'the body schema refuses a body, each problem named by its option, and nothing is sent (spec R36)',
  fn: async () => {
    received.length = 0

    // `name` is required. The trap: `uuid` is required too, but readOnly, so its absence is fine.
    const noName = await cli(['d1', 'create', 'acc', '--token', 't0', '--base-url', baseUrl], token)
    const wrongType = await cli(['d1', 'create', 'acc', '--body', '{"name":5}', '--base-url', baseUrl], token)
    // --params alone is in the single-query member, which needs --sql as well (cf's `.implies`).
    const noSql = await cli(['d1', 'raw', 'db1', '--account-id', 'acc', '--params', 'a', '--base-url', baseUrl], token)
    // A union body that matches no member, from --body, so no option implies another.
    const noMember = await cli(
      ['d1', 'raw', 'db1', '--account-id', 'acc', '--body', '{"params":["a"]}', '--base-url', baseUrl],
      token,
    )

    assertEquals([noName.code, wrongType.code, noSql.code, noMember.code], [2, 2, 2, 2])
    // cf's words: its generated commands for a missing option, its schema check for a value.
    // cf asks for a missing text option; with no terminal, its prompt says this.
    assertStringIncludes(noName.stderr, '--name is required. Pass --name <value> or run interactively.')
    assertStringIncludes(wrongType.stderr, '--name must be a string')
    assertStringIncludes(noSql.stderr, 'Implications failed:\n params -> sql')
    // A union names the problem of the member it came closest to: the single query, which needs `sql`.
    // The trap: before, it said only `--body must match an allowed shape`.
    assertStringIncludes(noMember.stderr, '--sql is required (or pass --body with this field set).')
    assertEquals(noMember.stderr.includes('allowed shape'), false)
    assertEquals(received, [])
  },
})

Deno.test({
  ...withServer,
  name: 'nested flags set their keys inside one object (spec R17)',
  fn: async () => {
    receivedBodies.length = 0

    const create = await cli([
      'pools',
      'create',
      'acc',
      '--name',
      'p1',
      '--location-long',
      '2',
      '--location-lat',
      '51.5',
      '--source-address',
      '10.0.0.1',
      '--base-url',
      baseUrl,
    ], token)

    assertEquals(create.code, 0, create.stderr)
    // The trap: the second flag of `location` replaced the object the first one made.
    assertEquals(JSON.parse(receivedBodies[0].text), {
      name: 'p1',
      location: { long: 2, lat: 51.5 },
      origin: { address: '10.0.0.1' },
    })
  },
})

Deno.test({
  ...withServer,
  name: 'a problem inside a nested object is named by its flag, and nothing is sent (spec R36)',
  fn: async () => {
    received.length = 0

    const noLat = await cli(['pools', 'create', 'acc', '--name', 'p1', '--location-long', '2', '--base-url', baseUrl], token)
    // --location-lat is left out next to --body, so the body check finds `location` is not an object.
    const notObject = await cli(
      ['pools', 'create', 'acc', '--body', '{"name":"p1","location":5}', '--location-lat', '1', '--base-url', baseUrl],
      token,
    )

    // The trap: `origin` is optional, but once --source-key gives it, its required `address` is checked.
    const noAddress = await cli(
      ['pools', 'create', 'acc', '--name', 'p1', '--location-lat', '1', '--source-key', 'k', '--base-url', baseUrl],
      token,
    )

    // `location` is required and none of its options is given: its required option is named, as cf does.
    const noLocation = await cli(['pools', 'create', 'acc', '--name', 'p1', '--base-url', baseUrl], token)
    // With --body, cf's generated commands check no group: the missing option is named on its own.
    const noLatInBody = await cli(['pools', 'create', 'acc', '--body', '{"name":"p1","location":{}}', '--base-url', baseUrl], token)
    // A value given through --body is still named by its option.
    const wrongLat = await cli(
      ['pools', 'create', 'acc', '--body', '{"name":"p1","location":{"lat":"north"}}', '--base-url', baseUrl],
      token,
    )
    // PoolCode is PoolName (minLength 2) with maxLength 8.
    const shortCode = await cli(['pools', 'create', 'acc', '--name', 'p1', '--location-lat', '1', '--code', 'a', '--base-url', baseUrl], token)
    const longCode = await cli(
      ['pools', 'create', 'acc', '--name', 'p1', '--location-lat', '1', '--code', 'abcdefghij', '--base-url', baseUrl],
      token,
    )

    assertEquals(
      [noLat.code, notObject.code, noAddress.code, noLocation.code, noLatInBody.code, wrongLat.code, shortCode.code, longCode.code],
      [2, 2, 2, 2, 2, 2, 2, 2],
    )
    assertEquals(noLocation.stderr.trim(), '--location-lat is required (or pass --body with this field set).')
    // cf's words for an option a nested object requires, once another of its options is given.
    assertStringIncludes(noLat.stderr, '--location-lat is required when any --location-* flag is set')
    // The group is the options' words, so origin's is `source`, its x-forge-property-name.
    assertStringIncludes(noAddress.stderr, '--source-address is required when any --source-* flag is set')
    assertStringIncludes(noLatInBody.stderr, '--location-lat is required (or pass --body with this field set).')
    assertStringIncludes(wrongLat.stderr, '--location-lat must be a number')
    assertStringIncludes(shortCode.stderr, '--code must be at least 2 characters')
    assertStringIncludes(longCode.stderr, '--code must be at most 8 characters')
    assertEquals(notObject.stderr.includes('cannot set a key inside it'), false)
    assertEquals(received, [])
  },
})

Deno.test({
  ...withServer,
  name: '--dry-run masks a sensitive property inside a nested object (spec R23)',
  fn: async () => {
    received.length = 0

    const dryRun = await cli(
      [
        'pools',
        'create',
        'acc',
        '--name',
        'p1',
        '--location-lat',
        '1',
        '--source-address',
        '10.0.0.1',
        '--source-key',
        's3cret',
        '--dry-run',
        '--base-url',
        baseUrl,
      ],
      token,
    )

    assertEquals(dryRun.code, 0, dryRun.stderr)
    assertEquals(dryRun.stdout.includes('s3cret'), false)
    assertEquals(JSON.parse(dryRun.stdout).body, {
      name: 'p1',
      location: { lat: 1 },
      origin: { address: '10.0.0.1', key: '<redacted>' },
    })
    assertEquals(received, [])
  },
})

Deno.test({
  ...withServer,
  name: 'options from different members of a union body cannot go together: exit code 2, and nothing is sent',
  fn: async () => {
    received.length = 0

    const both = await cli(
      ['d1', 'raw', 'db1', '--account-id', 'acc', '--sql', 'select 1', '--batch', '[{"sql":"select 2"}]', '--base-url', baseUrl],
      token,
    )

    assertEquals(both.code, 2, both.stderr)
    assertStringIncludes(both.stderr, 'cannot be used with')
    assertEquals(received, [])
  },
})

Deno.test({
  ...withServer,
  name: 'the options of a union in a body property set its keys, and one member needs the others it requires (spec R17b)',
  fn: async () => {
    received.length = 0
    receivedBodies.length = 0

    const edit = ['options', 'edit', 'o1', '--account-id', 'acc', '--base-url', baseUrl]
    const member = await cli([...edit, '--value-cf', '--value-enabled', '--value-hostnames', 'a.com'], token)
    // The string member has no option, as in cf: it is set with --body.
    const string = await cli([...edit, '--body', '{"value":"on"}'], token)
    // The trap: the body check would only say `--body at value must match an allowed shape`.
    const missing = await cli([...edit, '--value-cf'], token)
    const both = await cli([...edit, '--value-pool-id', 'p1', '--value-cf'], token)
    const kept = await cli([...edit, '--value', 'on'], token)
    // The trap: `--mode auto` was "Not JSON". Text that is JSON stays JSON.
    const text = await cli([...edit, '--mode', 'auto'], token)
    const number = await cli([...edit, '--mode', '30'], token)

    assertEquals(
      [member.code, string.code, text.code, number.code],
      [0, 0, 0, 0],
      `${member.stderr}${string.stderr}${text.stderr}${number.stderr}`,
    )
    assertEquals(receivedBodies.map(({ text }) => JSON.parse(text)), [
      { value: { cf: true, enabled: true, hostnames: ['a.com'] } },
      { value: 'on' },
      { mode: 'auto' },
      { mode: 30 },
    ])
    assertEquals([missing.code, both.code, kept.code], [2, 2, 2])
    // cf's words: yargs for an option that `.implies` others.
    assertStringIncludes(missing.stderr, 'Implications failed:\n value-cf -> value-enabled\n value-cf -> value-hostnames')
    assertStringIncludes(both.stderr, 'cannot be used with')
    assertStringIncludes(kept.stderr, "unknown option '--value'")
    assertEquals(received.length, 4)
  },
})

Deno.test({
  ...withServer,
  name: "a union body's options build one member, and the options of two members conflict (spec R17a)",
  fn: async () => {
    received.length = 0
    receivedBodies.length = 0

    const create = ['hyperdrive', 'create', 'acc', '--name', 'h1', '--base-url', baseUrl]
    const integration = await cli([...create, '--integration-provider', 'planetscale', '--integration-database-name', 'db'], token)
    // The trap: these options were one `--integration` that took JSON, so none of these existed.
    const missing = await cli([...create, '--integration-provider', 'planetscale'], token)
    const both = await cli([...create, '--integration-provider', 'planetscale', '--origin-host', 'db.example.com'], token)

    assertEquals(integration.code, 0, integration.stderr)
    assertEquals(receivedBodies.map(({ text }) => JSON.parse(text)), [
      { name: 'h1', integration: { provider: 'planetscale', database_name: 'db' } },
    ])
    assertEquals([missing.code, both.code], [2, 2])
    assertStringIncludes(missing.stderr, 'Implications failed:\n integration-provider -> integration-database-name')
    assertStringIncludes(both.stderr, 'cannot be used with')
    assertEquals(received.length, 1)
  },
})

Deno.test({
  ...withServer,
  name: 'an array-of-objects option sends its JSON as the body property',
  fn: async () => {
    receivedBodies.length = 0

    const batch = await cli(
      ['d1', 'raw', 'db1', '--account-id', 'acc', '--batch', '[{"sql":"select 1"},{"sql":"select 2"}]', '--base-url', baseUrl],
      token,
    )

    assertEquals(batch.code, 0, batch.stderr)
    assertEquals(JSON.parse(receivedBodies[0]?.text ?? ''), { batch: [{ sql: 'select 1' }, { sql: 'select 2' }] })
  },
})

Deno.test({
  ...withServer,
  name:
    'with no terminal and no --force, a command that asks first refuses: exit code 4, and nothing is sent (spec R22)',
  fn: async () => {
    received.length = 0

    // The test runs the CLI with stdin closed, so there is no terminal to ask on.
    const refused = await cli(['d1', 'delete', 'db1', '--account-id', 'acc', '--base-url', baseUrl], token)

    assertEquals(refused.code, 4, refused.stderr)
    assertStringIncludes(refused.stderr, 'This deletes the database.')
    assertStringIncludes(refused.stderr, `DELETE ${baseUrl}/accounts/acc/d1/database/db1`)
    assertStringIncludes(refused.stderr, 'Give --force to send it.')
    assertEquals(refused.stdout, '')
    assertEquals(received, [])
  },
})

Deno.test({
  ...withServer,
  name: '--force and -f send the request without a question (spec R22)',
  fn: async () => {
    received.length = 0

    const long = await cli(['d1', 'delete', 'db1', '--account-id', 'acc', '--force', '--base-url', baseUrl], token)
    const short = await cli(['d1', 'delete', 'db1', '--account-id', 'acc', '-f', '--base-url', baseUrl], token)

    assertEquals([long.code, short.code], [0, 0], `${long.stderr}${short.stderr}`)
    assertEquals(long.stdout, '{"deleted":"db1"}\n')
    assertEquals(received.map(({ method }) => method), ['DELETE', 'DELETE'])
  },
})

Deno.test({
  ...withServer,
  name: '--dry-run on a command that asks first prints the request, and does not ask (spec R24)',
  fn: async () => {
    received.length = 0

    const dryRun = await cli(['d1', 'delete', 'db1', '--account-id', 'acc', '--dry-run', '--base-url', baseUrl], token)

    assertEquals(dryRun.code, 0, dryRun.stderr)
    assertEquals(JSON.parse(dryRun.stdout).method, 'DELETE')
    assertEquals(dryRun.stderr.includes('Send this request?'), false)
    assertEquals(received, [])
  },
})

Deno.test('no response is a network error: exit code 3 (spec R35)', async () => {
  // Nothing listens on port 9 on the loopback address.
  const unreachable = await cli(['d1', 'list', '--account-id', 'acc', '--base-url', 'http://127.0.0.1:9/client/v4'], token)

  assertEquals(unreachable.code, 3, unreachable.stderr)
  assertStringIncludes(unreachable.stderr, 'No response from GET')
})

Deno.test({
  ...withServer,
  name: 'clean up the temporary project and the mock API',
  fn: async () => {
    await server.shutdown()
    await Deno.remove(project, { recursive: true })
  },
})
