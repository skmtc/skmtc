import type { GetRefFn, ReferenceObject, SchemaObject } from './types.ts'
import { normalizeMergeMember } from '@/parse/v3-1/schema/normalize-schema-shape.ts'
import { assertEquals } from '@std/assert/equals'
import { mergeCrossProduct, mergeUnion } from './merge-union.ts'
import type { MergeSystem } from './types.ts'
const strict = (): MergeSystem => ({ allOf: 'strict', replaced: new Set() })


const getRef = (ref: ReferenceObject): SchemaObject => {
  if (ref.$ref === '#/components/schemas/File') {
    return {
      oneOf: [
        {
          type: 'object',
          required: ['content'],
          properties: {
            content: {
              type: 'string'
            },
            encoding: {
              $ref: '#/components/schemas/Encoding'
            }
          }
        },
        {
          type: 'object',
          required: ['gitSha1'],
          properties: {
            gitSha1: {
              type: 'string'
            }
          }
        }
      ]
    }
  }
  if (ref.$ref === '#/components/schemas/Encoding') {
    return {
      type: 'string',
      enum: ['utf-8', 'base64']
    }
  }
  if (ref.$ref === '#/components/schemas/Symlink') {
    return {
      type: 'object',
      required: ['target'],
      properties: {
        target: {
          type: 'string'
        }
      },
      additionalProperties: false
    }
  }
  throw new Error(`Unknown ref: ${JSON.stringify(ref)}`)
}

const input: SchemaObject = {
  oneOf: [
    {
      allOf: [
        {
          $ref: '#/components/schemas/File'
        },
        {
          type: 'object',
          required: ['type'],
          properties: {
            type: {
              type: 'string',
              enum: ['file']
            }
          }
        }
      ]
    },
    {
      allOf: [
        {
          $ref: '#/components/schemas/Symlink'
        },
        {
          type: 'object',
          required: ['type'],
          properties: {
            type: {
              type: 'string',
              enum: ['symlink']
            }
          }
        }
      ]
    }
  ],
  discriminator: {
    propertyName: 'type'
  }
}

const expected: SchemaObject = {
  oneOf: [
    {
      type: 'object',
      required: ['content', 'type'],
      properties: {
        content: {
          type: 'string'
        },
        encoding: {
          $ref: '#/components/schemas/Encoding'
        },
        type: {
          type: 'string',
          enum: ['file']
        }
      }
    },
    {
      type: 'object',
      required: ['gitSha1', 'type'],
      properties: {
        gitSha1: {
          type: 'string'
        },
        type: {
          type: 'string',
          enum: ['file']
        }
      }
    },
    {
      type: 'object',
      required: ['target', 'type'],
      properties: {
        target: {
          type: 'string'
        },
        type: {
          type: 'string',
          enum: ['symlink']
        }
      },
      additionalProperties: false
    }
  ],
  discriminator: {
    propertyName: 'type'
  }
}

Deno.test('mergeAllOf - with top-level oneOf', () => {
  const result = mergeUnion({
    schema: input,
    getRef,
    normalize: normalizeMergeMember,
    system: strict(),
    groupType: 'oneOf'
  })

  assertEquals(result, expected)
})

Deno.test('mergeUnion - simple oneOf', () => {
  const mockGetRef: GetRefFn = () => ({})

  const input: SchemaObject = {
    oneOf: [
      {
        properties: {
          prompt: {
            description: 'The input text prompt for the model to generate a response.',
            minLength: 1,
            type: 'string'
          }
        },
        required: ['prompt'],
        title: 'Prompt'
      },
      {
        properties: {
          messages: {
            description: 'An array of message objects representing the conversation history.',
            items: {
              properties: {
                content: {
                  description: 'The content of the message as a string.',
                  type: 'string'
                },
                role: {
                  description:
                    "The role of the message sender (e.g., 'user', 'assistant', 'system', 'tool').",
                  type: 'string'
                }
              },
              required: ['role', 'content'],
              type: 'object'
            },
            type: 'array'
          }
        },
        required: ['messages'],
        title: 'Messages'
      }
    ],
    type: 'object'
  }

  const result = mergeUnion({
    schema: input,
    getRef: mockGetRef,
    normalize: normalizeMergeMember,
    system: strict(),
    groupType: 'oneOf'
  })

  assertEquals(result, {
    oneOf: [
      {
        properties: {
          prompt: {
            description: 'The input text prompt for the model to generate a response.',
            minLength: 1,
            type: 'string'
          }
        },
        required: ['prompt'],
        title: 'Prompt',
        type: 'object'
      },
      {
        properties: {
          messages: {
            description: 'An array of message objects representing the conversation history.',
            items: {
              properties: {
                content: {
                  description: 'The content of the message as a string.',
                  type: 'string'
                },
                role: {
                  description:
                    "The role of the message sender (e.g., 'user', 'assistant', 'system', 'tool').",
                  type: 'string'
                }
              },
              required: ['role', 'content'],
              type: 'object'
            },
            type: 'array'
          }
        },
        required: ['messages'],
        title: 'Messages',
        type: 'object'
      }
    ]
  })
})

Deno.test('mergeCrossProduct - a group member keeps its sibling keys', () => {
  const mockGetRef: GetRefFn = () => ({})

  // A 3.1 `type: ['string', 'number', 'null']` with `minLength` normalizes
  // to this shape: a `oneOf` of the bare types with the siblings beside it.
  const multiType: SchemaObject = {
    oneOf: [{ type: 'string' }, { type: 'number' }],
    minLength: 2,
    nullable: true
  }

  const result = mergeCrossProduct({
    first: { oneOf: [{ type: 'string' }, { type: 'number' }] },
    second: multiType,
    getRef: mockGetRef,
    normalize: normalizeMergeMember,
    system: strict(),
    groupType: 'oneOf'
  })

  assertEquals(result, {
    oneOf: [
      { type: 'string', minLength: 2 },
      { type: 'number', minLength: 2 }
    ],
    nullable: true
  })
})

Deno.test('mergeUnion - a nested nullable group keeps the union nullable', () => {
  const mockGetRef: GetRefFn = () => ({})

  // `type: ['string', 'number', 'null']` normalizes to this nested group.
  const input: SchemaObject = {
    oneOf: [
      { oneOf: [{ type: 'string' }, { type: 'number' }], nullable: true },
      { type: 'boolean' }
    ]
  }

  const result = mergeUnion({
    schema: input,
    getRef: mockGetRef,
    normalize: normalizeMergeMember,
    system: strict(),
    groupType: 'oneOf'
  })

  assertEquals(result, {
    oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }],
    nullable: true
  })
})

Deno.test('mergeUnion - a group sibling key leaves $ref members unresolved', () => {
  const failingGetRef: GetRefFn = ref => {
    throw new Error(`getRef must not be called — $ref must be preserved: ${ref.$ref}`)
  }

  const input: SchemaObject = {
    oneOf: [
      {
        type: 'object',
        oneOf: [{ $ref: '#/components/schemas/Cat' }, { $ref: '#/components/schemas/Dog' }]
      },
      { type: 'string' }
    ]
  }

  const result = mergeUnion({
    schema: input,
    getRef: failingGetRef,
    normalize: normalizeMergeMember,
    system: strict(),
    groupType: 'oneOf'
  })

  assertEquals(result, {
    oneOf: [
      { $ref: '#/components/schemas/Cat' },
      { $ref: '#/components/schemas/Dog' },
      { type: 'string' }
    ]
  })
})

// Union-level metadata (description/title/…) must stay on the union, not be
// merged into members — merging it in would resolve the $ref members and lose
// their names. getRef throws so any resolution attempt fails the test.
Deno.test('mergeUnion - metadata stays on the union; $ref members preserved', () => {
  const failingGetRef: GetRefFn = ref => {
    throw new Error(`getRef must not be called — $ref must be preserved: ${ref.$ref}`)
  }

  const input: SchemaObject = {
    description: 'Where a widget came from.',
    title: 'WidgetSource',
    anyOf: [
      { $ref: '#/components/schemas/WidgetUrlSource' },
      { $ref: '#/components/schemas/WidgetFileSource' }
    ]
  }

  const result = mergeUnion({
    schema: input,
    getRef: failingGetRef,
    normalize: normalizeMergeMember,
    system: strict(),
    groupType: 'anyOf'
  })

  assertEquals(result, {
    description: 'Where a widget came from.',
    title: 'WidgetSource',
    anyOf: [
      { $ref: '#/components/schemas/WidgetUrlSource' },
      { $ref: '#/components/schemas/WidgetFileSource' }
    ]
  })
})

const pets: Record<string, SchemaObject> = {
  '#/components/schemas/Cat': { type: 'object', required: ['name'], properties: { name: { type: 'string' } } },
  // No `type` of its own: the `type` next to the union changes it.
  '#/components/schemas/Dog': { properties: { bark: { type: 'boolean' } } }
}

const toPet: GetRefFn = ref => pets[ref.$ref]

// The trap: the merge read each target in place of its `$ref`, so the union
// lost the name of every member (#679).
Deno.test('mergeUnion - a $ref member that the keywords next to the union do not change stays a $ref', () => {
  const result = mergeUnion({
    schema: {
      type: 'object',
      required: ['name'],
      oneOf: [{ $ref: '#/components/schemas/Cat' }, { $ref: '#/components/schemas/Dog' }]
    },
    getRef: toPet,
    normalize: normalizeMergeMember,
    system: strict(),
    groupType: 'oneOf'
  })

  assertEquals(result, {
    oneOf: [
      { $ref: '#/components/schemas/Cat' },
      { type: 'object', required: ['name'], properties: { bark: { type: 'boolean' } } }
    ]
  })
})

Deno.test('mergeUnion - properties next to the union change each $ref member: every member is the merged schema', () => {
  const result = mergeUnion({
    schema: {
      type: 'object',
      properties: { id: { type: 'string' } },
      anyOf: [{ $ref: '#/components/schemas/Cat' }]
    },
    getRef: toPet,
    normalize: normalizeMergeMember,
    system: strict(),
    groupType: 'anyOf'
  })

  assertEquals(result, {
    anyOf: [
      {
        type: 'object',
        required: ['name'],
        properties: { id: { type: 'string' }, name: { type: 'string' } }
      }
    ]
  })
})

const colors: Record<string, SchemaObject> = {
  '#/components/schemas/Color': { type: 'string', enum: ['red', 'blue'] },
  '#/components/schemas/Shade': { type: 'string', enum: ['red', 'blue', 'green'] }
}

const toColor: GetRefFn = ref => colors[ref.$ref]

// The trap: `enum` was compared as a list, so `Color` was a copy.
Deno.test('mergeUnion - an enum next to the union with the values of a $ref member in another order: the member stays a $ref', () => {
  const result = mergeUnion({
    schema: {
      type: 'string',
      enum: ['blue', 'red'],
      oneOf: [{ $ref: '#/components/schemas/Color' }, { $ref: '#/components/schemas/Shade' }]
    },
    getRef: toColor,
    normalize: normalizeMergeMember,
    system: strict(),
    groupType: 'oneOf'
  })

  assertEquals(result, {
    oneOf: [{ $ref: '#/components/schemas/Color' }, { type: 'string', enum: ['blue', 'red'] }]
  })
})
