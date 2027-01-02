/** The OpenAPI versions that the Cake Shop documents have. */
export type SiteVersion = '3.0' | '3.1' | '3.2'

/** The key of `x-skmtc-edge-case`: the id of the case that a site is for. */
export const TAG = 'x-skmtc-edge-case'

/**
 * One edge case as a part of a document: the smallest form that has the case.
 * Core's record test parses each site alone and states the result. Cake Shop
 * Full is Main with each site in it, so the test and the document cannot
 * say different things.
 */
export type Site = {
  /** The `id` of the case in the edge case list. */
  id: string
  /**
   * The component schemas of the site. `X` is the schema with the case. A
   * schema can refer to `X`, to a schema of {@link toSharedSchemas} and to
   * another schema of the site.
   */
  schemas?: (version: SiteVersion) => Record<string, unknown>
  /**
   * A part of a document, for a case that is not in a schema. The object with
   * the case has the tag {@link TAG}.
   */
  document?: (version: SiteVersion) => Record<string, unknown>
}

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })
const text = { type: 'string' }
const responses = { '200': { description: 'ok' } }

/** A JSON body or a JSON response with a schema. */
const json = (schema: unknown) => ({ content: { 'application/json': { schema } } })

/** An object with one property that one side does not send, and a property of each side. */
const oneSided = (keyword: 'readOnly' | 'writeOnly', name: string, required: boolean) => ({
  type: 'object',
  ...(required ? { required: [name] } : {}),
  properties: { [name]: { type: 'string', [keyword]: true }, label: text }
})

/** A schema of one type that allows `null`, as the version writes it. */
const orNull = (version: SiteVersion, type: string) =>
  version === '3.0' ? { type, nullable: true } : { type: [type, 'null'] }

/** The schemas that the sites refer to: an object, an object or null, and a number. */
export const toSharedSchemas = (version: SiteVersion): Record<string, unknown> => ({
  Obj: { type: 'object', properties: { a: text } },
  OrNull: { ...orNull(version, 'object'), properties: { a: text } },
  Num: { type: 'number' }
})

export const sites: Site[] = [
  {
    id: 'nullable-beside-single-allof',
    schemas: () => ({ X: { nullable: true, allOf: [ref('Obj')] } })
  },
  {
    id: 'allof-one-member-allows-null',
    schemas: () => ({ X: { allOf: [ref('OrNull'), { type: 'object', properties: { b: text } }] } })
  },
  {
    id: 'type-beside-kept-ref-to-nullable',
    schemas: version => ({
      X: {
        type: 'object',
        properties: { self: { allOf: [ref('X'), ref('Loop'), { type: 'object' }] } }
      },
      Loop: { ...orNull(version, 'object'), properties: { x: ref('X') } }
    })
  },
  {
    id: 'nullable-enum-without-null',
    schemas: version => ({ X: { ...orNull(version, 'string'), enum: ['a'] } })
  },
  {
    id: 'enum-null-without-nullable',
    schemas: () => ({ X: { type: 'string', enum: ['a', null] } })
  },
  {
    id: 'integer-enum-of-strings',
    schemas: () => ({ X: { type: 'integer', enum: ['1', '2'] } })
  },
  {
    id: 'nullable-beside-ref-3-0',
    schemas: () => ({ X: { ...ref('Obj'), nullable: true } })
  },
  {
    id: 'nullable-beside-ref-3-1',
    schemas: () => ({ X: { ...ref('Obj'), nullable: true } })
  },
  {
    id: 'nullable-beside-type-3-1',
    schemas: () => ({ X: { type: 'string', nullable: true } })
  },
  {
    id: 'null-type-member-3-0',
    schemas: () => ({ X: { oneOf: [ref('Obj'), { type: 'null' }] } })
  },
  {
    id: 'type-list-3-0',
    schemas: () => ({ X: { type: ['string', 'integer'] } })
  },
  {
    id: 'properties-without-type-3-0',
    schemas: () => ({ X: { properties: { a: text } } })
  },
  {
    id: 'properties-without-type-3-1',
    schemas: () => ({ X: { properties: { a: text } } })
  },
  {
    id: 'items-without-type',
    schemas: () => ({ X: { items: text } })
  },
  {
    id: 'string-keyword-without-type',
    schemas: () => ({ X: { pattern: 'a' } })
  },
  {
    id: 'required-without-type',
    schemas: () => ({ X: { required: ['a'] } })
  },
  {
    id: 'required-boolean',
    schemas: () => ({
      X: { type: 'object', properties: { a: { type: 'string', required: true } } }
    })
  },
  {
    id: 'default-string-on-number',
    schemas: () => ({ X: { type: 'integer', default: '1' } })
  },
  {
    id: 'const-3-0',
    schemas: () => ({ X: { type: 'string', const: 'a' } })
  },
  {
    id: 'numeric-exclusive-minimum-3-0',
    schemas: () => ({ X: { type: 'number', exclusiveMinimum: 1 } })
  },
  {
    id: 'additional-properties-false-beside-merging-allof',
    schemas: () => ({
      X: {
        allOf: [ref('Obj'), { type: 'object', properties: { b: text } }],
        additionalProperties: false
      }
    })
  },
  {
    id: 'additional-properties-false-beside-kept-ref-allof',
    schemas: () => ({
      X: {
        allOf: [ref('Base'), { type: 'object', properties: { b: text } }],
        additionalProperties: false
      },
      Base: { type: 'object', properties: { x: ref('X') } }
    })
  },
  {
    id: 'type-beside-single-allof-same-type',
    schemas: () => ({
      X: {
        type: 'object',
        properties: { self: { type: 'object', nullable: true, allOf: [ref('X')] } }
      }
    })
  },
  {
    id: 'type-beside-single-anyof-same-type',
    schemas: () => ({
      X: {
        type: 'object',
        properties: { self: { type: 'object', nullable: true, anyOf: [ref('X')] } }
      }
    })
  },
  {
    id: 'type-beside-single-allof-to-nullable',
    schemas: () => ({ X: { type: 'object', allOf: [ref('OrNull')] } })
  },
  {
    id: 'narrowing-type-beside-single-allof',
    schemas: () => ({ X: { type: 'integer', allOf: [ref('Num')] } })
  },
  {
    id: 'empty-union',
    schemas: () => ({ X: { oneOf: [] } })
  },
  {
    id: 'union-member-left-out',
    schemas: () => ({
      X: { oneOf: [{ type: 'string', not: { type: 'string', enum: ['a'] } }, { type: 'boolean' }] }
    })
  },
  {
    id: 'keyword-of-another-type',
    schemas: () => ({ X: { type: 'string', minimum: 1 } })
  },
  {
    id: 'type-beside-union-excludes-member',
    schemas: () => ({
      X: { type: 'object', oneOf: [text, { type: 'object', properties: { a: text } }] }
    })
  },
  {
    id: 'type-beside-union-excludes-each-member',
    schemas: () => ({
      X: { type: 'object', oneOf: [text, { type: 'array', items: text }] }
    })
  },
  {
    id: 'not',
    schemas: () => ({ X: { type: 'string', not: { type: 'string', enum: ['a'] } } })
  },
  {
    id: 'keyword-with-no-form',
    schemas: () => ({ X: { type: 'object', patternProperties: { '^a': text } } })
  },
  {
    id: 'discriminator-without-union',
    schemas: () => ({
      X: { type: 'object', properties: { kind: text }, discriminator: { propertyName: 'kind' } }
    })
  },
  {
    id: 'unevaluated-properties-beside-allof',
    schemas: () => ({ X: { allOf: [ref('Obj')], unevaluatedProperties: false } })
  },
  {
    id: 'default-null-not-nullable',
    schemas: () => ({ X: { type: 'integer', default: null } })
  },
  {
    id: 'allof-members-of-two-types',
    schemas: () => ({ X: { allOf: [ref('Obj'), { type: 'string' }] } })
  },
  {
    id: 'allof-enums-share-no-value',
    schemas: () => ({
      X: {
        allOf: [
          { type: 'string', enum: ['a'] },
          { type: 'string', enum: ['b'] }
        ]
      }
    })
  },
  {
    id: 'schema-member-of-itself',
    schemas: () => ({
      X: { allOf: [ref('X'), { type: 'object', properties: { a: text } }] }
    })
  },
  {
    id: 'variant-extends-its-union',
    schemas: () => ({
      X: { type: 'object', properties: { kind: text }, oneOf: [ref('Variant')] },
      Variant: { allOf: [ref('X'), { type: 'object', properties: { b: text } }] }
    })
  },
  {
    id: 'required-cycle',
    schemas: () => ({ X: { type: 'object', required: ['next'], properties: { next: ref('X') } } })
  },
  {
    id: 'allof-member-leads-back',
    schemas: () => ({
      X: { allOf: [ref('Holder'), { type: 'object', properties: { b: text } }] },
      Holder: { type: 'object', properties: { x: ref('X') } }
    })
  },
  {
    id: 'ref-to-another-file',
    schemas: () => ({
      X: {
        type: 'object',
        properties: { cake: { $ref: './cakes.json#/components/schemas/Cake' } }
      }
    })
  },
  {
    id: 'callbacks',
    document: () => ({
      paths: {
        '/edge-cases/callbacks': {
          post: {
            [TAG]: 'callbacks',
            operationId: 'edgeCaseCallbacks',
            responses,
            callbacks: { onBaked: { '{$request.body#/url}': { post: { responses } } } }
          }
        }
      }
    })
  },
  {
    id: 'additional-operations',
    document: () => ({
      paths: {
        '/edge-cases/additional-operations': {
          [TAG]: 'additional-operations',
          additionalOperations: { COPY: { operationId: 'edgeCaseCopy', responses } }
        }
      }
    })
  },
  {
    id: 'mutual-tls',
    document: () => ({
      components: {
        securitySchemes: { EdgeCaseMutualTls: { [TAG]: 'mutual-tls', type: 'mutualTLS' } }
      }
    })
  },
  {
    id: 'binary-in-text-position',
    document: () => ({
      paths: {
        '/edge-cases/binary-in-text-position': {
          post: {
            [TAG]: 'binary-in-text-position',
            operationId: 'edgeCaseBinaryInTextPosition',
            requestBody: json({
              type: 'object',
              properties: { file: { type: 'string', format: 'binary' } }
            }),
            responses
          }
        }
      }
    })
  },
  {
    id: 'read-only-required-in-request',
    document: () => ({
      paths: {
        '/edge-cases/read-only-required-in-request': {
          post: {
            [TAG]: 'read-only-required-in-request',
            operationId: 'edgeCaseReadOnlyRequiredInRequest',
            requestBody: json(oneSided('readOnly', 'id', true)),
            responses
          }
        }
      }
    })
  },
  {
    id: 'read-only-in-request',
    document: () => ({
      paths: {
        '/edge-cases/read-only-in-request': {
          post: {
            [TAG]: 'read-only-in-request',
            operationId: 'edgeCaseReadOnlyInRequest',
            requestBody: json(oneSided('readOnly', 'id', false)),
            responses
          }
        }
      }
    })
  },
  {
    id: 'write-only-required-in-response',
    document: () => ({
      paths: {
        '/edge-cases/write-only-required-in-response': {
          get: {
            [TAG]: 'write-only-required-in-response',
            operationId: 'edgeCaseWriteOnlyRequiredInResponse',
            responses: { '200': { description: 'ok', ...json(oneSided('writeOnly', 'password', true)) } }
          }
        }
      }
    })
  },
  {
    id: 'write-only-in-response',
    document: () => ({
      paths: {
        '/edge-cases/write-only-in-response': {
          get: {
            [TAG]: 'write-only-in-response',
            operationId: 'edgeCaseWriteOnlyInResponse',
            responses: { '200': { description: 'ok', ...json(oneSided('writeOnly', 'password', false)) } }
          }
        }
      }
    })
  },
  {
    id: 'request-and-response-forms',
    document: () => ({
      paths: {
        '/edge-cases/request-and-response-forms': {
          post: {
            operationId: 'edgeCaseRequestAndResponseForms',
            requestBody: json(ref('EdgeCaseRequestAndResponseForms')),
            responses: {
              '200': { description: 'ok', ...json(ref('EdgeCaseRequestAndResponseForms')) }
            }
          }
        }
      },
      components: {
        schemas: {
          EdgeCaseRequestAndResponseForms: {
            [TAG]: 'request-and-response-forms',
            ...oneSided('readOnly', 'id', false)
          }
        }
      }
    })
  },
  {
    // The response refers to the schema of the request body by its path.
    id: 'ref-into-schema-with-forms',
    document: () => ({
      paths: {
        '/edge-cases/ref-into-schema-with-forms': {
          post: {
            [TAG]: 'ref-into-schema-with-forms',
            operationId: 'edgeCaseRefIntoSchemaWithForms',
            requestBody: json(oneSided('readOnly', 'id', false)),
            responses: {
              '200': {
                description: 'ok',
                ...json({
                  $ref: '#/paths/~1edge-cases~1ref-into-schema-with-forms/post/requestBody/content/application~1json/schema'
                })
              }
            }
          }
        }
      }
    })
  },
  {
    // A request uses the component, and so does a component that no operation uses.
    id: 'one-sided-component-used-without-side',
    document: () => ({
      paths: {
        '/edge-cases/one-sided-component-used-without-side': {
          post: {
            operationId: 'edgeCaseOneSidedComponentUsedWithoutSide',
            requestBody: json(ref('EdgeCaseOneSidedComponentUsedWithoutSide')),
            responses
          }
        }
      },
      components: {
        schemas: {
          EdgeCaseOneSidedComponentUsedWithoutSide: {
            [TAG]: 'one-sided-component-used-without-side',
            ...oneSided('readOnly', 'id', false)
          },
          EdgeCaseOneSidedComponentUsedWithoutSideHolder: {
            type: 'object',
            properties: { held: ref('EdgeCaseOneSidedComponentUsedWithoutSide') }
          }
        }
      }
    })
  },
  {
    id: 'required-of-one-sided-property-in-allof',
    document: () => ({
      paths: {
        '/edge-cases/required-of-one-sided-property-in-allof': {
          post: {
            operationId: 'edgeCaseRequiredOfOneSidedPropertyInAllof',
            requestBody: json(ref('EdgeCaseRequiredOfOneSidedPropertyInAllof')),
            responses
          }
        }
      },
      components: {
        schemas: {
          EdgeCaseRequiredOfOneSidedPropertyInAllof: {
            [TAG]: 'required-of-one-sided-property-in-allof',
            allOf: [
              oneSided('readOnly', 'id', false),
              { type: 'object', required: ['id', 'bark'], properties: { bark: text } }
            ]
          }
        }
      }
    })
  },
  {
    id: 'one-sided-property-redeclared-in-allof',
    document: () => ({
      paths: {
        '/edge-cases/one-sided-property-redeclared-in-allof': {
          post: {
            operationId: 'edgeCaseOneSidedPropertyRedeclaredInAllof',
            requestBody: json(ref('EdgeCaseOneSidedPropertyRedeclaredInAllof')),
            responses
          }
        }
      },
      components: {
        schemas: {
          EdgeCaseOneSidedPropertyRedeclaredInAllof: {
            [TAG]: 'one-sided-property-redeclared-in-allof',
            allOf: [
              { type: 'object', properties: { id: text, label: text } },
              { type: 'object', properties: { id: { readOnly: true }, bark: text } }
            ]
          }
        }
      }
    })
  },
  {
    id: 'one-sided-discriminator',
    document: () => ({
      paths: {
        '/edge-cases/one-sided-discriminator': {
          post: {
            operationId: 'edgeCaseOneSidedDiscriminator',
            requestBody: json(ref('EdgeCaseOneSidedDiscriminator')),
            responses
          }
        }
      },
      components: {
        schemas: {
          EdgeCaseOneSidedDiscriminator: {
            [TAG]: 'one-sided-discriminator',
            oneOf: [
              {
                type: 'object',
                required: ['kind'],
                properties: { kind: { type: 'string', enum: ['dog'], readOnly: true }, bark: text }
              },
              {
                type: 'object',
                required: ['kind'],
                properties: { kind: { type: 'string', enum: ['cat'], readOnly: true }, purr: text }
              }
            ],
            discriminator: { propertyName: 'kind' }
          }
        }
      }
    })
  }
]
