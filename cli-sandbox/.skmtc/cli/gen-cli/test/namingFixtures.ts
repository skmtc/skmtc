/**
 * Body models with awkward refNames, for the model naming of the project's
 * gen-zod and gen-typescript clones. Each model is a union that holds a list
 * of itself, with no object property on the way, so it renders `z.lazy` and
 * gets both a zod schema and gen-typescript's type for the `z.ZodType<…>`
 * annotation.
 */
import type { OpenAPIV3 } from 'openapi-types'
import { toDocumentObject } from './support.ts'

/** A JSON pointer to the component schema `refName`. */
const pointer = (refName: string): string =>
  `#/components/schemas/${refName.replaceAll('~', '~0').replaceAll('/', '~1')}`

const toNamingDocument = (refNames: string[], name: string): OpenAPIV3.Document =>
  toDocumentObject({
    openapi: '3.0.3',
    info: { title: 'Naming', version: '1' },
    paths: Object.fromEntries(refNames.map((refName, index) => [`/models/m${index}`, {
      post: {
        summary: `Create ${refName}`,
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: pointer(refName) } } } },
        responses: { '200': { description: 'OK' } },
      },
    }])),
    components: {
      schemas: Object.fromEntries(refNames.map((refName) => [refName, {
        oneOf: [
          { type: 'object', properties: { label: { type: 'string' } } },
          { type: 'array', items: { $ref: pointer(refName) } },
        ],
      }])),
    },
  }, name)

/** Each refName with the file, schema name and type name the clones give it. */
export const namedModels = [
  // A name cannot start with a digit; the type gets `Type`, as capitalizing
  // changes nothing and the schema and type share one file.
  { refName: '2fa', file: '2fa', schema: '_2fa', type: '_2faType' },
  { refName: '_user', file: '_user', schema: '_user', type: '_userType' },
  // A reserved word.
  { refName: 'class', file: 'class', schema: 'classValue', type: 'Class' },
  // Both in Cloudflare's document: upstream's camelCase gave them one name.
  { refName: 'stream_watermarkAtUpload', file: 'stream_watermarkAtUpload', schema: 'stream_watermarkAtUpload', type: 'Stream_watermarkAtUpload' },
  { refName: 'stream_watermark_at_upload', file: 'stream_watermark_at_upload', schema: 'stream_watermark_at_upload', type: 'Stream_watermark_at_upload' },
  // Outside what OpenAPI allows in a component name, but found in documents.
  { refName: 'Pet<T>', file: 'Pet_T_', schema: 'petT', type: 'PetT' },
  { refName: 'with:colon', file: 'with_colon', schema: 'withColon', type: 'WithColon' },
  { refName: 'Foo Bar', file: 'Foo_Bar', schema: 'fooBar', type: 'FooBar' },
  { refName: 'größe', file: 'größe', schema: 'größe', type: 'Größe' },
]

export const namingDocument = toNamingDocument(namedModels.map(({ refName }) => refName), 'namingDocument')

/** Two refNames whose files differ only in case. */
export const caseClashDocument = toNamingDocument(['Foo', 'foo'], 'caseClashDocument')
