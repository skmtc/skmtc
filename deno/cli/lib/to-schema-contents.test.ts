import { assertEquals, assertRejects } from '@std/assert'
import { stub, type Stub } from '@std/testing/mock'
import { isAbsolute } from '@std/path/is-absolute'
import { join } from '@std/path/join'
import { toSchemaContents, withOverlays } from '@/lib/to-schema-contents.ts'
import { DocumentError } from '@/lib/read-document.ts'
import { SchemaFile } from '@/lib/schema-file.ts'
import type { FileType, SchemaSource } from '@/lib/types.ts'

Deno.test('toSchemaContents', async t => {
  await t.step('should handle remote schema sources with JSON', async () => {
    let getFromSourceStub: Stub | undefined

    try {
      const mockContents = JSON.stringify({ openapi: '3.0.0' })
      const mockSchemaSource: SchemaSource = {
        type: 'remote',
        url: 'https://api.example.com/openapi.json'
      }
      const mockFileType: FileType = 'json'

      getFromSourceStub = stub(SchemaFile, 'getFromSource', () =>
        Promise.resolve({
          contents: mockContents,
          schemaSource: mockSchemaSource,
          fileType: mockFileType
        })
      )

      const result = await toSchemaContents('https://api.example.com/openapi.json')

      assertEquals(result.contents, mockContents)
      assertEquals(result.schemaSource, mockSchemaSource)
      assertEquals(result.fileType, 'json')
    } finally {
      getFromSourceStub?.restore()
    }
  })

  await t.step('should handle remote schema sources with YAML', async () => {
    let getFromSourceStub: Stub | undefined

    try {
      const mockContents = 'openapi: 3.0.0\n'
      const mockSchemaSource: SchemaSource = {
        type: 'remote',
        url: 'https://api.example.com/openapi.yaml'
      }
      const mockFileType: FileType = 'yaml'

      getFromSourceStub = stub(SchemaFile, 'getFromSource', () =>
        Promise.resolve({
          contents: mockContents,
          schemaSource: mockSchemaSource,
          fileType: mockFileType
        })
      )

      const result = await toSchemaContents('https://api.example.com/openapi.yaml')

      // A YAML schema goes on as JSON: see `withOverlays`.
      assertEquals(result.contents, '{"openapi":"3.0.0"}')
      assertEquals(result.schemaSource, mockSchemaSource)
      assertEquals(result.fileType, 'json')
    } finally {
      getFromSourceStub?.restore()
    }
  })

  await t.step('should preserve absolute paths for local schemas', async () => {
    let getFromSourceStub: Stub | undefined

    try {
      const absolutePath = '/absolute/path/to/openapi.json'
      const mockContents = JSON.stringify({ openapi: '3.0.0' })
      const mockSchemaSource: SchemaSource = {
        type: 'local',
        path: absolutePath
      }
      const mockFileType: FileType = 'json'

      getFromSourceStub = stub(SchemaFile, 'getFromSource', () =>
        Promise.resolve({
          contents: mockContents,
          schemaSource: mockSchemaSource,
          fileType: mockFileType
        })
      )

      const result = await toSchemaContents(absolutePath)

      assertEquals(result.contents, mockContents)
      assertEquals(result.schemaSource.type, 'local')
      if (result.schemaSource.type === 'local') {
        assertEquals(result.schemaSource.path, absolutePath)
      }
      assertEquals(result.fileType, 'json')
    } finally {
      getFromSourceStub?.restore()
    }
  })

  await t.step('should convert relative paths to absolute for local schemas', async () => {
    let getFromSourceStub: Stub | undefined

    try {
      const relativePath = 'schemas/openapi.json'
      const mockContents = JSON.stringify({ openapi: '3.0.0' })
      const mockFileType: FileType = 'json'

      // Mock will receive the converted absolute path
      getFromSourceStub = stub(SchemaFile, 'getFromSource', (schemaSource: SchemaSource) => {
        // Verify that the path was converted to absolute
        if (schemaSource.type === 'local') {
          // Path should now be absolute, in the host's own spelling
          assertEquals(isAbsolute(schemaSource.path), true)
          assertEquals(schemaSource.path.includes(join('schemas', 'openapi.json')), true)
        }

        return Promise.resolve({
          contents: mockContents,
          schemaSource,
          fileType: mockFileType
        })
      })

      const result = await toSchemaContents(relativePath)

      assertEquals(result.contents, mockContents)
      assertEquals(result.schemaSource.type, 'local')
      if (result.schemaSource.type === 'local') {
        // Verify path is now absolute, in the host's own spelling
        assertEquals(isAbsolute(result.schemaSource.path), true)
        assertEquals(result.schemaSource.path.includes(join('schemas', 'openapi.json')), true)
      }
      assertEquals(result.fileType, 'json')
    } finally {
      getFromSourceStub?.restore()
    }
  })

  await t.step('should handle YAML files with local paths', async () => {
    let getFromSourceStub: Stub | undefined

    try {
      const absolutePath = '/absolute/path/to/openapi.yaml'
      const mockContents = 'openapi: 3.0.0\n'
      const mockSchemaSource: SchemaSource = {
        type: 'local',
        path: absolutePath
      }
      const mockFileType: FileType = 'yaml'

      getFromSourceStub = stub(SchemaFile, 'getFromSource', () =>
        Promise.resolve({
          contents: mockContents,
          schemaSource: mockSchemaSource,
          fileType: mockFileType
        })
      )

      const result = await toSchemaContents(absolutePath)

      assertEquals(result.contents, '{"openapi":"3.0.0"}')
      assertEquals(result.fileType, 'json')
    } finally {
      getFromSourceStub?.restore()
    }
  })

  await t.step('should propagate errors from SchemaFile.getFromSource', async () => {
    let getFromSourceStub: Stub | undefined

    try {
      const errorMessage = 'Failed to fetch schema'

      getFromSourceStub = stub(SchemaFile, 'getFromSource', () =>
        Promise.reject(new Error(errorMessage))
      )

      await assertRejects(
        async () => await toSchemaContents('https://api.example.com/openapi.json'),
        Error,
        errorMessage
      )
    } finally {
      getFromSourceStub?.restore()
    }
  })

  await t.step('should handle HTTP URLs (not just HTTPS)', async () => {
    let getFromSourceStub: Stub | undefined

    try {
      const mockContents = JSON.stringify({ openapi: '3.0.0' })
      const mockSchemaSource: SchemaSource = {
        type: 'remote',
        url: 'http://api.example.com/openapi.json'
      }
      const mockFileType: FileType = 'json'

      getFromSourceStub = stub(SchemaFile, 'getFromSource', () =>
        Promise.resolve({
          contents: mockContents,
          schemaSource: mockSchemaSource,
          fileType: mockFileType
        })
      )

      const result = await toSchemaContents('http://api.example.com/openapi.json')

      assertEquals(result.schemaSource.type, 'remote')
      if (result.schemaSource.type === 'remote') {
        assertEquals(result.schemaSource.url, 'http://api.example.com/openapi.json')
      }
    } finally {
      getFromSourceStub?.restore()
    }
  })

  await t.step('should handle empty relative paths', async () => {
    let getFromSourceStub: Stub | undefined

    try {
      const relativePath = ''
      const mockContents = JSON.stringify({ openapi: '3.0.0' })
      const mockFileType: FileType = 'json'

      getFromSourceStub = stub(SchemaFile, 'getFromSource', (schemaSource: SchemaSource) => {
        return Promise.resolve({
          contents: mockContents,
          schemaSource,
          fileType: mockFileType
        })
      })

      const result = await toSchemaContents(relativePath)

      assertEquals(result.contents, mockContents)
      assertEquals(result.schemaSource.type, 'local')
    } finally {
      getFromSourceStub?.restore()
    }
  })
})

Deno.test('withOverlays gives a YAML schema as JSON, read as YAML 1.2, with no overlays too', async () => {
  const schemaSource: SchemaSource = { type: 'local', path: '/schema.yaml' }

  const schema = await withOverlays({
    contents: 'openapi: 3.1.0\nx-date: 2024-01-15\nx-old: 017\n',
    fileType: 'yaml',
    schemaSource
  })

  // What a deployed stack gets: it reads YAML with another parser.
  assertEquals(schema, {
    contents: '{"openapi":"3.1.0","x-date":"2024-01-15","x-old":17}',
    fileType: 'json',
    schemaSource
  })

  const json = { contents: '{"openapi":"3.1.0"}', fileType: 'json' as const, schemaSource }

  assertEquals(await withOverlays(json), json)
})

Deno.test('withOverlays refuses a YAML schema that cannot be read, with the line', async () => {
  const error = await assertRejects(
    () =>
      withOverlays({
        contents: 'openapi: 3.1.0\nopenapi: 3.0.3\n',
        fileType: 'yaml',
        schemaSource: { type: 'local', path: '/schema.yaml' }
      }),
    DocumentError
  )

  assertEquals(error.message, 'could not read the schema: Duplicate key: openapi (line 2)')
})
