/**
 * M2: each command's action checks its values, gets its request from the SDK
 * (`@skmtc/gen-sdk`) and sends it (spec R8, R23, R26 to R30, R35). The base
 * URL and the credentials are the SDK's.
 */
import { assertEquals, assertStringIncludes } from '@std/assert'
import { forgeDocument } from './settingsFixtures.ts'
import { run } from './run.ts'
import { toDocumentObject, toFormatted } from './support.ts'

const forge = run({
  document: forgeDocument,
  enrichments: {
    _generator: { contextParameters: { account_id: { option: 'account', env: 'FIXTURE_API_ACCOUNT_ID' } } },
  },
})

Deno.test('the request and the credentials are the SDK\'s: a command imports them, and writes no api file', () => {
  const list = forge.artifacts['src/cli/d1/list.generated.ts']

  assertStringIncludes(
    list,
    `import {getApiAccountsAccountIdD1DatabaseRequest} from '@/sdk/getApiAccountsAccountIdD1Database.generated.ts'`,
  )
  assertStringIncludes(list, `import {api} from '@/sdk/api.generated.ts'`)
  assertStringIncludes(list, `import {buildRequest, sendRequest} from '@/sdk/lib/request.ts'`)
  assertEquals(forge.artifacts['src/cli/api.generated.ts'], undefined)
  assertStringIncludes(forge.artifacts['src/sdk/api.generated.ts'], '"env": "FIXTURE_API_TOKEN"')
})

Deno.test('a command ends in an action that checks its values, gets the request from the SDK, and sends it', async () => {
  const list = forge.artifacts['src/cli/d1/list.generated.ts']

  assertEquals(
    // `command` makes the chain's last call an expression that the formatter reads.
    await toFormatted(`command${list.slice(list.indexOf('.action('))}`),
    await toFormatted(`command.action(function () {
    return runAction(async () => {
      const options = this.opts()
      const globals = this.optsWithGlobals()
      const client = {api, baseUrl: globals.baseUrl}

      const args = checkArgs({schema: D1ListCommandParams, values: {name: options.name, page: options.page, order: options.order, account_id: contextValue({given: globals.account, env: 'FIXTURE_API_ACCOUNT_ID', option: 'account'})}, names: {name: '--name', page: '--page', order: '--order', account_id: '--account'}})

      const request = buildRequest(client, getApiAccountsAccountIdD1DatabaseRequest({path: {account_id: args.account_id}, query: {name: args.name, page: args.page, order: args.order}}))

      if (options.dryRun === true) {
        printDryRun({request})
      }

      const response = await withProgress('GET /accounts/{account_id}/d1/database', () => sendRequest(request))

      process.exitCode = await printResponse(response)
    })
  });`),
  )
  assertStringIncludes(list, `import {runAction} from '@/cli/lib/run.ts'`)
  assertStringIncludes(list, '.exitOverride(exitOnCommanderError)')
})

Deno.test('an option takes the attribute name commander gives its value', () => {
  const restore = forge.artifacts['src/cli/d1/time-travel/restore.generated.ts']

  // The trap: `--force-query` is `forceQuery` to commander, not `force-query`.
  assertStringIncludes(restore, `force: options.forceQuery, 'cf-version': options.cfVersion`)
  // A problem with the value names the option, not the parameter.
  assertStringIncludes(restore, `force: '--force-query', 'cf-version': '--cf-version'`)
  // The SDK takes the checked values by location.
  assertStringIncludes(
    restore,
    `query: {bookmark: args.bookmark, force: args.force}, headers: {'cf-version': args['cf-version']}}))`,
  )
})

Deno.test('an operation with no parameters and no body calls the request function with no argument', () => {
  const open = run({
    document: toDocumentObject({
      ...forgeDocument,
      paths: {
        '/ping': {
          get: {
            'x-forge-group-name': 'd1',
            'x-forge-method-name': 'ping',
            security: [],
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    }, 'open'),
  })
  const ping = open.artifacts['src/cli/d1/ping.generated.ts']

  assertStringIncludes(ping, 'const request = buildRequest(client, getApiPingRequest())')
  // Nothing to check.
  assertEquals(ping.includes('checkArgs'), false)
  // `security: []` sends no credentials, whatever the document says. The SDK's request holds it.
  assertStringIncludes(open.artifacts['src/sdk/getApiPing.generated.ts'], 'security: [],')
})

Deno.test('the program has a global --base-url, and every command and group overrides the exit code', () => {
  assertStringIncludes(forge.artifacts['src/cli/index.generated.ts'], `.option('--base-url <value>'`)

  for (const [path, content] of Object.entries(forge.artifacts)) {
    if (path.startsWith('src/cli/')) {
      assertStringIncludes(content, '.exitOverride(exitOnCommanderError)', path)
    }
  }
})
