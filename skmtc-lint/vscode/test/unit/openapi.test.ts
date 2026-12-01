import { describe, expect, it } from 'vitest'
import { getRuleDocs, mayBeOpenApi } from '@/openapi'

describe('mayBeOpenApi', () => {
  it('knows documents by their version key, wherever it is', () => {
    expect(mayBeOpenApi('openapi: 3.0.3\n')).toBe(true)
    expect(mayBeOpenApi('# a comment\nswagger: "2.0"\n')).toBe(true)
    expect(mayBeOpenApi('{"paths":{},"openapi":"3.1.0"}')).toBe(true)
    expect(mayBeOpenApi('{"info":{},\n  "openapi" : "3.1.0"}')).toBe(true)
  })

  it('leaves out files that only mention OpenAPI', () => {
    expect(mayBeOpenApi('apiVersion: v1\nkind: Deployment\n')).toBe(false)
    expect(mayBeOpenApi('dependencies:\n  openapi-typescript: 7.0.0\n')).toBe(false)
    expect(mayBeOpenApi('openapi: ./spec.yaml\n')).toBe(false)
    expect(mayBeOpenApi('{"myopenapi":"3.1.0"}')).toBe(false)
  })
})

describe('getRuleDocs', () => {
  it('links to a rule, whose heading can have another name', () => {
    expect(getRuleDocs('operation-operationId')).toMatch(/#operation-operationid$/)
    expect(getRuleDocs('no-$ref-siblings')).toMatch(/#no-ref-siblings$/)
    expect(getRuleDocs('oas3-callbacks-in-callbacks')).toMatch(/#oas3_callbacks_in_callbacks$/)
  })

  it('has no link for what is not a rule', () => {
    expect(getRuleDocs('parser')).toBeUndefined()
    expect(getRuleDocs('invalid-ref')).toBeUndefined()
    expect(getRuleDocs('ruleset')).toBeUndefined()
  })
})
