// Written by hand: what `d1 create` is to be when the generator writes the action as code.
// An object body. Today's output for the same operation is in `examples/today`.
import { Argument, Command, Option } from 'commander'
import process from 'node:process'
import { z } from 'zod'
import { api } from '@/cli/api.generated.ts'
import { askedField, askText, bodyOption, buildBody, requiredField, sensitiveField } from '@/cli/lib/body.ts'
import { exitOnCommanderError } from '@/cli/lib/exit.ts'
import { printDryRun, printResponse } from '@/cli/lib/output.ts'
import { withProgress } from '@/cli/lib/progress.ts'
import { buildRequest, segment, sendRequest, withBody } from '@/cli/lib/request.ts'
import { runAction } from '@/cli/lib/run.ts'
import { printSchema } from '@/cli/lib/schema.ts'
import { checkArgs } from '@/cli/lib/values.ts'
import { newDatabase } from '@/types/NewDatabase.generated.ts'

export const D1CreateCommandParams = z.object({ account_id: z.string() })

export const d1CreateCommand = new Command('create')
  .description('Create D1 Database')
  .exitOverride(exitOnCommanderError)
  .addArgument(new Argument('<account-id>', ''))
  .addOption(new Option('--name <value>', 'The name. (required in the body)'))
  .addOption(new Option('--primary-location-hint <value>', '').choices(['weur', 'enam']))
  .addOption(new Option('--token <value>', 'A secret.'))
  .addOption(new Option('--force-body', 'Replace a database of the same name.'))
  .option(
    '--body <value>',
    'The whole body as JSON: inline, @file, or - for stdin. The body options are left out when it is given.',
  )
  .option('--dry-run', 'Print the request and send nothing.')
  .option('--schema', 'Print the request this command sends, and exit.')
  .on('option:schema', () =>
    printSchema({
      command: 'd1 create',
      method: 'POST',
      path: '/accounts/{account_id}/d1/database',
      positionals: [{ name: 'account-id', in: 'path', wire: 'account_id', required: true, kind: 'string' }],
      options: [
        { name: 'name', in: 'body', wire: 'name', required: true, kind: 'string' },
        { name: 'primary-location-hint', in: 'body', wire: 'primary_location_hint', required: false, kind: 'enum' },
        { name: 'token', in: 'body', wire: 'token', required: false, kind: 'string' },
        { name: 'force-body', in: 'body', wire: 'force', required: false, kind: 'boolean' },
      ],
      body: { mediaTypes: ['application/json'], required: true },
      confirm: null,
      availability: null,
    }))
  .addHelpText('after', 'Runs: POST /accounts/{account_id}/d1/database')
  .addHelpText('after', 'To see the request, run: fixture-api d1 create --schema')
  .action(function (accountId: unknown) {
    return runAction(async () => {
      const options = this.opts()
      const client = { api, baseUrl: this.optsWithGlobals().baseUrl }
      const args = checkArgs({
        schema: D1CreateCommandParams,
        values: { account_id: accountId },
        names: { account_id: '<account-id>' },
      })
      const body = await buildBody({
        mediaTypes: [{ mediaType: 'application/json', kind: 'json' }],
        defaultMediaType: 'application/json',
        required: true,
        source: options.body,
        fields: {
          name: askedField(requiredField(bodyOption('name', options.name)), askText('The name.')),
          primary_location_hint: bodyOption('primary-location-hint', options.primaryLocationHint),
          token: sensitiveField(bodyOption('token', options.token)),
          force: bodyOption('force-body', options.forceBody),
        },
        schema: newDatabase,
        dryRun: options.dryRun === true,
      })
      const request = withBody(
        buildRequest(client, {
          method: 'POST',
          path: `/accounts/${segment('account_id', args.account_id)}/d1/database`,
          security: [[api.auth.bearerAuth]],
        }),
        body,
      )

      if (options.dryRun === true) {
        printDryRun(request)
      }

      const response = await withProgress('POST /accounts/{account_id}/d1/database', () => sendRequest(request))

      process.exitCode = await printResponse(response)
    })
  })
