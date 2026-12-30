import { mockParseContext } from '@/test/mockParseContext.ts'
import type { OpenAPIV3 } from 'openapi-types'
import { toObject } from './toObject.ts'
import { assertEquals } from '@std/assert/equals'
import { OasObject } from '@/oas/object/Object.ts'
import { OasExternalDocs } from '@/oas/externalDocs/ExternalDocs.ts'
import { StackTrail } from '@/context/StackTrail.ts'
import { spy, assertSpyCalls } from '@std/testing/mock'
import { Present } from '@/dsl/Nothing.ts'
import { fillers } from '@/testing/mod.ts'
Deno.test('toObject - basic object type', () => {
  const stackTrail = new StackTrail(['TEST'])
  const schema: OpenAPIV3.SchemaObject = { type: 'object' }
  const oasObject = toObject({ value: schema, stackTrail, context: mockParseContext })

  assertEquals(oasObject, new OasObject(fillers.OasObject))
})

Deno.test('toObject - parses externalDocs', () => {
  const stackTrail = new StackTrail(['TEST'])
  const schema: OpenAPIV3.SchemaObject = {
    type: 'object',
    externalDocs: { url: 'https://docs.example.com', description: 'More' }
  }
  const oasObject = toObject({ value: schema, stackTrail, context: mockParseContext })

  assertEquals(
    oasObject,
    new OasObject({
      ...fillers.OasObject,
      externalDocs: new Present(new OasExternalDocs({ url: 'https://docs.example.com', description: new Present('More') }))
    })
  )
})

Deno.test('toObject - allows default:null on a nullable schema', () => {
  const stackTrail = new StackTrail(['TEST'])
  const schema: OpenAPIV3.SchemaObject = { type: 'object', nullable: true, default: null }
  const oasObject = toObject({ value: schema, stackTrail, context: mockParseContext })

  assertEquals(oasObject, new OasObject({ ...fillers.OasObject, nullable: true, default: new Present(null) }))
})

Deno.test('toObject - rejects null default on a non-nullable schema', () => {
  const stackTrail = new StackTrail(['TEST'])
  const contextSpy = spy(mockParseContext, 'logIssue')
  // Objects previously passed `default` through ungated; null is now stripped
  // and logged on a non-nullable schema.
  const schema: OpenAPIV3.SchemaObject = { type: 'object', default: null }
  const oasObject = toObject({ value: schema, stackTrail, context: mockParseContext })

  assertEquals(oasObject, new OasObject(fillers.OasObject))
  assertSpyCalls(contextSpy, 1)
  contextSpy.restore()
})

Deno.test('toObject - strips a non-object default and logs', () => {
  const stackTrail = new StackTrail(['TEST'])
  const contextSpy = spy(mockParseContext, 'logIssue')
  const schema: OpenAPIV3.SchemaObject = { type: 'object', default: 'nope' }
  const oasObject = toObject({ value: schema, stackTrail, context: mockParseContext })

  assertEquals(oasObject, new OasObject(fillers.OasObject))
  assertSpyCalls(contextSpy, 1)
  contextSpy.restore()
})
