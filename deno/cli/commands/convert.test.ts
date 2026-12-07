import { assertEquals, assertStringIncludes } from '@std/assert'
import { fromFileUrl } from '@std/path/from-file-url'
import { join } from '@std/path/join'
import { parse as parseYaml } from '@std/yaml/parse'
import * as v from 'valibot'
import { type RenderConvertArgs, renderConvert, toYamlNumber } from '@/commands/convert.ts'
import { shouldSkipRegistryCheck } from '@/lib/registry-check.ts'
import { withConfigRoot } from '@/tests/config-files.mock.ts'
import { withCapturedExit } from '@/tests/strict-mode-helpers.test.ts'

// The exit code and the two streams are what a CI step and an agent read.
// `runConvert` runs the CLI as a process: for the streams of a real run, the
// arguments as the CLI reads them, and a project found from the folder.
// `convert` runs the command in this process, with the same exit code and
// streams, and no CLI to start: about 0.7 s less for each run.

const cliDir = fromFileUrl(new URL('..', import.meta.url))

type Run = { code: number; stdout: string; stderr: string }

const runConvert = async (args: string[], cwd: string): Promise<Run> => {
  const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
    args: ['run', '--quiet', '--allow-all', '--config', join(cliDir, 'deno.json'), join(cliDir, 'mod.ts'), 'convert', ...args],
    cwd,
    stdin: 'null',
    stdout: 'piped',
    stderr: 'piped',
    env: { NO_COLOR: '1' }
  }).output()

  const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

  return { code, stdout: decode(stdout), stderr: decode(stderr) }
}

const convert = async (args: RenderConvertArgs): Promise<Run> => {
  const written: string[] = []
  const write = (text: string): Promise<void> => {
    written.push(text)

    return Promise.resolve()
  }
  const { exitCode, errors } = await withCapturedExit(() => renderConvert({ ...args, write }))

  return { code: exitCode ?? 0, stdout: written.join(''), stderr: errors.map(line => `${line}\n`).join('') }
}

const SWAGGER_YAML = `swagger: "2.0"
info:
  title: Pets
  version: "1"
host: api.example.com
basePath: /v1
paths:
  /pets:
    get:
      produces:
        - application/json
      responses:
        "200":
          description: ok
          schema:
            type: string
`

const OPENAPI_JSON = JSON.stringify({
  openapi: '3.0.3',
  info: { title: 'Pets', version: '1' },
  paths: {}
})

// 3.2 has the `query` method and 2.0 has no place for it, so the way down
// keeps the operation as `x-query`, with a warning.
const QUERY_JSON = JSON.stringify({
  openapi: '3.2.0',
  info: { title: 'Pets', version: '1' },
  paths: { '/pets': { query: { responses: { '200': { description: 'ok' } } } } }
})

/** A folder with the documents of these tests, removed after `fn`. */
const withDocuments = async (fn: (dir: string) => Promise<void>): Promise<void> => {
  const dir = await Deno.makeTempDir()

  await Deno.writeTextFile(join(dir, 'swagger.yaml'), SWAGGER_YAML)
  await Deno.writeTextFile(join(dir, 'openapi.json'), OPENAPI_JSON)
  await Deno.writeTextFile(join(dir, 'query.json'), QUERY_JSON)

  try {
    await fn(dir)
  } finally {
    await Deno.remove(dir, { recursive: true })
  }
}

const versionFields = v.object({
  swagger: v.optional(v.string()),
  openapi: v.optional(v.string()),
  info: v.object({ title: v.string() })
})

const result = v.strictObject({
  from: v.string(),
  to: v.string(),
  notes: v.array(
    v.strictObject({
      level: v.picklist(['info', 'warning']),
      pointer: v.string(),
      message: v.string()
    })
  ),
  document: v.nullable(versionFields)
})

Deno.test('skmtc convert prints the document in the version asked for, in the format of the document', async () => {
  await withDocuments(async dir => {
    const yaml = await runConvert(['swagger.yaml', '--to', '3.1'], dir)

    assertEquals(yaml.code, 0)
    // YAML, as the document is.
    assertStringIncludes(yaml.stdout, 'openapi: 3.1.')

    const document = v.parse(versionFields, parseYaml(yaml.stdout))

    assertEquals([document.swagger, document.info.title], [undefined, 'Pets'])

    const json = await runConvert(['openapi.json', '--to', '3.2'], dir)

    assertEquals(json.code, 0)
    // JSON with lines, as `JSON.stringify(document, null, 2)` writes it.
    assertStringIncludes(json.stdout, '{\n  "openapi": "3.2.')
    assertEquals(v.parse(versionFields, JSON.parse(json.stdout)).info.title, 'Pets')
  })
})

Deno.test('skmtc convert takes --format, and a short or a full version for --to', async () => {
  await withDocuments(async dir => {
    const asJson = await convert({ document: join(dir, 'swagger.yaml'), to: '3', format: 'json' })
    const asYaml = await convert({ document: join(dir, 'openapi.json'), to: '3.1.0', format: 'yaml' })
    const down = await convert({ document: join(dir, 'openapi.json'), to: '2', quiet: true })

    assertEquals([asJson.code, asYaml.code, down.code], [0, 0, 0])
    assertStringIncludes(v.parse(versionFields, JSON.parse(asJson.stdout)).openapi ?? '', '3.0.')
    assertStringIncludes(v.parse(versionFields, parseYaml(asYaml.stdout)).openapi ?? '', '3.1.')
    assertEquals(v.parse(versionFields, JSON.parse(down.stdout)).swagger, '2.0')
    // --quiet: the document and nothing else.
    assertEquals(down.stderr, '')
  })
})

Deno.test('skmtc convert writes to --output', async () => {
  await withDocuments(async dir => {
    const { code, stdout } = await convert({ document: join(dir, 'swagger.yaml'), to: '3.0', output: join(dir, 'out.json'), format: 'json' })

    assertEquals([code, stdout], [0, ''])

    const written = v.parse(versionFields, JSON.parse(await Deno.readTextFile(join(dir, 'out.json'))))

    assertStringIncludes(written.openapi ?? '', '3.0.')
  })
})

Deno.test('skmtc convert writes a document that has the version already with no change', async () => {
  await withDocuments(async dir => {
    const { code, stdout, stderr } = await convert({ document: join(dir, 'openapi.json'), to: '3.0', strict: true })

    assertEquals([code, stderr], [0, ''])
    // `3.0.3` stays: the version is not moved to the newest patch.
    assertEquals(JSON.parse(stdout), JSON.parse(OPENAPI_JSON))
  })
})

Deno.test('skmtc convert writes a document that has the version already as it was read', async () => {
  const yaml = '# The pets API\nopenapi: 3.1.0\ninfo:\n  title: Pets # the name\n  version: "1"\npaths: {}\nx-date: 2017-07-21\n'
  const json = '{\n    "openapi": "3.1.0",\n    "info": { "title": "Pets", "version": "1" },\n    "paths": {}\n}\n'

  await withDocuments(async dir => {
    await Deno.writeTextFile(join(dir, 'same.yaml'), yaml)
    await Deno.writeTextFile(join(dir, 'same.json'), json)

    const fromYaml = await convert({ document: join(dir, 'same.yaml'), to: '3.1' })
    const fromJson = await convert({ document: join(dir, 'same.json'), to: '3.1.0' })
    // Another format is a new text.
    const toJson = await convert({ document: join(dir, 'same.yaml'), to: '3.1', format: 'json' })

    assertEquals([fromYaml.code, fromYaml.stdout], [0, yaml])
    assertEquals([fromJson.code, fromJson.stdout], [0, json])
    assertEquals(v.parse(versionFields, JSON.parse(toJson.stdout)).openapi, '3.1.0')
  })
})

Deno.test('skmtc convert keeps each number of a JSON document as it was written', async () => {
  const document =
    '{"openapi":"3.0.3","info":{"title":"Pets","version":"1"},"paths":{},"components":{"schemas":{"Id":{"type":"integer","format":"int64","maximum":9223372036854775807}}},"x-scale":1.0}'

  await withDocuments(async dir => {
    await Deno.writeTextFile(join(dir, 'int64.json'), document)

    const plain = await convert({ document: join(dir, 'int64.json'), to: '3.1' })
    const json = await convert({ document: join(dir, 'int64.json'), to: '3.1', jsonFlag: true })

    assertEquals([plain.code, json.code], [0, 0])

    // A double has no `9223372036854775807`: JSON.parse reads 9223372036854775808.
    assertStringIncludes(plain.stdout, '"maximum": 9223372036854775807\n')
    assertStringIncludes(json.stdout, '"maximum": 9223372036854775807\n')
    assertStringIncludes(json.stdout, '"x-scale": 1.0')

    // The result is one JSON object, with the document one level in.
    const parsed = v.parse(result, JSON.parse(json.stdout))

    assertEquals(Object.keys(parsed), ['from', 'to', 'notes', 'document'])
    assertStringIncludes(json.stdout, '\n  "document": {\n    "openapi": "3.1.')
    assertEquals(json.stdout.endsWith('\n  }\n}\n'), true)
  })
})

Deno.test('skmtc convert --json prints the versions, the notes and the document', async () => {
  await withDocuments(async dir => {
    const { code, stdout } = await convert({ document: join(dir, 'swagger.yaml'), to: '3.1', jsonFlag: true })

    assertEquals(code, 0)

    const parsed = v.parse(result, JSON.parse(stdout))

    assertEquals(Object.keys(parsed), ['from', 'to', 'notes', 'document'])
    assertEquals([parsed.from, parsed.to], ['2.0', '3.1'])
    assertStringIncludes(parsed.document?.openapi ?? '', '3.1.')
  })
})

Deno.test('skmtc convert prints each note on stderr, and --strict exits 1 with no document for a warning', async () => {
  await withDocuments(async dir => {
    const args = { document: join(dir, 'query.json'), to: '2.0' }

    const report = v.parse(result, JSON.parse((await convert({ ...args, jsonFlag: true })).stdout))
    const warnings = report.notes.filter(({ level }) => level === 'warning')

    const loose = await convert(args)
    const strict = await convert({ ...args, strict: true })
    const quiet = await convert({ ...args, strict: true, quiet: true })
    const strictJson = await convert({ ...args, strict: true, jsonFlag: true })

    // One line for each note, on stderr.
    const lines = report.notes.map(
      ({ level, pointer, message }) => `${level === 'warning' ? 'Warning' : 'Note'}: ${pointer}: ${message}\n`
    )

    assertEquals(loose.code, 0)
    assertEquals(loose.stderr, lines.join(''))
    assertEquals(v.parse(versionFields, JSON.parse(loose.stdout)).swagger, '2.0')
    assertEquals(quiet.stderr, '')

    // This document gives a warning, so --strict exits 1 and writes no document.
    const strictReport = v.parse(result, JSON.parse(strictJson.stdout))

    assertEquals(warnings.length > 0, true)
    assertEquals([strict.code, quiet.code, strictJson.code], [1, 1, 1])
    assertEquals(strict.stderr, loose.stderr)
    assertEquals([strict.stdout, quiet.stdout], ['', ''])
    assertEquals(strictReport.document, null)
    assertEquals(strictReport.notes, report.notes)
  })
})

Deno.test('skmtc convert --strict writes the document when the conversion gives no warning', async () => {
  await withDocuments(async dir => {
    const args = { document: join(dir, 'openapi.json'), to: '3.1' }

    const report = v.parse(result, JSON.parse((await convert({ ...args, jsonFlag: true })).stdout))
    const loose = await convert(args)
    const strict = await convert({ ...args, strict: true })
    const strictJson = v.parse(result, JSON.parse((await convert({ ...args, strict: true, jsonFlag: true })).stdout))

    assertEquals(report.notes.filter(({ level }) => level === 'warning'), [])
    assertEquals([loose.code, strict.code], [0, 0])
    assertEquals(strict.stdout, loose.stdout)
    assertStringIncludes(strictJson.document?.openapi ?? '', '3.1.')
  })
})

Deno.test('skmtc convert keeps each number as it was written in YAML output', async () => {
  const swagger =
    'swagger: "2.0"\ninfo:\n  title: Pets\n  version: "1"\npaths: {}\nx-big: 9223372036854775807\nx-scale: 1.0\nx-date: 2017-07-21\n' +
    'definitions:\n  Id:\n    type: integer\n    format: int64\n    maximum: 9223372036854775807\n'
  const json =
    '{"openapi":"3.0.3","info":{"title":"Pets","version":"1"},"paths":{},"x-big":9223372036854775807,"x-scale":1.0}'

  await withDocuments(async dir => {
    await Deno.writeTextFile(join(dir, 'big.yaml'), swagger)
    await Deno.writeTextFile(join(dir, 'big.json'), json)

    const fromYaml = await convert({ document: join(dir, 'big.yaml'), to: '3.1' })
    const fromYamlJson = await convert({ document: join(dir, 'big.yaml'), to: '3.1', format: 'json' })
    const fromJson = await convert({ document: join(dir, 'big.json'), to: '3.1', format: 'yaml' })

    assertEquals([fromYaml.code, fromYamlJson.code, fromJson.code], [0, 0, 0])

    // A double has no 9223372036854775807: as a JS number it is 9223372036854776000.
    assertStringIncludes(fromYaml.stdout, '\nx-big: 9223372036854775807\n')
    assertStringIncludes(fromYaml.stdout, '\nx-scale: 1.0\n')
    assertStringIncludes(fromYaml.stdout, '      maximum: 9223372036854775807\n')
    // A date with no quotes is a string, and it has quotes in the output.
    assertStringIncludes(fromYaml.stdout, "\nx-date: '2017-07-21'\n")
    assertStringIncludes(fromYamlJson.stdout, '"x-big": 9223372036854775807,')
    assertStringIncludes(fromYamlJson.stdout, '"x-date": "2017-07-21"')
    assertStringIncludes(fromJson.stdout, '\nx-big: 9223372036854775807\n')
    assertStringIncludes(fromJson.stdout, '\nx-scale: 1.0\n')
  })
})

Deno.test('skmtc convert writes an exponent in YAML output that YAML 1.1 readers load as a number', async () => {
  const json =
    '{"openapi":"3.0.3","info":{"title":"Pets","version":"1"},"paths":{},' +
    '"x-a":1E5,"x-b":1.0e5,"x-c":2.50e-3,"x-d":-1e400,"x-big":9223372036854775807,' +
    '"x-e":1e+21,"x-f":1e-7}'

  await withDocuments(async dir => {
    await Deno.writeTextFile(join(dir, 'exp.json'), json)

    const { code, stdout } = await convert({ document: join(dir, 'exp.json'), to: '3.1', format: 'yaml' })

    assertEquals(code, 0)
    // YAML 1.1 reads a float only with a dot and a signed exponent.
    assertStringIncludes(stdout, '\nx-a: 1.0E+5\n')
    assertStringIncludes(stdout, '\nx-b: 1.0e+5\n')
    assertStringIncludes(stdout, '\nx-c: 2.50e-3\n')
    assertStringIncludes(stdout, '\nx-d: -1.0e+400\n')
    assertStringIncludes(stdout, '\nx-big: 9223372036854775807\n')
    // A number that JSON.stringify writes as it was read is not exact, but
    // the YAML writer would write it with no dot.
    assertStringIncludes(stdout, '\nx-e: 1.0e+21\n')
    assertStringIncludes(stdout, '\nx-f: 1.0e-7\n')

    const document = v.parse(v.record(v.string(), v.unknown()), parseYaml(stdout))

    assertEquals(
      [document['x-a'], document['x-b'], document['x-c'], document['x-e'], document['x-f']],
      [100000, 100000, 0.0025, 1e21, 1e-7]
    )
  })
})

Deno.test('toYamlNumber keeps integers and decimals, and gives an exponent a dot and a sign', () => {
  assertEquals(
    ['9223372036854775807', '-0', '1.0', '1E5', '1.0e5', '1e-5', '-12.5E+7'].map(toYamlNumber),
    ['9223372036854775807', '-0', '1.0', '1.0E+5', '1.0e+5', '1.0e-5', '-12.5E+7']
  )
})

Deno.test('skmtc convert writes JSON for a .yaml file that holds JSON', async () => {
  const document =
    '{"openapi":"3.0.3","info":{"title":"Pets","version":"1"},"paths":{},"x":9223372036854775807,"y":1.0}'

  await withDocuments(async dir => {
    await Deno.writeTextFile(join(dir, 'n.yaml'), document)

    const same = await convert({ document: join(dir, 'n.yaml'), to: '3.0' })
    const up = await convert({ document: join(dir, 'n.yaml'), to: '3.1' })

    // The text sets the format, so the document comes back as it was read.
    assertEquals([same.code, same.stdout], [0, document])
    assertEquals(up.code, 0)
    assertStringIncludes(up.stdout, '{\n  "openapi": "3.1.')
    assertStringIncludes(up.stdout, '"x": 9223372036854775807,')
  })
})

Deno.test('skmtc convert runs with no answer from the registry', () => {
  // Exit 1 for a registry that does not answer would read as a conversion
  // that lost something, and the module that converts is in the binary.
  assertEquals(shouldSkipRegistryCheck(['convert', 'swagger.yaml', '--to', '3.1']), true)
})

Deno.test('skmtc convert exits 2 when it does not run', async () => {
  await withDocuments(async dir => {
    await Deno.writeTextFile(join(dir, 'no-version.json'), '{"info":{"title":"Pets","version":"1"}}')
    await Deno.writeTextFile(join(dir, 'half.json'), '{"openapi":')

    const noDocument = await runConvert(['--to', '3.1'], dir)
    const noTo = await runConvert(['swagger.yaml'], dir)
    const badTo = await runConvert(['swagger.yaml', '--to', '4.0'], dir)
    const format = await runConvert(['swagger.yaml', '--to', '3.1', '--format', 'xml'], dir)
    const jsonAndFormat = await runConvert(['swagger.yaml', '--to', '3.1', '--json', '--format', 'json'], dir)
    const jsonAndOutput = await runConvert(['swagger.yaml', '--to', '3.1', '--json', '--output', 'out.json'], dir)
    const twice = await runConvert(['swagger.yaml', '--project', 'pets', '--to', '3.1'], dir)
    // An error of the conversion itself: in this process.
    const noSuchDocument = await convert({ document: join(dir, 'there-is-none.yaml'), to: '3.1' })
    const noVersion = await convert({ document: join(dir, 'no-version.json'), to: '3.1' })
    const half = await convert({ document: join(dir, 'half.json'), to: '3.1' })
    // Exit 1 is only for --strict: a result that cannot be written is exit 2.
    const noSuchFolder = await convert({ document: join(dir, 'swagger.yaml'), to: '3.1', output: join(dir, 'there-is-no-such-folder', 'out.yaml') })

    const runs = [
      noDocument,
      noTo,
      badTo,
      format,
      jsonAndFormat,
      jsonAndOutput,
      twice,
      noSuchDocument,
      noVersion,
      half,
      noSuchFolder
    ]

    assertEquals(runs.map(({ code }) => code), runs.map(() => 2))
    // No part of a document on stdout for a run that failed.
    assertEquals(runs.map(({ stdout }) => stdout), runs.map(() => ''))
    assertStringIncludes(noDocument.stderr, 'skmtc convert [document] --to <version>')
    assertStringIncludes(noTo.stderr, 'missing required argument: --to <version>')
    assertStringIncludes(badTo.stderr, '--to must be one of 2.0, 3.0, 3.1, 3.2')
    assertStringIncludes(format.stderr, '--format must be one of yaml, json')
    assertStringIncludes(jsonAndOutput.stderr, '--json cannot be used with --format or --output')
    assertStringIncludes(noVersion.stderr, 'Error: could not convert the document: ')
  })
})

Deno.test('skmtc convert --project converts the schema source that the project stores', async () => {
  const projects = {
    pets: { 'skmtc.config.json': { source: 'openapi.json', settings: { basePath: 'src' } } },
    empty: { 'skmtc.config.json': { settings: { basePath: 'src' } } },
    old: { 'client.json': { source: 'openapi.json', settings: { basePath: 'src', system: {} } } }
  }

  await withConfigRoot(projects, async ({ tempRoot }) => {
    await Deno.writeTextFile(join(tempRoot, 'openapi.json'), OPENAPI_JSON)

    const { code, stdout } = await runConvert(['--project', 'pets', '--to', '3.1'], tempRoot)

    assertEquals(code, 0)
    assertStringIncludes(v.parse(versionFields, JSON.parse(stdout)).openapi ?? '', '3.1.')

    // Another project of the workspace has a deprecated config name. With
    // --quiet that is not this command's to report, and --json has only the
    // keys of its documented result.
    const quiet = await runConvert(['--project', 'pets', '--to', '3.1', '--quiet'], tempRoot)
    const json = await runConvert(['--project', 'pets', '--to', '3.1', '--json'], tempRoot)

    assertEquals([quiet.code, quiet.stderr], [0, ''])
    assertEquals(Object.keys(JSON.parse(json.stdout)), ['from', 'to', 'notes', 'document'])

    const noSource = await runConvert(['--project', 'empty', '--to', '3.1'], tempRoot)

    assertEquals(noSource.code, 2)
    assertStringIncludes(noSource.stderr, 'project "empty" stores no schema source')

    // Only a folder directly under the root is a project: a path that leaves
    // the workspace reads no config.
    const outside = await runConvert(['--project', '../pets', '--to', '3.1'], tempRoot)

    assertEquals(outside.code, 2)
    assertStringIncludes(outside.stderr, 'there is no project "../pets"')
  })
})
