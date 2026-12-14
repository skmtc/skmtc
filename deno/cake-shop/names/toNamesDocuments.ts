import { Converter } from '@skmtc/openapi-down-convert'
import { isRecord, merge } from '../merge.ts'
import { type Pattern, PATTERN_TAG, patterns } from './patterns.ts'

/** `inline-object-body` as `inlineObjectBody`. */
const toCamelCase = (id: string) =>
  id
    .split('-')
    .map((word, index) => (index === 0 ? word : `${word.charAt(0).toUpperCase()}${word.slice(1)}`))
    .join('')

const INFO = {
  openapi: '3.1.0',
  info: {
    title: 'Cake Shop Names',
    version: '1.0.0',
    contact: { name: 'Skmtc', url: 'https://skmtc.dev' },
    description:
      'A valid document with the patterns that are hard to render: names that are no names in code, names that clash, and values with their own text in a request. Each pattern is in it once, with its name in `x-skmtc-pattern`.'
  },
  servers: [{ url: 'https://names.cakeshop.example' }]
}

/** The schema `subject` of a pattern with the tag, and its other schemas as they are. */
const toTaggedSchemas = (schemas: Record<string, unknown>, subject: string, id: string) =>
  Object.fromEntries(
    Object.entries(schemas).map(([name, schema]) => [
      name,
      name === subject && isRecord(schema) ? { [PATTERN_TAG]: id, ...schema } : schema
    ])
  )

/** The part of the document that one pattern adds. */
const toPatternPart = (pattern: Pattern): unknown => {
  if (pattern.kind === 'model') {
    return {
      components: { schemas: toTaggedSchemas(pattern.schemas, pattern.subject, pattern.id) }
    }
  }

  const operation = {
    operationId: toCamelCase(pattern.id),
    [PATTERN_TAG]: pattern.id,
    description: `${pattern.title}.`,
    ...pattern.operation
  }

  return merge(
    {
      paths: { [pattern.path]: { [pattern.method]: operation } },
      components: { schemas: pattern.schemas ?? {} }
    },
    pattern.document ?? {}
  )
}

/** The tags of an operation. */
const toTags = (operation: unknown): string[] =>
  isRecord(operation) && Array.isArray(operation.tags)
    ? operation.tags.filter(tag => typeof tag === 'string')
    : []

/** Each tag that an operation of the parts has, once, as an entry for the root of the document. */
const toTagList = (parts: unknown[]): unknown[] => {
  const tags = parts
    .flatMap(part => (isRecord(part) && isRecord(part.paths) ? Object.values(part.paths) : []))
    .flatMap(item => (isRecord(item) ? Object.values(item) : []))
    .flatMap(toTags)

  return [...new Set(tags)].map(name => ({ name }))
}

/** Cake Shop Names in OpenAPI 3.1: each pattern of the list, merged into one document. */
export const toNamesDocument = (): Record<string, unknown> => {
  const parts = patterns.map(toPatternPart)
  const document = parts.reduce(merge, { ...INFO, tags: toTagList(parts) })

  if (!isRecord(document)) {
    throw new Error('The patterns do not give a document')
  }

  return document
}

/**
 * The text of the three documents of Cake Shop Names, by file name. The 3.1
 * document is built from the patterns. The 3.0 document is the 3.1 document
 * through `@skmtc/openapi-down-convert`, and the 3.2 document is the 3.1
 * document with the version `3.2.0`.
 */
export const toNamesDocuments = (): Record<string, string> => {
  const source = toNamesDocument()

  const documents = {
    'names.3.0.json': new Converter(source, { deleteExampleWithId: true }).convert(),
    'names.3.1.json': source,
    'names.3.2.json': { ...source, openapi: '3.2.0' }
  }

  return Object.fromEntries(
    Object.entries(documents).map(([name, document]) => [
      name,
      `${JSON.stringify(document, null, 2)}\n`
    ])
  )
}
