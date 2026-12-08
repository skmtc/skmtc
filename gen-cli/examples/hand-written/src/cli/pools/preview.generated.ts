// Written by hand: what `pools preview` is to be when the generator writes the action as code.
// A union body: a pool with a name and an optional location, or a batch.
// Today's output for the same operation is in `examples/today`.
import { Argument, Command, Option } from 'commander'
import process from 'node:process'
import { z } from 'zod'
import { api } from '@/cli/api.generated.ts'
import { bodyGroup, bodyOption, buildBody, implyingField } from '@/cli/lib/body.ts'
import { exitOnCommanderError } from '@/cli/lib/exit.ts'
import { printDryRun, printResponse } from '@/cli/lib/output.ts'
import { parseNumber } from '@/cli/lib/parse.ts'
import { withProgress } from '@/cli/lib/progress.ts'
import { buildRequest, segment, sendRequest, withBody } from '@/cli/lib/request.ts'
import { runAction } from '@/cli/lib/run.ts'
import { printSchema } from '@/cli/lib/schema.ts'
import { checkArgs } from '@/cli/lib/values.ts'

export const PoolsPreviewCommandParams = z.object({ account_id: z.string() })

export const PoolsPreviewCommandBody = z.union([
  z.object({
    name: z.string(),
    location: z.object({ lat: z.number().optional(), long: z.number().optional() }).optional(),
  }),
  z.object({ batch: z.string() }),
])

export const poolsPreviewCommand = new Command('preview')
  .description('Preview Pool')
  .exitOverride(exitOnCommanderError)
  .addArgument(new Argument('<account-id>', ''))
  // The `.conflicts(...)` calls here, and `implyingField` in the action, are cf's
  // rules for a union body. They go if those rules are no longer a requirement.
  .addOption(new Option('--name <value>', '').conflicts(['batch']))
  .addOption(new Option('--location-lat <value>', '').argParser(parseNumber).conflicts(['batch']))
  .addOption(new Option('--location-long <value>', '').argParser(parseNumber).conflicts(['batch']))
  .addOption(new Option('--batch <value>', '').conflicts(['name', 'locationLat', 'locationLong']))
  .option(
    '--body <value>',
    'The whole body as JSON: inline, @file, or - for stdin. The body options are left out when it is given.',
  )
  .option('--dry-run', 'Print the request and send nothing.')
  .option('--schema', 'Print the request this command sends, and exit.')
  .on('option:schema', () =>
    printSchema({
      command: 'pools preview',
      method: 'POST',
      path: '/accounts/{account_id}/pools/preview',
      positionals: [{ name: 'account-id', in: 'path', wire: 'account_id', required: true, kind: 'string' }],
      options: [
        { name: 'name', in: 'body', wire: 'name', required: false, kind: 'string' },
        { name: 'location-lat', in: 'body', wire: 'location.lat', required: false, kind: 'number' },
        { name: 'location-long', in: 'body', wire: 'location.long', required: false, kind: 'number' },
        { name: 'batch', in: 'body', wire: 'batch', required: false, kind: 'string' },
      ],
      body: { mediaTypes: ['application/json'], required: false },
      confirm: null,
      availability: null,
    }))
  .addHelpText('after', 'Runs: POST /accounts/{account_id}/pools/preview')
  .addHelpText('after', 'To see the request, run: fixture-api pools preview --schema')
  .action(function (accountId: unknown) {
    return runAction(async () => {
      const options = this.opts()
      const client = { api, baseUrl: this.optsWithGlobals().baseUrl }
      const args = checkArgs({
        schema: PoolsPreviewCommandParams,
        values: { account_id: accountId },
        names: { account_id: '<account-id>' },
      })
      const body = await buildBody({
        mediaTypes: [{ mediaType: 'application/json', kind: 'json' }],
        defaultMediaType: 'application/json',
        required: false,
        source: options.body,
        fields: {
          name: bodyOption('name', options.name),
          location: bodyGroup('location', {
            lat: implyingField(bodyOption('location-lat', options.locationLat), ['name']),
            long: implyingField(bodyOption('location-long', options.locationLong), ['name']),
          }),
          batch: bodyOption('batch', options.batch),
        },
        schema: PoolsPreviewCommandBody,
        dryRun: options.dryRun === true,
      })
      const request = withBody(
        buildRequest(client, {
          method: 'POST',
          path: `/accounts/${segment('account_id', args.account_id)}/pools/preview`,
          security: [[api.auth.bearerAuth]],
        }),
        body,
      )

      if (options.dryRun === true) {
        printDryRun(request)
      }

      const response = await withProgress('POST /accounts/{account_id}/pools/preview', () => sendRequest(request))

      process.exitCode = await printResponse(response)
    })
  })
