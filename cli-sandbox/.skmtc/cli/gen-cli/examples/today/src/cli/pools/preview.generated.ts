import { Argument, Command, Option } from 'commander'
import { parseNumber } from '@/cli/lib/parse.ts'
import { z } from 'zod'
import { exitOnCommanderError } from '@/cli/lib/exit.ts'
import { printSchema } from '@/cli/lib/schema.ts'
import { run } from '@/cli/lib/run.ts'
import { api } from '@/cli/api.generated.ts'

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
      'command': 'pools preview',
      'method': 'POST',
      'path': '/accounts/{account_id}/pools/preview',
      'positionals': [{ 'name': 'account-id', 'in': 'path', 'wire': 'account_id', 'required': true, 'kind': 'string' }],
      'options': [
        { 'name': 'name', 'in': 'body', 'wire': 'name', 'required': false, 'kind': 'string' },
        { 'name': 'location-lat', 'in': 'body', 'wire': 'location.lat', 'required': false, 'kind': 'number' },
        { 'name': 'location-long', 'in': 'body', 'wire': 'location.long', 'required': false, 'kind': 'number' },
        { 'name': 'batch', 'in': 'body', 'wire': 'batch', 'required': false, 'kind': 'string' },
      ],
      'body': { 'mediaTypes': ['application/json'], 'required': false },
      'confirm': null,
      'availability': null,
    }))
  .addHelpText('after', 'Runs: POST /accounts/{account_id}/pools/preview')
  .addHelpText('after', 'To see the request, run: fixture-api pools preview --schema')
  .action(function () {
    return run(this, api, {
      'command': 'pools preview',
      'method': 'POST',
      'path': '/accounts/{account_id}/pools/preview',
      'positionals': [{ 'wire': 'account_id', 'cli': 'account-id' }],
      'options': [],
      'query': [],
      'headers': [],
      'security': [['bearerAuth']],
      'sensitive': [],
      'body': {
        'mediaTypes': [{ 'mediaType': 'application/json', 'kind': 'json' }],
        'defaultMediaType': 'application/json',
        'required': false,
        'fields': [{ 'attribute': 'name', 'wire': 'name', 'path': ['name'], 'cli': 'name' }, {
          'attribute': 'locationLat',
          'wire': 'location.lat',
          'path': ['location', 'lat'],
          'cli': 'location-lat',
          'group': 'location',
          'implies': ['name'],
        }, {
          'attribute': 'locationLong',
          'wire': 'location.long',
          'path': ['location', 'long'],
          'cli': 'location-long',
          'group': 'location',
          'implies': ['name'],
        }, { 'attribute': 'batch', 'wire': 'batch', 'path': ['batch'], 'cli': 'batch' }],
        'files': [],
        'parts': null,
      },
      'confirm': null,
      'text': false,
    }, { params: PoolsPreviewCommandParams, body: PoolsPreviewCommandBody })
  })
