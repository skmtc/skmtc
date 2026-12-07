import { assertEquals, assertRejects, assertStringIncludes } from '@std/assert'
import { SchemaFile, toSchemaSource } from '@/lib/schema-file.ts'
import { join } from '@std/path/join'
import { ensureDir } from '@std/fs/ensure-dir'
import { homedir } from 'node:os'

Deno.test('toSchemaSource - identifies HTTP URLs as remote', () => {
  const source = toSchemaSource('http://example.com/schema.json')

  assertEquals(source.type, 'remote')
  if (source.type === 'remote') {
    assertEquals(source.url, 'http://example.com/schema.json')
  }
})

Deno.test('toSchemaSource - identifies HTTPS URLs as remote', () => {
  const source = toSchemaSource('https://example.com/openapi.yaml')

  assertEquals(source.type, 'remote')
  if (source.type === 'remote') {
    assertEquals(source.url, 'https://example.com/openapi.yaml')
  }
})

Deno.test('toSchemaSource - identifies local paths', () => {
  const source = toSchemaSource('./schema.json')

  assertEquals(source.type, 'local')
  if (source.type === 'local') {
    assertEquals(source.path, './schema.json')
  }
})

Deno.test('toSchemaSource - handles absolute local paths', () => {
  const source = toSchemaSource('/absolute/path/to/schema.yaml')

  assertEquals(source.type, 'local')
  if (source.type === 'local') {
    assertEquals(source.path, '/absolute/path/to/schema.yaml')
  }
})

Deno.test('toSchemaSource - handles relative paths with parent references', () => {
  const source = toSchemaSource('../schemas/openapi.json')

  assertEquals(source.type, 'local')
  if (source.type === 'local') {
    assertEquals(source.path, '../schemas/openapi.json')
  }
})

// Tests for SchemaFile class
Deno.test('SchemaFile.create - returns instance with null values', () => {
  const schemaFile = SchemaFile.create()

  assertEquals(schemaFile.contents, null)
  assertEquals(schemaFile.schemaSource, null)
  assertEquals(schemaFile.fileType, null)
})

Deno.test('SchemaFile.openFromSource - opens local JSON file', async () => {
  const tempDir = await Deno.makeTempDir()

  try {
    const filePath = join(tempDir, 'schema.json')
    const contents = JSON.stringify({ openapi: '3.0.0' })
    await Deno.writeTextFile(filePath, contents)

    const schemaFile = await SchemaFile.openFromSource(filePath)

    assertEquals(schemaFile.contents, contents)
    assertEquals(schemaFile.fileType, 'json')
    assertEquals(schemaFile.schemaSource?.type, 'local')
  } finally {
    await Deno.remove(tempDir, { recursive: true })
  }
})

Deno.test('SchemaFile.openFromSource - opens local YAML file', async () => {
  const tempDir = await Deno.makeTempDir()

  try {
    const filePath = join(tempDir, 'schema.yaml')
    const contents = 'openapi: 3.0.0'
    await Deno.writeTextFile(filePath, contents)

    const schemaFile = await SchemaFile.openFromSource(filePath)

    assertEquals(schemaFile.contents, contents)
    assertEquals(schemaFile.fileType, 'yaml')
    assertEquals(schemaFile.schemaSource?.type, 'local')
  } finally {
    await Deno.remove(tempDir, { recursive: true })
  }
})

Deno.test('SchemaFile.openFromSource - handles .yml extension', async () => {
  const tempDir = await Deno.makeTempDir()

  try {
    const filePath = join(tempDir, 'schema.yml')
    const contents = 'openapi: 3.0.0'
    await Deno.writeTextFile(filePath, contents)

    const schemaFile = await SchemaFile.openFromSource(filePath)

    assertEquals(schemaFile.fileType, 'yaml')
  } finally {
    await Deno.remove(tempDir, { recursive: true })
  }
})

Deno.test('SchemaFile.getFromSource - rejects unsupported file extension', async () => {
  const tempDir = await Deno.makeTempDir()

  try {
    const filePath = join(tempDir, 'schema.txt')
    await Deno.writeTextFile(filePath, 'test content')

    const source = { type: 'local' as const, path: filePath }

    await assertRejects(
      async () => {
        await SchemaFile.getFromSource(source)
      },
      Error,
      'Schema file extension not recognized'
    )
  } finally {
    await Deno.remove(tempDir, { recursive: true })
  }
})

Deno.test('SchemaFile.getFromSource - handles local JSON correctly', async () => {
  const tempDir = await Deno.makeTempDir()

  try {
    const filePath = join(tempDir, 'test.json')
    const jsonContent = '{"test": "data"}'
    await Deno.writeTextFile(filePath, jsonContent)

    const source = { type: 'local' as const, path: filePath }
    const result = await SchemaFile.getFromSource(source)

    assertEquals(result.contents, jsonContent)
    assertEquals(result.fileType, 'json')
  } finally {
    await Deno.remove(tempDir, { recursive: true })
  }
})

Deno.test('SchemaFile.getFromSource - handles local YAML correctly', async () => {
  const tempDir = await Deno.makeTempDir()

  try {
    const filePath = join(tempDir, 'test.yaml')
    const yamlContent = 'test: data'
    await Deno.writeTextFile(filePath, yamlContent)

    const source = { type: 'local' as const, path: filePath }
    const result = await SchemaFile.getFromSource(source)

    assertEquals(result.contents, yamlContent)
    assertEquals(result.fileType, 'yaml')
  } finally {
    await Deno.remove(tempDir, { recursive: true })
  }
})

Deno.test('SchemaFile.openFromSource - returns consistent schemaSource', async () => {
  const tempDir = await Deno.makeTempDir()

  try {
    const filePath = join(tempDir, 'schema.json')
    await Deno.writeTextFile(filePath, '{}')

    const schemaFile = await SchemaFile.openFromSource(filePath)

    assertEquals(schemaFile.schemaSource?.type, 'local')
    if (schemaFile.schemaSource?.type === 'local') {
      // Should be the absolute resolved path
      assertEquals(schemaFile.schemaSource.path.includes(filePath), true)
    }
  } finally {
    await Deno.remove(tempDir, { recursive: true })
  }
})

/** Serves `respond` on a free local port for the duration of `body`. */
const withSchemaServer = async (
  respond: (request: Request) => Response,
  body: (origin: string) => Promise<void>
) => {
  const server = Deno.serve({ port: 0, hostname: '127.0.0.1', onListen: () => {} }, respond)
  try {
    await body(`http://127.0.0.1:${server.addr.port}`)
  } finally {
    await server.shutdown()
  }
}

Deno.test('SchemaFile.getFromSource - a remote 404 fails with the URL and the status', async () => {
  // The body is a valid schema, so only the status check can refuse it.
  await withSchemaServer(
    () => new Response(JSON.stringify({ openapi: '3.0.0' }), { status: 404 }),
    async origin => {
      const url = `${origin}/openapi.json`

      await assertRejects(
        () => SchemaFile.getFromSource({ type: 'remote', url }),
        Error,
        `could not fetch the schema from ${url}: 404 Not Found`
      )
    }
  )
})

Deno.test('SchemaFile.getFromSource - a remote 200 with an HTML body fails with the URL', async () => {
  await withSchemaServer(
    () =>
      new Response('<html><body><h1>Sign in</h1></body></html>', {
        headers: { 'content-type': 'text/html' }
      }),
    async origin => {
      const url = `${origin}/openapi.json`

      await assertRejects(
        () => SchemaFile.getFromSource({ type: 'remote', url }),
        Error,
        `the answer from ${url} is not a schema`
      )
    }
  )
})

Deno.test('SchemaFile.getFromSource - a remote 200 HTML page at a URL with no extension fails with the URL', async () => {
  await withSchemaServer(
    () =>
      new Response('<html><body><h1>Sign in</h1></body></html>', {
        headers: { 'content-type': 'text/html' }
      }),
    async origin => {
      const url = `${origin}/api/schema`

      await assertRejects(
        () => SchemaFile.getFromSource({ type: 'remote', url }),
        Error,
        `for remote source ${url}:`
      )
    }
  )
})

Deno.test('SchemaFile.getFromSource - a remote 200 whose object has no openapi or swagger field fails', async () => {
  await withSchemaServer(
    () => new Response('status: ok\n'),
    async origin => {
      const url = `${origin}/openapi.yaml`

      await assertRejects(
        () => SchemaFile.getFromSource({ type: 'remote', url }),
        Error,
        `the answer from ${url} is not a schema`
      )
    }
  )
})

Deno.test('SchemaFile.getFromSource - a remote 200 schema is read as before', async () => {
  const json = JSON.stringify({ openapi: '3.0.0', info: { title: 'A', version: '1' }, paths: {} })
  const yaml = 'swagger: "2.0"\ninfo:\n  title: A\n  version: "1"\npaths: {}\n'

  await withSchemaServer(
    request => {
      const { pathname } = new URL(request.url)
      if (pathname === '/openapi.json') return new Response(json)
      return new Response(yaml)
    },
    async origin => {
      const jsonResult = await SchemaFile.getFromSource({
        type: 'remote',
        url: `${origin}/openapi.json`
      })
      assertEquals(jsonResult.contents, json)
      assertEquals(jsonResult.fileType, 'json')

      const yamlResult = await SchemaFile.getFromSource({
        type: 'remote',
        url: `${origin}/swagger.yaml`
      })
      assertEquals(yamlResult.contents, yaml)
      assertEquals(yamlResult.fileType, 'yaml')
    }
  )
})

// GraphQL input was removed: its SDL files and media type are unsupported sources.
Deno.test('SchemaFile.getFromSource - a local GraphQL SDL file fails: only OpenAPI is supported', async () => {
  const tempDir = await Deno.makeTempDir()

  try {
    for (const name of ['schema.graphql', 'schema.gql', 'schema.graphqls']) {
      const path = join(tempDir, name)
      await Deno.writeTextFile(path, 'type Query { me: String }')

      await assertRejects(
        () => SchemaFile.getFromSource({ type: 'local', path }),
        Error,
        `Schema file extension not recognized (only OpenAPI is supported: expected .json, .yaml, or .yml): ${path}`
      )
    }
  } finally {
    await Deno.remove(tempDir, { recursive: true })
  }
})

// GraphQL input was removed: an application/graphql answer is not read.
Deno.test('SchemaFile.getFromSource - an application/graphql answer fails: only OpenAPI is supported', async () => {
  await withSchemaServer(
    () =>
      new Response('type Query { me: String }', {
        headers: { 'content-type': 'application/graphql' }
      }),
    async origin => {
      const url = `${origin}/schema`

      const error = await assertRejects(
        () => SchemaFile.getFromSource({ type: 'remote', url }),
        Error,
        `for remote source ${url}:`
      )
      assertStringIncludes(error.message, 'Only OpenAPI is supported.')
    }
  )
})

// GraphQL input was removed: schema.graphql is no longer a default schema location.
Deno.test('SchemaFile.openFromProject - a project whose only default schema file is schema.graphql has no schema file', async () => {
  const tempRoot = await Deno.makeTempDir({ dir: homedir(), prefix: 'schema-file-' })
  const previousCwd = Deno.cwd()

  try {
    await ensureDir(join(tempRoot, '.skmtc', 'my-api'))
    await Deno.writeTextFile(
      join(tempRoot, '.skmtc', 'my-api', 'schema.graphql'),
      'type Query { me: String }'
    )
    Deno.chdir(tempRoot)

    const schemaFile = await SchemaFile.openFromProject('my-api', undefined)

    assertEquals(schemaFile.contents, null)
    assertEquals(schemaFile.schemaSource, null)
    assertEquals(schemaFile.fileType, null)
  } finally {
    Deno.chdir(previousCwd)
    await Deno.remove(tempRoot, { recursive: true })
  }
})

Deno.test('SchemaFile.getFromSource - a remote YAML body that cannot be read fails with the cause and its line', async () => {
  await withSchemaServer(
    () => new Response('openapi: 3.1.0\ninfo: {}\ninfo: {}\n', { headers: { 'content-type': 'application/yaml' } }),
    async origin => {
      const url = `${origin}/openapi.yaml`

      await assertRejects(
        () => SchemaFile.getFromSource({ type: 'remote', url }),
        Error,
        `the answer from ${url} is not a schema: Duplicate key: info (line 3)`
      )
    }
  )
})
