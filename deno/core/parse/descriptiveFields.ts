import * as v from 'valibot'
import type { ParseContextType } from '@/context/parseTypes.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import { isPlainObject } from '@/parse/isPlainObject.ts'
import {
  oasExternalDocsData,
  type OasExternalDocsData
} from '@/oas/externalDocs/externalDocsTypes.ts'

// Tags, external docs, summaries and descriptions describe the document; they
// do not change how an operation renders. A malformed one is left out with a warning, and its
// parent is kept. An operation `tags` that is a string is read as one tag,
// also with a warning. A `summary` or `description` that is not a string is
// left out with a warning, and its object is kept. Shared by the 3.0, 3.1
// and 3.2 parsers.

export type ToTagListArgs<Tag> = {
  tags: Tag[]
  /** Trail that ends in the `tags` key. */
  stackTrail: StackTrail
  context: ParseContextType
}

/**
 * Check the root `tags` field before its entries are parsed. Not an array:
 * logs one `INVALID_TAG` warning and returns `undefined`, read as no tags.
 */
export const toTagList = <Tag>({
  tags,
  stackTrail,
  context
}: ToTagListArgs<Tag>): Tag[] | undefined => {
  if (Array.isArray(tags)) {
    return tags
  }

  context.logIssueNoKey({
    stackTrail,
    parent: tags,
    level: 'warning',
    type: 'INVALID_TAG',
    message: '"tags" must be an array; left out'
  })

  return undefined
}

export type ToOperationTagsArgs = {
  /** As the input type has it; a document can hold any value here. */
  tags: string[] | undefined
  /** Trail that ends in the `tags` key. */
  stackTrail: StackTrail
  context: ParseContextType
}

/**
 * Check the `tags` of an operation or a webhook. A string that is not empty
 * is read as one tag, with one `INVALID_TAG` warning. Any other value that is
 * not an array is left out by `toTagList`. An entry that is not a string logs
 * one `INVALID_TAG` warning and is left out.
 */
export const toOperationTags = ({
  tags,
  stackTrail,
  context
}: ToOperationTagsArgs): string[] | undefined => {
  if (tags === undefined) {
    return undefined
  }

  const value: unknown = tags

  if (typeof value === 'string' && value !== '') {
    context.logIssueNoKey({
      stackTrail,
      parent: value,
      level: 'warning',
      type: 'INVALID_TAG',
      message: '"tags" must be an array; read the string as one tag'
    })

    return [value]
  }

  return toTagList({ tags, stackTrail, context })?.flatMap((tag, index) => {
    const entry: unknown = tag

    if (typeof entry === 'string') {
      return [entry]
    }

    stackTrail.trace(`${index}`, st =>
      context.logIssueNoKey({
        stackTrail: st,
        parent: entry,
        level: 'warning',
        type: 'INVALID_TAG',
        message: 'Operation tag is not a string; left out'
      })
    )

    return []
  })
}

export type IsValidTagArgs = {
  tag: unknown
  /** Trail that ends in the entry's index. */
  stackTrail: StackTrail
  context: ParseContextType
}

/**
 * A tag entry must be a plain object with a string `name`. Any other entry
 * logs one `INVALID_TAG` warning, and the caller leaves it out.
 */
export const isValidTag = ({ tag, stackTrail, context }: IsValidTagArgs): boolean => {
  if (isPlainObject(tag) && typeof tag.name === 'string') {
    return true
  }

  context.logIssueNoKey({
    stackTrail,
    parent: tag,
    level: 'warning',
    type: 'INVALID_TAG',
    message: 'Tag is not an object with a string name; left out'
  })

  return false
}

export type ToDescriptiveTextArgs = {
  key: 'summary' | 'description'
  /** As the input type has it; a document can hold any value here. */
  value: unknown
  /** Trail of the object that holds the field. */
  stackTrail: StackTrail
  context: ParseContextType
}

/**
 * Check the `summary` or `description` of an object that is not a schema. A
 * value that is present and not a string logs one `INVALID_DESCRIPTION`
 * warning at the field and returns `undefined`.
 */
export const toDescriptiveText = ({
  key,
  value,
  stackTrail,
  context
}: ToDescriptiveTextArgs): string | undefined => {
  if (value === undefined || typeof value === 'string') {
    return value
  }

  stackTrail.trace(key, st =>
    context.logIssueNoKey({
      stackTrail: st,
      parent: value,
      level: 'warning',
      type: 'INVALID_DESCRIPTION',
      message: `"${key}" is not a string; left out`
    })
  )

  return undefined
}

export type ToValidExternalDocsArgs = {
  externalDocs: unknown
  /** Trail that ends in the `externalDocs` key. */
  stackTrail: StackTrail
  context: ParseContextType
}

/**
 * Validate an `externalDocs` object. One that fails `oasExternalDocsData`
 * logs one `INVALID_EXTERNAL_DOCS` warning and returns `undefined`.
 */
export const toValidExternalDocs = ({
  externalDocs,
  stackTrail,
  context
}: ToValidExternalDocsArgs): OasExternalDocsData | undefined => {
  const result = v.safeParse(oasExternalDocsData, externalDocs)

  if (result.success) {
    return result.output
  }

  const reason = result.issues.map(({ message }) => message).join(', ')

  context.logIssueNoKey({
    stackTrail,
    parent: externalDocs,
    level: 'warning',
    type: 'INVALID_EXTERNAL_DOCS',
    message: `External docs object is invalid (${reason}); left out`
  })

  return undefined
}
