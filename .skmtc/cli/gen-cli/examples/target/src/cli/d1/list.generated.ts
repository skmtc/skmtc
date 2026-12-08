// Written by hand: what `d1 list` is to be when the generator writes the action as code,
// and the request comes from the SDK. No body.
// Today's output for the same operation is in `examples/today`.
import { Command, Option } from 'commander'
import process from 'node:process'
import { z } from 'zod'
import { exitOnCommanderError } from '@/cli/lib/exit.ts'
import { printDryRun, printResponse } from '@/cli/lib/output.ts'
import { parseInteger } from '@/cli/lib/parse.ts'
import { withProgress } from '@/cli/lib/progress.ts'
import { runAction } from '@/cli/lib/run.ts'
import { printSchema } from '@/cli/lib/schema.ts'
import { checkArgs } from '@/cli/lib/values.ts'
import { api } from '@/sdk/api.generated.ts'
import { getApiAccountsAccountIdD1DatabaseRequest } from '@/sdk/getApiAccountsAccountIdD1Database.generated.ts'
import { buildRequest, sendRequest } from '@/sdk/lib/request.ts'

export const D1ListCommandParams = z.object({
  account_id: z.string(),
  name: z.string().optional(),
  page: z.number().int().gte(1).optional(),
  order: z.enum(['asc', 'desc']).optional(),
  Authorization: z.string().optional(),
})

export const d1ListCommand = new Command('list')
  .summary('[beta] List D1 Databases')
  .description('List D1 Databases')
  .exitOverride(exitOnCommanderError)
  .addOption(new Option('--account-id <value>', '').makeOptionMandatory())
  .addOption(new Option('--name <value>', 'A database name to search for.'))
  .addOption(new Option('--page <value>', 'Page number. (default: 1)').argParser(parseInteger))
  .addOption(new Option('--order <value>', 'Sort order.').choices(['asc', 'desc']))
  .option('--dry-run', 'Print the request and send nothing.')
  .option('--schema', 'Print the request this command sends, and exit.')
  .on('option:schema', () =>
    printSchema({
      command: 'd1 list',
      method: 'GET',
      path: '/accounts/{account_id}/d1/database',
      positionals: [],
      options: [
        { name: 'account-id', in: 'path', wire: 'account_id', required: true, kind: 'string' },
        { name: 'name', in: 'query', wire: 'name', required: false, kind: 'string' },
        { name: 'page', in: 'query', wire: 'page', required: false, kind: 'integer' },
        { name: 'order', in: 'query', wire: 'order', required: false, kind: 'enum' },
      ],
      body: null,
      confirm: null,
      availability: 'beta',
    }))
  .addHelpText('after', 'Runs: GET /accounts/{account_id}/d1/database')
  .addHelpText('after', 'To see the request, run: fixture-api d1 list --schema')
  .action(function () {
    return runAction(async () => {
      const options = this.opts()
      const client = { api, baseUrl: this.optsWithGlobals().baseUrl }
      const args = checkArgs({
        schema: D1ListCommandParams,
        values: { account_id: options.accountId, name: options.name, page: options.page, order: options.order },
        names: { account_id: '--account-id', name: '--name', page: '--page', order: '--order' },
      })
      const request = buildRequest(
        client,
        getApiAccountsAccountIdD1DatabaseRequest({
          path: { account_id: args.account_id },
          query: { name: args.name, page: args.page, order: args.order },
        }),
      )

      if (options.dryRun === true) {
        printDryRun({ request })
      }

      const response = await withProgress('GET /accounts/{account_id}/d1/database', () => sendRequest(request))

      process.exitCode = await printResponse(response)
    })
  })
