import type { OasRef } from '@/oas/ref/Ref.ts'

/** The refs that the parser put in the place of a string or a number with an `enum` (`ParseContext.extractSchema`). */
const scalarRefs = new WeakSet<OasRef<'schema'>>()

/**
 * Records that `ref` is in the place of a scalar that the document has
 * inline. Under `*\/*` the body is then read as that scalar, and not as a
 * `$ref` of the document.
 */
export const markScalarRef = (ref: OasRef<'schema'>): void => {
  scalarRefs.add(ref)
}

/** True for a ref that {@link markScalarRef} recorded. */
export const isScalarRef = (ref: OasRef<'schema'>): boolean => scalarRefs.has(ref)
