/**
 * The empty record that every OAS class holds for a record the document
 * leaves out (`properties`, `content`, `extensionFields` and the others).
 *
 * One frozen object serves them all. A new `{}` for each instance costs about
 * 60 bytes, and a parsed document has one for most of its schemas: 19% to 27%
 * of the parsed model on the Cloudflare, Stripe, Sentry and Microsoft Graph
 * documents (2026-12-07).
 *
 * The classes type these fields `Readonly`, so the compiler refuses a write.
 * To change a collection, give the field a new one.
 */
export const emptyRecord: Readonly<Record<string, never>> = Object.freeze({})

/**
 * The empty array that every OAS class holds for a list the document leaves
 * out (`required`, `tags`, `parameters` and the others). Frozen and shared,
 * as {@link emptyRecord} is.
 */
export const emptyArray: readonly never[] = Object.freeze([])
