/**
 * M3: a request body becomes `--body`, field options for its properties
 * (nested objects flattened), and `--content-type` when it has more than one
 * media type (spec R16 to R20).
 */
import { assertEquals, assertObjectMatch, assertStringIncludes } from '@std/assert'
import { bodyDocument } from './bodyFixtures.ts'
import { id, run } from './run.ts'
import { toDocumentObject, toResultTypes } from './support.ts'

const contextParameters = { account_id: { option: 'account', env: 'FIXTURE_API_ACCOUNT_ID' } }

const bodies = run({ document: bodyDocument, enrichments: { _generator: { contextParameters } } })

const enriched = run({
  document: bodyDocument,
  enrichments: {
    _generator: { contextParameters },
    '/accounts/{account_id}/d1/database': {
      post: {
        main: {
          properties: {
            name: { name: 'database-name', short: 'n', description: 'The new name.' },
            primary_location_hint: { hidden: true },
            force: { required: true, sensitive: true },
            token: { fromFile: 'binary' },
          },
        },
      },
    },
  },
})

const jsonHelp =
  `.option('--body <value>', "The whole body as JSON: inline, @file, or - for stdin. The body options are left out when it is given.")`

Deno.test('each top-level property of a JSON body is a field option, and readOnly properties are not', () => {
  const create = bodies.artifacts['src/cli/d1/create.generated.ts']

  assertStringIncludes(create, `.addOption(new Option('--name <value>', "The name. (required in the body)"))`)
  assertStringIncludes(create, `.addOption(new Option('--primary-location-hint <value>', "").choices(["weur","enam"]))`)
  assertStringIncludes(create, `.addOption(new Option('--token <value>', "A secret."))`)
  assertStringIncludes(create, jsonHelp)
  // `uuid` is readOnly: the API sets it, so the CLI does not send it (spec R17).
  assertEquals(create.includes('--uuid'), false)
  // The trap: a required property is not mandatory, because --body can carry it.
  assertEquals(create.includes('makeOptionMandatory'), false)
})

Deno.test('a property whose name is taken gets the -body suffix, and x-forge-sensitive masks it', () => {
  const create = bodies.artifacts['src/cli/d1/create.generated.ts']

  // `force` is a built-in option name (spec R15).
  assertStringIncludes(create, `.addOption(new Option('--force-body', "Replace a database of the same name."))`)
  assertStringIncludes(
    create,
    `fields: {name: askedField(requiredField(bodyOption('name', options.name)), askText('The name.')), primary_location_hint: bodyOption('primary-location-hint', options.primaryLocationHint), token: bodyOption('token', options.token), force: bodyOption('force-body', options.forceBody)}`,
  )
  assertStringIncludes(create, `printDryRun({request, sensitiveBodyPaths: [["token"]]})`)
})

Deno.test('the property override renames, hides, requires and masks a field option (spec R0, R17)', () => {
  const create = enriched.artifacts['src/cli/d1/create.generated.ts']

  assertStringIncludes(
    create,
    `.addOption(new Option('-n, --database-name <value>', "The new name. (required in the body)"))`,
  )
  assertStringIncludes(
    create,
    `name: askedField(requiredField(bodyOption('database-name', options.databaseName)), askText('The new name.'))`,
  )
  assertStringIncludes(
    create,
    `.addOption(new Option('--primary-location-hint <value>', "").choices(["weur","enam"]).hideHelp())`,
  )
  assertStringIncludes(create, `"name":"force-body","in":"body","wire":"force","required":true`)
  assertStringIncludes(create, `force: requiredField(bodyOption('force-body', options.forceBody))`)
  assertStringIncludes(create, `sensitiveBodyPaths: [["token"],["force"]]`)
  assertEquals(create.includes(`'--name <value>'`), false)
  // `fromFile` replaces the kind: the value is a path, read as text.
  assertStringIncludes(create, `.addOption(new Option('--token <value>', "A secret.").argParser(readFileText))`)
})

Deno.test('two media types add --content-type, with the first JSON type as the default (spec R20)', () => {
  const query = bodies.artifacts['src/cli/d1/query.generated.ts']

  assertStringIncludes(
    query,
    `.addOption(new Option('--content-type <value>', "The media type of the body.").choices(["application/json","application/x-www-form-urlencoded"]).default("application/json"))`,
  )
  // The SDK's request function sends JSON. The other media type encodes the same body.
  assertStringIncludes(
    query,
    `body}), options.contentType, {'application/x-www-form-urlencoded': () => formBody(body)}))`,
  )
  assertStringIncludes(query, `.addOption(new Option('--params <value>', "").argParser(collectStrings))`)
  // One media type: nothing to choose.
  assertEquals(bodies.artifacts['src/cli/d1/create.generated.ts'].includes('--content-type'), false)
})

Deno.test('a multipart binary property takes a file path, and the body reads it as a file', () => {
  const upload = bodies.artifacts['src/cli/d1/import.generated.ts']

  assertStringIncludes(upload, `import {parseFilePath} from '@/cli/lib/parse.ts'`)
  assertStringIncludes(upload, `.addOption(new Option('--file <value>', "The SQL file.").argParser(parseFilePath))`)
  assertStringIncludes(upload, `file: fileField(bodyOption('file', options.file))`)
  assertStringIncludes(
    bodies.artifacts['src/sdk/createApiAccountsAccountIdD1DatabaseDatabaseIdImport.generated.ts'],
    'multipartBody(args.body)',
  )
})

Deno.test('a raw body takes --body only, with no field options (spec R19)', () => {
  const dump = bodies.artifacts['src/cli/d1/upload.generated.ts']

  assertStringIncludes(dump, `.option('--body <value>', "The body: @file, or - for stdin.")`)
  assertStringIncludes(
    dump,
    `const body = await readRawBody({source: options.body, mediaType: 'application/octet-stream'})`,
  )
  assertEquals(dump.includes('new Option('), false)
})

Deno.test('a property with the name of a parameter has no option, and the others keep theirs (spec R18)', () => {
  const rename = bodies.artifacts['src/cli/d1/rename.generated.ts']

  assertStringIncludes(rename, jsonHelp)
  // The trap: as cf, one clash drops only that property, not every field option as Forge does.
  assertStringIncludes(rename, `'--name <value>'`)
  assertEquals(rename.includes(`'--database-id-body <value>'`), false)
  assertEquals(rename.includes('database_id: bodyOption('), false)
})

Deno.test('an operation whose only media type the CLI cannot build is not supported (spec R19)', () => {
  assertObjectMatch(bodies.manifest.results, {
    generate: { [id]: { '/xml': { post: { variant: { main: 'notSupported' } } } } },
  })
  assertEquals(Object.keys(bodies.artifacts).some((path) => path.includes('xml')), false)
  // No command fails: a generate error would fail the run.
  assertEquals(toResultTypes(bodies.manifest.results).includes('error'), false)
})

Deno.test('--schema shows the body media types and whether the body is required', () => {
  assertStringIncludes(
    bodies.artifacts['src/cli/d1/create.generated.ts'],
    `"body":{"mediaTypes":["application/json"],"required":true},"confirm":null`,
  )
  assertStringIncludes(
    bodies.artifacts['src/cli/d1/time-travel/restore.generated.ts'],
    `"body":null,"confirm"`,
  )
})

Deno.test('--content-type imports Option itself, on a command with no field options', () => {
  // Found on the Cloudflare spec: the import came only from field options, so
  // a body that is not an object, in two media types, rendered `new Option`
  // with no import.
  const raw = run({
    document: toDocumentObject({
      openapi: '3.0.3',
      info: { title: 'two media types', version: '1' },
      paths: {
        '/collections': {
          post: {
            summary: 'Create a collection',
            requestBody: {
              content: {
                'application/json': { schema: { type: 'array', items: { type: 'string' } } },
                'application/octet-stream': { schema: { type: 'string', format: 'binary' } },
              },
            },
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    }, 'two media types'),
  })
  const create = Object.entries(raw.artifacts).find(([path]) => path.endsWith('/create.generated.ts'))?.[1] ?? ''

  assertStringIncludes(create, `new Option('--content-type <value>'`)
  assertStringIncludes(create, `import {Option, Command} from 'commander'`)
})

Deno.test('a raw media type next to the default one is a choice: --body is then a file, sent as it is (spec R20)', () => {
  // Cloudflare's Workers script upload: a form, or the script as text.
  const scripts = run({
    document: toDocumentObject({
      openapi: '3.0.3',
      info: { title: 'scripts', version: '1' },
      paths: {
        '/scripts/{name}': {
          put: {
            parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string' } }],
            requestBody: {
              required: true,
              content: {
                'multipart/form-data': { schema: { type: 'object', properties: { metadata: { type: 'string' } } } },
                'text/javascript': { schema: { type: 'string' } },
              },
            },
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    }, 'scripts'),
  })
  const upload = scripts.artifacts['src/cli/scripts/update.generated.ts']

  assertStringIncludes(upload, `.choices(["multipart/form-data","text/javascript"]).default("multipart/form-data")`)
  assertStringIncludes(
    upload,
    `With --content-type text/javascript, the body is sent as it is: @file, or - for stdin.`,
  )
  assertStringIncludes(
    upload,
    `const body = options.contentType === 'text/javascript' ? await readRawBody({source: options.body, mediaType: 'text/javascript'}) : await readBody({source: options.body, fields: {metadata: bodyOption('metadata', options.metadata)}, schema:`,
  )
  // The SDK's request function takes either, so the request is not changed for the raw type.
  assertEquals(upload.includes('encodedAs'), false)
})

Deno.test('a union body gets the properties of every member, and members with different properties conflict', () => {
  // Core parses `oneOf` and `anyOf` as one union. Cloudflare's d1 query body: one query, or a batch.
  const raw = bodies.artifacts['src/cli/d1/raw.generated.ts']

  assertStringIncludes(raw, `.addOption(new Option('--sql <value>', "The SQL.").conflicts(["batch"]))`)
  assertStringIncludes(raw, `.argParser(collectStrings).conflicts(["batch"]))`)
  assertStringIncludes(
    raw,
    `.addOption(new Option('--batch <value>', "").argParser(parseJson).conflicts(["sql","params"]))`,
  )
  // The trap: `sql` is required in one member only, so it is not required in the body.
  assertEquals(raw.includes('(required in the body)'), false)
})

Deno.test('properties next to an anyOf are in every member, so no option conflicts', () => {
  const copy = bodies.artifacts['src/cli/stream/copy.generated.ts']

  assertStringIncludes(copy, `.addOption(new Option('--input <value>', "The video URL."))`)
  assertStringIncludes(copy, `.addOption(new Option('--url <value>', "The video URL (deprecated)."))`)
  assertStringIncludes(copy, `.addOption(new Option('--creator <value>', ""))`)
  assertEquals(copy.includes('.conflicts('), false)
})

Deno.test('an array of objects takes JSON text, not a repeatable option (spec R11)', () => {
  const raw = bodies.artifacts['src/cli/d1/raw.generated.ts']

  assertStringIncludes(raw, `"name":"batch","in":"body","wire":"batch","required":false,"kind":"json"`)
  // An array of strings is still repeatable.
  assertStringIncludes(raw, `"name":"params","in":"body","wire":"params","required":false,"kind":"list"`)
})

Deno.test('a union of unions is one choice among all their members, as in the DNS record body', () => {
  const record = (type: string, value: string) => ({
    type: 'object',
    required: ['type', value],
    properties: { type: { type: 'string', enum: [type] }, [value]: { type: 'string' } },
  })
  const dns = run({
    document: toDocumentObject({
      openapi: '3.0.3',
      info: { title: 'dns', version: '1' },
      paths: {
        '/dns_records': {
          post: {
            summary: 'Create a DNS record',
            requestBody: {
              content: {
                'application/json': {
                  schema: {
                    oneOf: [
                      { oneOf: [record('A', 'content'), record('AAAA', 'content')] },
                      { oneOf: [record('SRV', 'data')] },
                    ],
                  },
                },
              },
            },
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    }, 'dns'),
  })
  const create = Object.entries(dns.artifacts).find(([path]) => path.endsWith('/create.generated.ts'))?.[1] ?? ''

  // The trap: the members are unions, not objects. Without flattening, the body takes --body only.
  assertStringIncludes(create, `'--content <value>'`)
  assertStringIncludes(create, `'--data <value>', "").conflicts(["content"])`)
  // Every member has `type`, so it conflicts with nothing, and every member requires it.
  assertStringIncludes(create, `"name":"type","in":"body","wire":"type","required":true`)
  // The trap: the first member's enum alone would allow only `A`. The values of every member merge.
  assertStringIncludes(create, `.choices(["A","AAAA","SRV"])`)
})

Deno.test('the body has a gen-zod schema for the check, and the clone leaves out readOnly properties (spec R36)', () => {
  // A `$ref` body is the peer's named model; an inline one renders beside the command.
  assertStringIncludes(bodies.artifacts['src/cli/d1/create.generated.ts'], `schema: newDatabase, dryRun:`)
  assertStringIncludes(bodies.artifacts['src/cli/d1/raw.generated.ts'], `schema: D1RawCommandBody, dryRun:`)
  // The trap: `uuid` is required and readOnly. In the check it would refuse every correct request.
  assertEquals(bodies.artifacts['src/types/NewDatabase.generated.ts'].includes('uuid'), false)
  // A raw body has no schema to check.
  assertEquals(bodies.artifacts['src/cli/d1/upload.generated.ts'].includes('D1UploadCommandBody'), false)
})

Deno.test('two refNames that differ only in separators get two models (Cloudflare stream watermarks)', () => {
  const watermark = (name: string) => ({
    post: {
      summary: name,
      requestBody: { content: { 'application/json': { schema: { $ref: `#/components/schemas/${name}` } } } },
      responses: { '200': { description: 'OK' } },
    },
  })
  const both = run({
    document: toDocumentObject({
      openapi: '3.0.3',
      info: { title: 'watermarks', version: '1' },
      paths: { '/camel': watermark('stream_watermarkAtUpload'), '/snake': watermark('stream_watermark_at_upload') },
      components: {
        schemas: {
          stream_watermarkAtUpload: { type: 'object', properties: { uid: { type: 'string' } } },
          stream_watermark_at_upload: { type: 'object', properties: { uid: { type: 'string' } } },
        },
      },
    }, 'watermarks'),
  })

  // The trap: upstream gen-zod names both `streamWatermarkAtUpload`, and the second command fails.
  assertEquals(toResultTypes(both.manifest.results).filter((result) => result === 'error').length, 0)
  assertStringIncludes(
    both.artifacts['src/types/stream_watermarkAtUpload.generated.ts'],
    'export const stream_watermarkAtUpload',
  )
  assertStringIncludes(
    both.artifacts['src/types/stream_watermark_at_upload.generated.ts'],
    'export const stream_watermark_at_upload',
  )
})

Deno.test('a property that marks a reference read-only has no option and is not in the body schema', () => {
  // `{ allOf: [{ $ref }], readOnly: true }`: the 3.0 way to make one use of a
  // shared model read-only (Cloudflare's email-security policies). Before,
  // the one-member allOf collapsed to the bare reference and `readOnly` was
  // lost: `--created-at` was an option and the schema checked it.
  const document = toDocumentObject({
    openapi: '3.0.3',
    info: { title: 'Read-only', version: '1' },
    paths: {
      '/policies/{policy_id}': {
        patch: {
          summary: 'Edit a policy',
          parameters: [{ name: 'policy_id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: { $ref: '#/components/schemas/Policy' } } },
          },
          responses: { '200': { description: 'OK' } },
        },
      },
    },
    components: {
      schemas: {
        Timestamp: { type: 'string', format: 'date-time' },
        Policy: {
          type: 'object',
          required: ['created_at'],
          properties: {
            name: { type: 'string' },
            created_at: { allOf: [{ $ref: '#/components/schemas/Timestamp' }], readOnly: true },
          },
        },
      },
    },
  }, 'read-only reference')

  const { artifacts } = run({ document })
  const edit = artifacts['src/cli/policies/edit.generated.ts']

  assertStringIncludes(edit, `'--name <value>'`)
  assertEquals(edit.includes('--created-at'), false)
  // A required read-only property in the schema would refuse every correct body.
  assertEquals(artifacts['src/types/Policy.generated.ts'].includes('created_at'), false)
})

Deno.test('a nested object in the body is flattened: each of its properties is a flag named after both (spec R17)', () => {
  const create = bodies.artifacts['src/cli/pools/create.generated.ts']

  assertStringIncludes(
    create,
    `.addOption(new Option('--location-lat <value>', "Latitude. (required in the body)").argParser(parseNumber))`,
  )
  assertStringIncludes(create, `.addOption(new Option('--location-long <value>', "").argParser(parseNumber))`)
  assertStringIncludes(
    create,
    `location: bodyGroup('location', {lat: requiredField(bodyOption('location-lat', options.locationLat)), long: bodyOption('location-long', options.locationLong)})`,
  )
  // The object's x-forge-property-name names the flag; the body keeps the property name.
  assertStringIncludes(
    create,
    `origin: bodyGroup('source', {address: bodyOption('source-address', options.sourceAddress),`,
  )
  // The trap: `address` is required in `origin`, but `origin` is optional, so the flag is not required.
  assertStringIncludes(create, `.addOption(new Option('--source-address <value>', ""))`)
  assertStringIncludes(create, `sensitiveBodyPaths: [["origin","key"]]`)
  // An object takes no flag of its own once it is flattened.
  assertEquals(create.includes(`'--location <value>'`), false)
  // readOnly, and a name that cannot be a flag segment: set with --body only.
  assertEquals(create.includes('--source-id'), false)
  assertEquals(create.includes('v1.weight'), false)
})

Deno.test('a map, and an object four levels down, take JSON in one flag (spec R11, R17)', () => {
  const create = bodies.artifacts['src/cli/pools/create.generated.ts']

  assertStringIncludes(create, `.addOption(new Option('--headers <value>', "").argParser(parseJson))`)
  assertStringIncludes(create, `.addOption(new Option('--settings-a-b-c <value>', "").argParser(parseJson))`)
  assertStringIncludes(create, `.addOption(new Option('--settings-a-b-e <value>', ""))`)
  assertEquals(create.includes('--settings-a-b-c-d'), false)
})

Deno.test('in a union body, an option conflicts with each flag of a flattened object (spec R17)', () => {
  const preview = bodies.artifacts['src/cli/pools/preview.generated.ts']

  assertStringIncludes(
    preview,
    `.addOption(new Option('--batch <value>', "").conflicts(["name","locationLat","locationLong"]))`,
  )
  assertStringIncludes(preview, `.argParser(parseNumber).conflicts(["batch"]))`)
})

Deno.test('a union in a body property gets the options of its object members, named after it, as cf does (spec R17b)', () => {
  const edit = bodies.artifacts['src/cli/options/edit.generated.ts']

  // The trap: `value` was one option that took JSON. Each object member's properties are options now.
  assertStringIncludes(edit, `.addOption(new Option('--value-enabled', ""))`)
  assertStringIncludes(
    edit,
    `.addOption(new Option('--value-pool-id <value>', "").conflicts(["valueCf","valueHostnames"]))`,
  )
  assertStringIncludes(edit, `.addOption(new Option('--value-cf', "").conflicts(["valuePoolId"]))`)
  assertStringIncludes(
    edit,
    `.addOption(new Option('--value-hostnames <value>', "").argParser(collectStrings).conflicts(["valuePoolId"]))`,
  )
  // A member with `cf` requires `enabled` and `hostnames` as well; both object members have `enabled`, so it needs nothing.
  assertStringIncludes(
    edit,
    `cf: implyingField(bodyOption('value-cf', options.valueCf), ["value.enabled","value.hostnames"])`,
  )
  assertStringIncludes(edit, `value: bodyGroup('value', {enabled: bodyOption('value-enabled', options.valueEnabled),`)
})

Deno.test('a union in a body property with a member that is not an object gets no option of its own, as in cf (spec R17b)', () => {
  const edit = bodies.artifacts['src/cli/options/edit.generated.ts']

  // The trap: `--value` (the string member) was a second way to set what `--value-*` and --body set.
  assertEquals(edit.includes(`'--value <value>'`), false)
  assertEquals(edit.includes(`bodyOption('value',`), false)
})

Deno.test('a union option with no string member takes JSON only (spec R11)', () => {
  const edit = bodies.artifacts['src/cli/options/edit.generated.ts']

  assertStringIncludes(edit, `.addOption(new Option('--ttl <value>', "").argParser(parseJson))`)
})

Deno.test("in a union body, an object property gets the properties of each member's version, as cf does (spec R17a)", () => {
  const create = bodies.artifacts['src/cli/hyperdrive/create.generated.ts']

  // The trap: the first member's empty `integration` won, so it was one `--integration` option that took JSON.
  assertEquals(create.includes(`'--integration <value>'`), false)
  assertStringIncludes(
    create,
    `.addOption(new Option('--integration-provider <value>', "").choices(["planetscale"]).conflicts(["originHost","originPort"]))`,
  )
  // Each option belongs to the members that have its whole path: `origin.host` is in the first member only.
  assertStringIncludes(
    create,
    `.addOption(new Option('--origin-host <value>', "").conflicts(["integrationProvider","integrationDatabaseName","integrationBranch"]))`,
  )
})

Deno.test('in a union body, an option needs what every member with it requires, inside the objects it shares (spec R17a)', () => {
  const create = bodies.artifacts['src/cli/hyperdrive/create.generated.ts']

  // `integration` is not required by the body, but it is given once one of its options is.
  assertStringIncludes(
    create,
    `provider: implyingField(bodyOption('integration-provider', options.integrationProvider), ["integration.database_name"])`,
  )
  assertStringIncludes(
    create,
    `origin: bodyGroup('origin', {host: bodyOption('origin-host', options.originHost), port: implyingField(bodyOption('origin-port', options.originPort), ["origin.host"])})`,
  )
})

Deno.test('a body property with no type has no option, as in cf (spec R17)', () => {
  const edit = bodies.artifacts['src/cli/options/edit.generated.ts']

  // The trap: it took JSON, where cf gives no flag. The value is set with --body.
  assertEquals(edit.includes('--labels'), false)
})

Deno.test('a parameter with no type takes text that is not JSON as the string (spec R11)', () => {
  const edit = bodies.artifacts['src/cli/options/edit.generated.ts']

  assertStringIncludes(edit, `.addOption(new Option('--tag <value>', "").argParser(parseJsonOrText))`)
  // The trap: zod 4 refuses a missing key whose value is a bare `z.unknown()`, so the CLI said `--tag is required`.
  assertStringIncludes(edit, 'tag: z.unknown().optional()')
})

Deno.test('a union whose members are all strings takes text, as cf reads it (spec R11)', () => {
  const edit = bodies.artifacts['src/cli/options/edit.generated.ts']

  // The trap: read as JSON first, `--parent-id null` sent an empty value and `--parent-id 123` a number.
  assertStringIncludes(edit, `.addOption(new Option('--parent-id <value>', ""))`)
  // All string enums: one option, with the values of each member as choices.
  assertStringIncludes(edit, `.addOption(new Option('--scope <value>', "").choices(["zone","account"]))`)
})

/** The body fixture under `system.anyOf: unknown`, as the Cloudflare harness runs it. */
const anyOfUnknown = run({
  document: bodyDocument,
  settings: {
    basePath: './src',
    system: { anyOf: 'unknown' },
    enrichments: { [id]: { _generator: { contextParameters } } },
  },
})

Deno.test('under system.anyOf unknown, an anyOf property has no option, as in cf (spec R17c)', () => {
  const edit = anyOfUnknown.artifacts['src/cli/options/edit.generated.ts']

  // The trap: under `union` it is flattened (`--origin-host`, `--origin-port`); cf gives an anyOf no flags.
  assertEquals(edit.includes('--origin'), false)
  // A oneOf is flattened as before.
  assertStringIncludes(edit, `'--value-pool-id <value>'`)
})

Deno.test('under system.anyOf unknown, the properties next to an anyOf keep their options (spec R17c)', () => {
  const copy = anyOfUnknown.artifacts['src/cli/stream/copy.generated.ts']

  // As cf: `stream videos copy` has --input, --url and --creator, and requires neither --input nor --url.
  assertStringIncludes(copy, `.addOption(new Option('--input <value>', "The video URL."))`)
  assertStringIncludes(copy, `.addOption(new Option('--url <value>', "The video URL (deprecated)."))`)
  assertStringIncludes(copy, `.addOption(new Option('--creator <value>', ""))`)
})

Deno.test('a union option with a string member also takes text that is not JSON as the string (spec R11)', () => {
  const edit = bodies.artifacts['src/cli/options/edit.generated.ts']

  // The trap: with `parseJson`, `--mode auto` was "Not JSON", and only `--mode '"auto"'` worked.
  assertStringIncludes(edit, `.addOption(new Option('--mode <value>', "").argParser(parseJsonOrText))`)
})

Deno.test('an anyOf in a body property gets the options of its object members, as a oneOf does (spec R17b)', () => {
  const edit = bodies.artifacts['src/cli/options/edit.generated.ts']

  // The trap: cf leaves an anyOf as JSON (`--origin`); here it is flattened, as a union body is (R17a).
  assertStringIncludes(edit, `.addOption(new Option('--origin-host <value>', ""))`)
  assertStringIncludes(edit, `.addOption(new Option('--origin-port <value>', "").argParser(parseInteger))`)
  assertEquals(edit.includes(`'--origin <value>'`), false)
})

Deno.test("a property's name falls back to x-fern-property-name, after the override and x-forge-property-name (spec R0)", () => {
  const create = bodies.artifacts['src/cli/pools/create.generated.ts']

  assertStringIncludes(create, `weight: bodyOption('source-load-weight', options.sourceLoadWeight)`)
  assertStringIncludes(create, `label: bodyOption('tag', options.tag)`)
  assertEquals(create.includes('--caption'), false)
  assertEquals(create.includes('--source-weight '), false)
})

Deno.test("in a union body, an option inside one member's optional object needs that object's required options, as cf", () => {
  // Cloudflare's workflow instance status: only the restart member has `from`, which requires `name`.
  const status = run({
    document: toDocumentObject({
      openapi: '3.0.3',
      info: { title: 'Status', version: '1' },
      paths: {
        '/instances/{id}/status': {
          patch: {
            parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
            requestBody: {
              content: {
                'application/json': {
                  schema: {
                    oneOf: [
                      {
                        type: 'object',
                        properties: { status: { type: 'string', enum: ['pause'] } },
                        required: ['status'],
                      },
                      {
                        type: 'object',
                        properties: {
                          status: { type: 'string', enum: ['restart'] },
                          from: {
                            type: 'object',
                            properties: { count: { type: 'integer' }, name: { type: 'string' } },
                            required: ['name'],
                          },
                        },
                        required: ['status'],
                      },
                    ],
                  },
                },
              },
            },
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    }, 'status'),
  }).artifacts['src/cli/instances/status/edit.generated.ts']

  assertStringIncludes(status, `count: implyingField(bodyOption('from-count', options.fromCount), ["from.name"])`)
  // The trap: `from` is optional, so `--from-name` alone needs nothing, and `status` is always required.
  assertStringIncludes(status, `name: bodyOption('from-name', options.fromName)`)
})

Deno.test("a union property's object child gets the properties of every member's object, as cf (spec R17b)", () => {
  // Cloudflare's super-slurper source: S3 and GCS each have a `secret`, with other keys.
  const secret = (keys: string[]) => ({
    type: 'object',
    properties: Object.fromEntries(keys.map((key) => [key, { type: 'string' }])),
    required: keys,
  })
  const jobs = run({
    document: toDocumentObject({
      openapi: '3.0.3',
      info: { title: 'Slurper', version: '1' },
      paths: {
        '/jobs': {
          post: {
            requestBody: {
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      source: {
                        oneOf: [
                          {
                            type: 'object',
                            properties: {
                              vendor: { type: 'string' },
                              secret: secret(['accessKeyId', 'secretAccessKey']),
                            },
                          },
                          {
                            type: 'object',
                            properties: { vendor: { type: 'string' }, secret: secret(['clientEmail', 'privateKey']) },
                          },
                        ],
                      },
                    },
                  },
                },
              },
            },
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    }, 'jobs'),
  }).artifacts['src/cli/jobs/create.generated.ts']

  assertStringIncludes(jobs, `new Option('--source-secret-access-key-id <value>'`)
  // The trap: the child took the first member's schema, so the GCS keys had no option.
  assertStringIncludes(jobs, `new Option('--source-secret-client-email <value>'`)
  assertStringIncludes(jobs, `new Option('--source-secret-private-key <value>'`)
})

Deno.test('a property override with option: false leaves the property, and all inside it, to --body (spec R17e)', () => {
  const settings = run({
    document: toDocumentObject({
      openapi: '3.0.3',
      info: { title: 'Settings', version: '1' },
      paths: {
        '/settings': {
          post: {
            requestBody: {
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      name: { type: 'string' },
                      rule: {
                        type: 'object',
                        properties: { action: { type: 'string' }, expression: { type: 'string' } },
                      },
                      storage: { type: 'object', properties: { bucket: { type: 'string' }, type: { type: 'string' } } },
                    },
                  },
                },
              },
            },
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    }, 'settings'),
    enrichments: {
      '/settings': { post: { main: { properties: { rule: { option: false }, 'storage.bucket': { option: false } } } } },
    },
  }).artifacts['src/cli/settings/create.generated.ts']

  assertStringIncludes(settings, `new Option('--name <value>'`)
  assertStringIncludes(settings, `new Option('--storage-type <value>'`)
  // The trap: an object with option: false must not leave its children behind.
  assertEquals(settings.includes('--rule-action'), false)
  assertEquals(settings.includes('--storage-bucket'), false)
})

Deno.test('inside a union property, an option conflicts and needs by its members at any depth, as cf (spec R17b)', () => {
  // Cloudflare's workers-vpc service host: a hostname with a resolver network, or an IP with a network.
  const tunnel = { type: 'object', properties: { tunnel_id: { type: 'string' } }, required: ['tunnel_id'] }
  const services = run({
    document: toDocumentObject({
      openapi: '3.0.3',
      info: { title: 'Services', version: '1' },
      paths: {
        '/services': {
          post: {
            requestBody: {
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      host: {
                        oneOf: [
                          {
                            type: 'object',
                            properties: { hostname: { type: 'string' }, resolver_network: tunnel },
                            required: ['hostname', 'resolver_network'],
                          },
                          {
                            type: 'object',
                            properties: { ipv4: { type: 'string' }, network: tunnel },
                            required: ['ipv4', 'network'],
                          },
                        ],
                      },
                    },
                  },
                },
              },
            },
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    }, 'services'),
  }).artifacts['src/cli/services/create.generated.ts']

  // The trap: the union's own conflicts and implies were only between `hostname`, `ipv4` and the objects.
  assertStringIncludes(
    services,
    `hostname: implyingField(bodyOption('host-hostname', options.hostHostname), ["host.resolver_network.tunnel_id"])`,
  )
  assertStringIncludes(services, `new Option('--host-resolver-network-tunnel-id <value>', "").conflicts(["hostIpv4"`)
})

Deno.test('a multipart file part with a dot in its name gets an option named as cf names it (spec R19)', () => {
  // Cloudflare's pages deployment upload: `_worker.bundle` is --worker-bundle in cf.
  const binary = { type: 'string', format: 'binary' }
  const deploy = run({
    document: toDocumentObject({
      openapi: '3.0.3',
      info: { title: 'Pages', version: '1' },
      paths: {
        '/deployments': {
          post: {
            requestBody: {
              content: {
                'multipart/form-data': {
                  schema: {
                    type: 'object',
                    properties: { '_worker.bundle': binary, 'name.startsWith': { type: 'string' } },
                  },
                },
              },
            },
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    }, 'deploy'),
  }).artifacts['src/cli/deployments/create.generated.ts']

  assertStringIncludes(deploy, `new Option('--worker-bundle <value>'`)
  assertStringIncludes(deploy, `'_worker.bundle': fileField(bodyOption('worker-bundle', options.workerBundle))`)
  // The trap: only a file part is named this way. Any other name with a dot keeps rule B2.
  assertEquals(deploy.includes('--name-starts-with'), false)
})

Deno.test('in a multipart body, an object is one option that takes JSON, not one for each property (spec R19)', () => {
  // Cloudflare's snippet upload: `metadata` is one part, written as JSON.
  const snippet = run({
    document: toDocumentObject({
      openapi: '3.0.3',
      info: { title: 'Snippets', version: '1' },
      paths: {
        '/snippets/{name}': {
          put: {
            parameters: [{ name: 'name', in: 'path', required: true, schema: { type: 'string' } }],
            requestBody: {
              content: {
                'multipart/form-data': {
                  schema: {
                    type: 'object',
                    properties: { metadata: { type: 'object', properties: { main_module: { type: 'string' } } } },
                  },
                },
              },
            },
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    }, 'snippet'),
  }).artifacts['src/cli/snippets/update.generated.ts']

  assertStringIncludes(snippet, `new Option('--metadata <value>'`)
  // The trap: flattened, the part would still be sent as JSON, but the options would not be cf's.
  assertEquals(snippet.includes('--metadata-main-module'), false)
})

Deno.test('a component written as a one-member allOf with keywords is its own model, and its target does not change', () => {
  const code = bodies.artifacts['src/types/PoolCode.generated.ts']
  const name = bodies.artifacts['src/types/PoolName.generated.ts']

  assertStringIncludes(code, `export const poolCode = z.string().min(2).max(8)`)
  // The trap: the keyword next to the reference is PoolCode's, not PoolName's.
  assertStringIncludes(name, `export const poolName = z.string().min(2)`)
  assertEquals(name.includes('.max('), false)
})
