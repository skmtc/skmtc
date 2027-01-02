import type { ParseContextType } from '@/context/parseTypes.ts'
import { isEmpty } from '@/helpers/isEmpty.ts'
import type { StackTrail } from '@/context/StackTrail.ts'
import { setOwn } from '@/helpers/ownKeys.ts'
import { EXTRACTED_MARKER } from '@/extract/extractedMarker.ts'
import { FORM_MARKER } from '@/extract/formMarker.ts'

export type ToSpecificationExtensionsV3Args = {
  skipped: Record<string, unknown>
  parent: unknown
  parentType: string
  stackTrail: StackTrail
  context: ParseContextType
}

export const toSpecificationExtensionsV3 = ({
  skipped: s,
  parent,
  parentType,
  stackTrail,
  context
}: ToSpecificationExtensionsV3Args): Record<string, unknown> | undefined => {
  const { skipped, extensionFields } = extractExtensions(s)

  if (skipped) {
    context.logSkippedFields({ skipped, parent, stackTrail, parentType })
  }

  return extensionFields
}

export const extractExtensions = (item: Record<string, unknown>) => {
  const entries = Object.entries(item)

  const skipped: Record<string, unknown> = {}
  const extensionFields: Record<string, unknown> = {}

  for (const [key, value] of entries) {
    // The parser reads these itself: they are not extensions of the document's author.
    if (key === EXTRACTED_MARKER || key === FORM_MARKER) {
      continue
    }

    if (!key.startsWith('x-')) {
      setOwn(skipped, key, value)
    } else {
      setOwn(extensionFields, key, value)
    }
  }

  return {
    skipped: isEmpty(skipped) ? undefined : skipped,
    extensionFields: isEmpty(extensionFields) ? undefined : extensionFields
  }
}
