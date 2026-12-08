import { Argument, Command, Option } from 'commander'
import { z } from 'zod'
import { newDatabase } from '@/types/NewDatabase.generated.ts'
import { exitOnCommanderError } from '@/cli/lib/exit.ts'
import { printSchema } from '@/cli/lib/schema.ts'
import { run } from '@/cli/lib/run.ts'
import { api } from '@/cli/api.generated.ts'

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
      'command': 'd1 create',
      'method': 'POST',
      'path': '/accounts/{account_id}/d1/database',
      'positionals': [{ 'name': 'account-id', 'in': 'path', 'wire': 'account_id', 'required': true, 'kind': 'string' }],
      'options': [
        { 'name': 'name', 'in': 'body', 'wire': 'name', 'required': true, 'kind': 'string' },
        {
          'name': 'primary-location-hint',
          'in': 'body',
          'wire': 'primary_location_hint',
          'required': false,
          'kind': 'enum',
        },
        { 'name': 'token', 'in': 'body', 'wire': 'token', 'required': false, 'kind': 'string' },
        { 'name': 'force-body', 'in': 'body', 'wire': 'force', 'required': false, 'kind': 'boolean' },
      ],
      'body': { 'mediaTypes': ['application/json'], 'required': true },
      'confirm': null,
      'availability': null,
    }))
  .addHelpText('after', 'Runs: POST /accounts/{account_id}/d1/database')
  .addHelpText('after', 'To see the request, run: fixture-api d1 create --schema')
  .action(function () {
    return run(this, api, {
      'command': 'd1 create',
      'method': 'POST',
      'path': '/accounts/{account_id}/d1/database',
      'positionals': [{ 'wire': 'account_id', 'cli': 'account-id' }],
      'options': [],
      'query': [],
      'headers': [],
      'security': [['bearerAuth']],
      'sensitive': ['token'],
      'body': {
        'mediaTypes': [{ 'mediaType': 'application/json', 'kind': 'json' }],
        'defaultMediaType': 'application/json',
        'required': true,
        'fields': [
          {
            'attribute': 'name',
            'wire': 'name',
            'path': ['name'],
            'cli': 'name',
            'required': true,
            'prompt': { 'kind': 'text', 'question': 'The name.' },
          },
          {
            'attribute': 'primaryLocationHint',
            'wire': 'primary_location_hint',
            'path': ['primary_location_hint'],
            'cli': 'primary-location-hint',
          },
          { 'attribute': 'token', 'wire': 'token', 'path': ['token'], 'cli': 'token' },
          { 'attribute': 'forceBody', 'wire': 'force', 'path': ['force'], 'cli': 'force-body' },
        ],
        'files': [],
        'parts': null,
      },
      'confirm': null,
      'text': false,
    }, { params: D1CreateCommandParams, body: newDatabase })
  })
