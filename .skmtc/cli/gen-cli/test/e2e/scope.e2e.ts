/**
 * End to end: a scope parameter (spec R8a), as cf fills
 * `{account_or_zone}/{account_or_zone_id}`. Needs to spawn `deno`:
 * `deno task test:e2e`.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import type { OpenAPIV3 } from 'openapi-types'
import { run } from '../run.ts'
import { assertNoResultErrors } from '../support.ts'
import { writeProject } from './project.ts'

const pathParameter = (name: string): OpenAPIV3.ParameterObject => ({
  name,
  in: 'path',
  required: true,
  schema: { type: 'string' },
})

const ok: OpenAPIV3.ResponsesObject = { '200': { description: 'OK' } }

const scopeDocument: OpenAPIV3.Document = {
  openapi: '3.0.3',
  info: { title: 'Scope API', version: '1.0.0' },
  servers: [{ url: 'https://api.example.com/client/v4' }],
  paths: {
    '/{account_or_zone}/{account_or_zone_id}/rulesets/{ruleset_id}': {
      get: {
        summary: 'Get a ruleset',
        parameters: ['account_or_zone', 'account_or_zone_id', 'ruleset_id'].map(pathParameter),
        responses: ok,
      },
    },
    '/zones/{zone_id}/dns_records': {
      get: { summary: 'List DNS records', parameters: [pathParameter('zone_id')], responses: ok },
    },
    // Cloudflare's audit logs: an account path, and a `zone_id` filter in the query.
    '/accounts/{account_id}/logs/audit': {
      get: {
        summary: 'List audit logs',
        parameters: [pathParameter('account_id'), { name: 'zone_id', in: 'query', schema: { type: 'string' } }],
        responses: ok,
      },
    },
  },
}

const generated = run({
  document: scopeDocument,
  enrichments: {
    _generator: {
      contextParameters: {
        account_id: { option: 'account', env: 'SCOPE_ACCOUNT_ID' },
        zone_id: { option: 'zone', env: 'SCOPE_ZONE_ID' },
      },
      scopeParameters: {
        account_or_zone: {
          id: 'account_or_zone_id',
          scopes: [{ value: 'accounts', context: 'account_id' }, { value: 'zones', context: 'zone_id' }],
        },
      },
    },
  },
})
const { deno, project } = await writeProject(generated.artifacts, 'gen-cli-scope-')

/** One run of the CLI with only `env` set, so that the test's own environment does not leak in. */
const cli = async (args: string[], env: Record<string, string> = {}) => {
  const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
    args: ['run', '--quiet', '--allow-read', '--allow-env', '--allow-net', 'bin.ts', ...args],
    cwd: project,
    stdin: 'null',
    clearEnv: true,
    env: { ...env, PATH: Deno.env.get('PATH') ?? '', HOME: Deno.env.get('HOME') ?? '' },
  }).output()

  return { code, stdout: new TextDecoder().decode(stdout), stderr: new TextDecoder().decode(stderr) }
}

Deno.test('the CLI with a scope parameter type-checks', async () => {
  assertNoResultErrors(generated.manifest)

  const check = await deno(['check', '--quiet', 'bin.ts'])

  assertEquals(check.stderr, '')
  assertEquals(check.code, 0)
})

Deno.test('a scope pair is no positional or option, and help says how the scope is chosen', async () => {
  const help = await cli(['rulesets', 'get', '--help'])

  assertEquals(help.code, 0, help.stderr)
  // The subject is the last path parameter the program does not fill: not `<account-or-zone-id>`.
  assertStringIncludes(help.stdout, 'Usage: scope-api rulesets get [options] <ruleset-id>')
  assertEquals(help.stdout.includes('--account-or-zone'), false)
  assertStringIncludes(
    help.stdout,
    'Runs against accounts: --account, else SCOPE_ACCOUNT_ID. Give --zone to run against zones instead. SCOPE_ZONE_ID is not read.',
  )
})

Deno.test('the default scope takes its context value from the option, else the environment variable', async () => {
  const fromEnv = await cli(['rulesets', 'get', 'r1', '--dry-run'], { SCOPE_ACCOUNT_ID: 'acc' })

  assertEquals(fromEnv.code, 0, fromEnv.stderr)
  assertEquals(JSON.parse(fromEnv.stdout).url, 'https://api.example.com/client/v4/accounts/acc/rulesets/r1')

  const fromOption = await cli(['--account', 'acc2', 'rulesets', 'get', 'r1', '--dry-run'], { SCOPE_ACCOUNT_ID: 'acc' })

  assertEquals(JSON.parse(fromOption.stdout).url, 'https://api.example.com/client/v4/accounts/acc2/rulesets/r1')
})

Deno.test('another scope is chosen only by its option on the command line, not by its environment variable', async () => {
  const zone = await cli(['--zone', 'z1', 'rulesets', 'get', 'r1', '--dry-run'], { SCOPE_ACCOUNT_ID: 'acc' })

  assertEquals(zone.code, 0, zone.stderr)
  assertEquals(JSON.parse(zone.stdout).url, 'https://api.example.com/client/v4/zones/z1/rulesets/r1')

  // The trap: SCOPE_ZONE_ID is set for the zone commands, so reading it here would move every
  // account-or-zone command to the zone.
  const zoneEnv = await cli(['rulesets', 'get', 'r1', '--dry-run'], { SCOPE_ACCOUNT_ID: 'acc', SCOPE_ZONE_ID: 'z1' })

  assertEquals(JSON.parse(zoneEnv.stdout).url, 'https://api.example.com/client/v4/accounts/acc/rulesets/r1')

  // The zone commands still read it.
  const dns = await cli(['zones', 'dns-records', 'list', '--dry-run'], { SCOPE_ZONE_ID: 'z1' })

  assertEquals(dns.code, 0, dns.stderr)
  assertEquals(JSON.parse(dns.stdout).url, 'https://api.example.com/client/v4/zones/z1/dns_records')
})

Deno.test("without the default scope's value, the command names its option and variable", async () => {
  const missing = await cli(['rulesets', 'get', 'r1', '--dry-run'], { SCOPE_ZONE_ID: 'z1' })

  assertEquals(missing.code, 2)
  assertEquals(missing.stderr, 'Set --account, or SCOPE_ACCOUNT_ID.\n')
})

Deno.test('a context parameter fills the path only: a query zone_id is an option, not the zone variable (spec R8)', async () => {
  // The trap: SCOPE_ZONE_ID is set for the zone commands, so reading it here would filter the account's logs.
  const fromEnv = await cli(['accounts', 'logs', 'audit', 'list', '--dry-run'], {
    SCOPE_ACCOUNT_ID: 'acc',
    SCOPE_ZONE_ID: 'z1',
  })

  assertEquals(fromEnv.code, 0, fromEnv.stderr)
  assertEquals(JSON.parse(fromEnv.stdout).url, 'https://api.example.com/client/v4/accounts/acc/logs/audit')

  const fromOption = await cli(['accounts', 'logs', 'audit', 'list', '--zone-id', 'z2', '--dry-run'], {
    SCOPE_ACCOUNT_ID: 'acc',
  })

  assertEquals(
    JSON.parse(fromOption.stdout).url,
    'https://api.example.com/client/v4/accounts/acc/logs/audit?zone_id=z2',
  )
})
