import { nothing } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { ParseContextType } from '@/context/parseTypes.ts'
import { OasTag } from '@/oas/tag/Tag.ts'
import type { TagFields } from '@/oas/tag/Tag.ts'
import { toSpecificationExtensionsV3 } from '../specificationExtensions/toSpecificationExtensionsV3.ts'
import { toExternalDocs } from '../externalDocs/toExternalDocs.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import { isValidTag, toTagList, toDescriptiveText } from '@/parse/descriptiveFields.ts'

export type ToTagsV3Args = {
  tags: OpenAPIV3.TagObject[] | undefined
  stackTrail: StackTrail
  context: ParseContextType
}

export const toTagsV3 = ({ tags, stackTrail, context }: ToTagsV3Args): OasTag[] | undefined => {
  if (tags === undefined) {
    return undefined
  }

  // A malformed entry, or a `tags` that is not an array, is left out with a
  // warning: tags do not change how an operation renders.
  return toTagList({ tags, stackTrail, context })?.flatMap((tag, index) =>
    stackTrail.trace(`${index}`, st =>
      isValidTag({ tag, stackTrail: st, context })
        ? [toTagV3({ tag, stackTrail: st, context })]
        : []
    )
  )
}

export type ToTagV3Args = {
  tag: OpenAPIV3.TagObject
  stackTrail: StackTrail
  context: ParseContextType
}

export const toTagV3 = ({ tag, stackTrail, context }: ToTagV3Args): OasTag => {
  const { name, description, externalDocs, ...skipped } = tag

  const parsedExternalDocs = stackTrail.trace('externalDocs', st =>
    toExternalDocs({ externalDocs, stackTrail: st, context })
  )

  const extensionFields = toSpecificationExtensionsV3({
    skipped,
    parent: tag,
    context,
    stackTrail,
    parentType: 'tag'
  })

  const fields: TagFields = {
    name,
    summary: nothing,
    description: toProse(toDescriptiveText({ key: 'description', value: description, stackTrail, context })),
    parent: nothing,
    kind: nothing,
    externalDocs: parsedExternalDocs,
    extensionFields
  }

  return new OasTag(fields)
}
