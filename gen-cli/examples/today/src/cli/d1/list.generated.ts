import { Command, Option } from 'commander'
import { parseInteger } from '@/cli/lib/parse.ts'
import { z } from 'zod'
import { exitOnCommanderError } from '@/cli/lib/exit.ts'
import { printSchema } from '@/cli/lib/schema.ts'
import { run } from '@/cli/lib/run.ts'
import { api } from '@/cli/api.generated.ts'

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
      'command': 'd1 list',
      'method': 'GET',
      'path': '/accounts/{account_id}/d1/database',
      'positionals': [],
      'options': [
        { 'name': 'account-id', 'in': 'path', 'wire': 'account_id', 'required': true, 'kind': 'string' },
        { 'name': 'name', 'in': 'query', 'wire': 'name', 'required': false, 'kind': 'string' },
        { 'name': 'page', 'in': 'query', 'wire': 'page', 'required': false, 'kind': 'integer' },
        { 'name': 'order', 'in': 'query', 'wire': 'order', 'required': false, 'kind': 'enum' },
      ],
      'body': null,
      'confirm': null,
      'availability': 'beta',
    }))
  .addHelpText('after', 'Runs: GET /accounts/{account_id}/d1/database')
  .addHelpText('after', 'To see the request, run: fixture-api d1 list --schema')
  .action(function () {
    return run(this, api, {
      'command': 'd1 list',
      'method': 'GET',
      'path': '/accounts/{account_id}/d1/database',
      'positionals': [],
      'options': [
        { 'attribute': 'accountId', 'wire': 'account_id', 'path': ['account_id'], 'cli': 'account-id' },
        { 'attribute': 'name', 'wire': 'name', 'path': ['name'], 'cli': 'name' },
        { 'attribute': 'page', 'wire': 'page', 'path': ['page'], 'cli': 'page' },
        { 'attribute': 'order', 'wire': 'order', 'path': ['order'], 'cli': 'order' },
      ],
      'query': [{ 'name': 'name', 'explode': true }, { 'name': 'page', 'explode': true }, {
        'name': 'order',
        'explode': true,
      }],
      'headers': [],
      'security': [['bearerAuth']],
      'sensitive': [],
      'body': null,
      'confirm': null,
      'text': false,
    }, { params: D1ListCommandParams })
  })
