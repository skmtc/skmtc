import { assertEquals } from '@std/assert'
import { StackTrail } from '@skmtc/core/StackTrail'
import { toArtifacts } from '@skmtc/core/toArtifacts'
import type { OpenAPIV3 } from 'openapi-types'
import { mdTypesEntry } from '../src/mod.ts'

const document: OpenAPIV3.Document = {
  openapi: '3.0.3',
  info: { title: 'Pets', version: '1.0.0' },
  paths: {},
  components: {
    schemas: {
      Pet: { type: 'object', properties: { name: { type: 'string' } } }
    }
  }
}

// The trap: the entry is in every stack that inserts a type, and core gives it
// each component of the document. If it inserted them, a docs run would write
// a page for every component, and not only for the types a document links to.
Deno.test('the entry alone writes no file: a type is written where a document links to it', () => {
  const { artifacts, manifest } = toArtifacts({
    traceId: 'gen-md-types-entry',
    spanId: 'run',
    startAt: Date.now(),
    document: { type: 'oas', value: JSON.parse(JSON.stringify(document)) },
    settings: { basePath: '' },
    stackTrail: new StackTrail([]),
    silent: true,
    toGeneratorConfigMap: () => ({
      // @ts-expect-error - factory-emitted transform is monomorphic over Acc
      '@skmtc/gen-md-types': mdTypesEntry
    })
  })

  assertEquals(Object.keys(artifacts), [])
  assertEquals(JSON.stringify(manifest.results).includes('"error"'), false)
})
