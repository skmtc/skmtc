import { type Maybe, nothing } from '@/dsl/Nothing.ts'
import { toProse } from '@/helpers/toProse.ts'
import { emptyArray, emptyRecord } from '@/helpers/empty.ts'
import { traverseSchema } from '@/oas/schemaPath/traverseSchema.ts'
import { toAdditionalProperties } from '@/oas/object/toAdditionalProperties.ts'
import type { SchemaPath } from '@/types/SchemaPath.ts'
import type { OasRefData } from './ref-types.ts'
import {
  isDefaultRefPath,
  isRemoteRefPath,
  toComponentsBucket,
  toRefParts,
  toRefPathBucket,
  toRefPointer
} from '@/helpers/refFns.ts'
import type { OasFlatSchema, OasSchema } from '../schema/Schema.ts'
import type { OasObject } from '../object/Object.ts'
import type { OasResponse } from '../response/Response.ts'
import type { OasParameter } from '../parameter/Parameter.ts'
import type { OasExample } from '../example/Example.ts'
import type { OasRequestBody } from '../requestBody/RequestBody.ts'
import type { OasHeader } from '../header/Header.ts'
import type { OasLink } from '../link/Link.ts'
import type { OasDocument } from '../document/Document.ts'
import type { SkmtcParsedDocument } from '@/types/SkmtcDocument.ts'
import type { RefName } from '../../types/RefName.ts'
import type { OpenAPIV3 } from 'openapi-types'
import type { OasSecurityScheme } from '../securitySchemes/SecurityScheme.ts'
import { OasBase } from '@/types/OasBase.ts'
import { DanglingRefError } from '@/oas/ref/DanglingRefError.ts'
import { toSchemaOrigin } from '@/oas/document/extractedSchemas.ts'
import { toSchemaForm } from '@/oas/document/schemaForms.ts'
import type { SchemaForm } from '@/extract/splitSchemaForms.ts'
import type { RefOrigin } from '@/helpers/refFns.ts'
import {
  changesTarget,
  changesValues,
  hasSiblingKeywords,
  mergeSiblingKeywords,
  type SiblingFields,
  type SiblingKeywords,
  toPresentSiblings,
  toSiblings,
  toSkippedSiblings
} from '@/oas/schema/siblings.ts'
import type { ParseContextType } from '@/context/parseTypes.ts'

/**
 * What a reference reads from the parse context when it is made: the document
 * it resolves through, and the trail it records. `clone` passes them itself.
 */
type RefContext = Pick<ParseContextType, 'parsedDocument' | 'currentStackTrail'>

/**
 * Field data for creating OAS reference objects: the reference, its use-site
 * flags, and the other keywords next to it in a one-member `allOf`, `oneOf`
 * or `anyOf` (`{ allOf: [{ $ref }], minLength: 3, description: '…' }`), parsed without
 * the target's type (see {@link SiblingKeywords}). {@link OasRef.resolve}
 * applies the keywords to a copy of the target, so the shared target never
 * changes, and the reference stays lazy, so a self-reference still ends.
 *
 * @template T - The type of component being referenced (e.g., 'schema', 'response')
 */
export type RefFields<T extends OasRefData['refType']> = SiblingFields & {
  refType: T
  $ref: string
}

/**
 * Represents an OpenAPI reference ($ref) in the SKMTC OAS processing system.
 *
 * The `OasRef` class handles OpenAPI JSON Reference Objects that point to reusable
 * components within the same document. It provides type-safe reference resolution
 * with support for chained references and circular reference detection.
 *
 * ## Key Features
 *
 * - **Type Safety**: Generic parameter ensures resolved types match the reference type
 * - **Lazy Resolution**: References are resolved on-demand, not during construction
 * - **Chain Resolution**: Handles references that point to other references
 * - **Loop Detection**: A chain of references that loops names nothing ({@link OasRef.toLoop})
 * - **Type Validation**: Ensures resolved objects match expected reference types
 *
 * @template T - The type of component this reference points to
 *
 * @example Basic reference resolution
 * ```typescript
 * import { OasRef } from '@skmtc/core';
 *
 * // Reference to a schema component
 * const userRef = new OasRef<'schema'>({
 *   refType: 'schema',
 *   $ref: '#/components/schemas/User'
 * }, document);
 *
 * // Resolve the reference
 * const userSchema = userRef.resolve();
 * console.log(userSchema.properties); // Access resolved schema properties
 * ```
 *
 * @example Working with different reference types
 * ```typescript
 * // Schema reference
 * const schemaRef = new OasRef<'schema'>({
 *   refType: 'schema',
 *   $ref: '#/components/schemas/Product'
 * }, document);
 *
 * // Response reference
 * const responseRef = new OasRef<'response'>({
 *   refType: 'response',
 *   $ref: '#/components/responses/ErrorResponse'
 * }, document);
 *
 * // Parameter reference
 * const paramRef = new OasRef<'parameter'>({
 *   refType: 'parameter',
 *   $ref: '#/components/parameters/PageSize'
 * }, document);
 * ```
 *
 * @example Reference checking and conditional resolution
 * ```typescript
 * function processSchemaOrRef(schema: OasSchema | OasRef<'schema'>) {
 *   if (schema.isRef()) {
 *     // Handle reference
 *     const { refName, refPath } = schema;
 *     console.log(`Processing reference: ${refName} in ${refPath}`);
 *
 *     // Resolve only when needed
 *     const resolved = schema.resolve();
 *     return processed(resolved);
 *   } else {
 *     // Handle direct schema
 *     return process(schema);
 *   }
 * }
 * ```
 *
 * @example Chained reference handling
 * ```typescript
 * // References can point to other references
 * const chainedRef = new OasRef<'schema'>({
 *   refType: 'schema',
 *   $ref: '#/components/schemas/AliasToUser'
 * }, document);
 *
 * // resolve() automatically follows the chain
 * const finalSchema = chainedRef.resolve(); // Follows chain to final schema
 *
 * // resolveOnce() resolves only one step
 * const oneStep = chainedRef.resolveOnce(); // May still be a reference
 * ```
 */
export class OasRef<T extends OasRefData['refType']> extends OasBase {
  /** OAS type identifier */
  oasType: 'ref' = 'ref'
  /** Type identifier */
  type: 'ref' = 'ref'
  /** The kind of component the reference points to. */
  refType: T
  /**
   * The JSON Reference, as written: a component (`#/components/<bucket>/<name>`)
   * or any other place in the document (`#/components/schemas/Pet/properties/tag`).
   */
  $ref: string
  /**
   * The last segment of the `$ref`'s pointer, unescaped: `Pet` for
   * `#/components/schemas/Pet`, `schema0` for
   * `#/components/schemas/__sharedInput/$defs/schema0`. Empty for a `$ref`
   * that ends in `/`, which names nothing.
   */
  refName: RefName
  /**
   * The pointer before {@link refName}, with no percent escapes: `#/components/schemas`
   * for a schema component, `#/components/schemas/__sharedInput/$defs` for
   * the `$defs` entry above. A generator that names by {@link refName} alone
   * may ignore it.
   */
  refPath: string
  /**
   * The keywords next to this reference, only those that are present. Most
   * references have none and share one frozen empty object. As 28 fields,
   * mostly `undefined`, they made each reference about 330 bytes. An own
   * field, not a private one: `isDeepEqual`, `assertEquals` and
   * `toInspection` read own fields, so two references with different
   * keywords stay different, and an inspected reference shows them. Read
   * one keyword through its getter (`ref.nullable`).
   */
  readonly siblings: Readonly<SiblingFields>
  #document: SkmtcParsedDocument
  /**
   * What {@link resolve} found, kept for every later call: the target, and
   * the result (the target, or the copy with this reference's keywords). The
   * document does not change after parse, so neither does the answer.
   */
  #resolution: Resolution<T> | undefined
  /** Set on a reference that {@link clone} made with the keywords of another site. */
  #sites: Sites<T> | undefined

  /**
   * Whether this site takes `null` (see {@link SiblingKeywords.nullable}).
   * `false` when the keyword is not next to the reference: the target can
   * still be nullable. A getter, so `'nullable' in ref` is always true, and
   * the value-function nullable read picks it up uniformly.
   */
  get nullable(): boolean {
    return this.siblings.nullable ?? false
  }

  /**
   * Whether `readOnly: true` is next to this reference (see
   * {@link SiblingKeywords.readOnly}). {@link isReadOnly} also reads the target.
   */
  get readOnly(): boolean {
    return this.siblings.readOnly ?? false
  }

  /**
   * Whether `writeOnly: true` is next to this reference (see
   * {@link SiblingKeywords.writeOnly}). {@link isWriteOnly} also reads the target.
   */
  get writeOnly(): boolean {
    return this.siblings.writeOnly ?? false
  }

  /** The `type` written next to this reference, or `nothing` (see {@link SiblingKeywords._type}). */
  get _type(): SiblingKeywords['_type'] {
    return this.siblings._type ?? nothing
  }

  /** The `title` next to this reference, or `nothing`. Read as {@link description} is. */
  get title(): Maybe<string> {
    return (this.siblings.title ?? nothing).map(toProse)
  }

  /**
   * The `description` next to this reference, or `nothing`. As on a schema,
   * one with no text is `nothing` (`toProse`). {@link siblings} keeps it as
   * written, because `description: ''` removes the target's description from
   * what {@link resolve} gives.
   */
  get description(): Maybe<string> {
    return (this.siblings.description ?? nothing).map(toProse)
  }

  /** The `deprecated` next to this reference. `undefined` keeps the target's, `false` overrides it (see {@link SiblingKeywords}). */
  get deprecated(): SiblingKeywords['deprecated'] {
    return this.siblings.deprecated
  }

  /** The `example` next to this reference, or `nothing` (see {@link SiblingKeywords}). */
  get example(): SiblingKeywords['example'] {
    return this.siblings.example ?? nothing
  }

  /** The `examples` array next to this reference, or `nothing` (see {@link SiblingKeywords}). */
  get examples(): SiblingKeywords['examples'] {
    return this.siblings.examples ?? nothing
  }

  /** The `default` next to this reference, or `nothing` (see {@link SiblingKeywords}). */
  get default(): SiblingKeywords['default'] {
    return this.siblings.default ?? nothing
  }

  /** The `enum` next to this reference, or `nothing` (see {@link SiblingKeywords}). */
  get enums(): SiblingKeywords['enums'] {
    return this.siblings.enums ?? nothing
  }

  /** The extensions (`x-*`) next to this reference, empty when there are none (see {@link SiblingKeywords}). */
  get extensionFields(): Readonly<Record<string, unknown>> {
    return this.siblings.extensionFields?.valueOr(emptyRecord) ?? emptyRecord
  }

  /** The `format` next to this reference, or `nothing` (see {@link SiblingKeywords}). */
  get format(): SiblingKeywords['format'] {
    return this.siblings.format ?? nothing
  }

  /** The `minLength` next to this reference, or `nothing` (see {@link SiblingKeywords}). */
  get minLength(): SiblingKeywords['minLength'] {
    return this.siblings.minLength ?? nothing
  }

  /** The `maxLength` next to this reference, or `nothing` (see {@link SiblingKeywords}). */
  get maxLength(): SiblingKeywords['maxLength'] {
    return this.siblings.maxLength ?? nothing
  }

  /** The `pattern` next to this reference, or `nothing` (see {@link SiblingKeywords}). */
  get pattern(): SiblingKeywords['pattern'] {
    return this.siblings.pattern ?? nothing
  }

  /** The `multipleOf` next to this reference, or `nothing` (see {@link SiblingKeywords}). */
  get multipleOf(): SiblingKeywords['multipleOf'] {
    return this.siblings.multipleOf ?? nothing
  }

  /** The `minimum` next to this reference, or `nothing` (see {@link SiblingKeywords}). */
  get minimum(): SiblingKeywords['minimum'] {
    return this.siblings.minimum ?? nothing
  }

  /** The `maximum` next to this reference, or `nothing` (see {@link SiblingKeywords}). */
  get maximum(): SiblingKeywords['maximum'] {
    return this.siblings.maximum ?? nothing
  }

  /** The `exclusiveMinimum` next to this reference. `undefined` keeps the target's, `false` overrides it (see {@link SiblingKeywords}). */
  get exclusiveMinimum(): SiblingKeywords['exclusiveMinimum'] {
    return this.siblings.exclusiveMinimum
  }

  /** The `exclusiveMaximum` next to this reference. `undefined` keeps the target's, `false` overrides it (see {@link SiblingKeywords}). */
  get exclusiveMaximum(): SiblingKeywords['exclusiveMaximum'] {
    return this.siblings.exclusiveMaximum
  }

  /** The `minItems` next to this reference, or `nothing` (see {@link SiblingKeywords}). */
  get minItems(): SiblingKeywords['minItems'] {
    return this.siblings.minItems ?? nothing
  }

  /** The `maxItems` next to this reference, or `nothing` (see {@link SiblingKeywords}). */
  get maxItems(): SiblingKeywords['maxItems'] {
    return this.siblings.maxItems ?? nothing
  }

  /** The `uniqueItems` next to this reference. `undefined` keeps the target's, `false` overrides it (see {@link SiblingKeywords}). */
  get uniqueItems(): SiblingKeywords['uniqueItems'] {
    return this.siblings.uniqueItems
  }

  /** The `properties` next to this reference, empty when there are none (see {@link SiblingKeywords}). */
  get properties(): Readonly<Record<string, OasFlatSchema | OasRef<'schema'>>> {
    return this.siblings.properties?.valueOr(emptyRecord) ?? emptyRecord
  }

  /** The `required` next to this reference, empty when there is none (see {@link SiblingKeywords}). */
  get required(): readonly string[] {
    return this.siblings.required?.valueOr(emptyArray) ?? emptyArray
  }

  /**
   * The `additionalProperties` next to this reference, or `nothing`. As on
   * an object, `false` is `nothing` and `true` is an `OasUnknown`.
   * {@link siblings} keeps it as written, because `false` closes a target
   * that is open in what {@link resolve} gives.
   */
  get additionalProperties(): OasObject['additionalProperties'] {
    return toAdditionalProperties({
      written: this.siblings.additionalProperties ?? nothing,
      stackTrail: this.stackTrail
    }).additionalProperties
  }

  /** The `minProperties` next to this reference, or `nothing` (see {@link SiblingKeywords}). */
  get minProperties(): SiblingKeywords['minProperties'] {
    return this.siblings.minProperties ?? nothing
  }

  /** The `maxProperties` next to this reference, or `nothing` (see {@link SiblingKeywords}). */
  get maxProperties(): SiblingKeywords['maxProperties'] {
    return this.siblings.maxProperties ?? nothing
  }

  /**
   * Creates a new OAS reference instance.
   *
   * @param fields - Reference field data including refType and $ref
   * @param context - The parse context, or what `clone` passes in its place:
   *   the document containing the referenced component (refs resolve
   *   through the document's components) and the current trail.
   */
  constructor(fields: RefFields<T>, context: RefContext) {
    super(context)
    this.refType = fields.refType
    this.$ref = fields.$ref
    const { refName, refPath } = toRefParts({ $ref: fields.$ref })
    this.refName = refName
    this.refPath = refPath
    this.siblings = toPresentSiblings(fields)
    this.#document = context.parsedDocument
  }

  /**
   * Type guard to check if this instance is a reference.
   *
   * @returns Always true for OasRef instances
   */
  isRef(): this is OasRef<T> {
    return true
  }

  /**
   * Recursively resolves this reference to its final target component.
   *
   * Follows the chain of references until it reaches a component that is
   * not a reference. A schema reference returns the
   * schema at this site: when the keywords next to it, or next to a
   * reference on the chain ({@link SiblingKeywords}), change the target, a
   * copy of the target with them applied. When they change nothing, the
   * shared target itself. `resolveOnce()` applies no siblings.
   *
   * The result is shared, so do not modify it: the shared target is the
   * model every reference to it sees, and a copy is built once, kept on
   * this reference, and returned on every call.
   *
   * @returns The resolved component
   * @throws {DanglingRefError} when a reference on the chain names nothing,
   * or the chain loops ({@link toLoop}), so it never reaches a component.
   * The parser keeps either one only when `parse.danglingRefs` lists its kind.
   * @throws Error when a reference on the chain names a component of another
   * kind (see {@link resolveOnce})
   */
  resolve(): ResolvedRef<T> {
    return this.#toResolution().resolved
  }

  /** The resolution, once the chain from here is known not to loop. */
  #toResolution(): Resolution<T> {
    if (this.#resolution !== undefined) {
      return this.#resolution
    }

    const loop = this.toLoop()

    if (loop !== undefined) {
      throw new DanglingRefError(this.$ref, { loop: loop.map(({ $ref }) => $ref) })
    }

    return this.#toChainResolution()
  }

  /**
   * The resolution, following the chain. {@link #toResolution} has looked for
   * a loop once, so each later step of the chain does not look again.
   */
  #toChainResolution(): Resolution<T> {
    if (this.#resolution !== undefined) {
      return this.#resolution
    }

    const resolved = this.resolveOnce()
    const target = resolved.isRef() ? resolved.#toChainResolution().resolved : resolved
    const resolution: Resolution<T> = { target, resolved: this.#toSiteSchema(target) }

    this.#resolution = resolution

    return resolution
  }

  /** `target` with this reference's keywords applied when they change it; otherwise `target` itself. */
  #toSiteSchema(target: ResolvedRef<T>): ResolvedRef<T> {
    // The keywords of each site in turn, as along a chain of references: the
    // schema that the first site gives is the target of the second.
    if (this.#sites !== undefined) {
      return this.#applySite(this.#sites.base.#toSiteSchema(target), this.#sites.over)
    }

    // `isSchemaRef()` narrows this reference; resolveOnce() has checked that it agrees with the target.
    return this.isSchemaRef() ? this.#applySite(target, this) : target
  }

  /** `target` with the keywords of `site` applied when they change it; otherwise `target` itself. */
  #applySite(target: ResolvedRef<T>, site: OasRef<'schema'>): ResolvedRef<T> {
    // Widened from the generic ResolvedRef<T>, so `oasType` narrows it.
    const component: OasComponentType = target

    if (!site.hasSiblings() || component.oasType !== 'schema') {
      return target
    }

    const copy = component.clone(site)

    // A schema's copy is a schema of the same class. TypeScript cannot relate
    // OasSchema to ResolvedRef<T> for a generic T, as in resolveOnce().
    return changesTarget(copy, component, toSiblings(site.siblings)) ? (copy as ResolvedRef<T>) : target
  }

  /**
   * The references that form the loop this reference's chain comes back to,
   * starting with the first one it comes back to, or `undefined` when the
   * chain reaches a component. `A` a `$ref` to `B`, and `B` to `A`, form a
   * loop: from `A` the chain goes to `B`, then to `A` again, and never
   * reaches a component. A reference that leads into a loop is not part of it.
   *
   * @throws what {@link resolveOnce} throws, at any step of the chain
   */
  toLoop(): OasRef<T>[] | undefined {
    return this.#toLoop([this])
  }

  /** {@link toLoop} from this reference, which `followed` ends with. */
  #toLoop(followed: OasRef<T>[]): OasRef<T>[] | undefined {
    const next = this.resolveOnce()

    if (!next.isRef()) {
      return undefined
    }

    const index = followed.indexOf(next)

    return index === -1 ? next.#toLoop([...followed, next]) : followed.slice(index)
  }

  /**
   * Resolves this reference one level. It reads a component from
   * `document.components.<bucket>`, and any other target from the targets
   * the parser kept by pointer (`OasDocument.toRefTarget`).
   *
   * @returns Either the resolved component or another reference in the chain
   * @throws {DanglingRefError} when the reference names nothing in the
   * document (kept when `skmtc.config.json` `parse.danglingRefs` lists its kind),
   * including a `$ref` with no name, such as `#/components/schemas/`
   * @throws Error when it names a component of another kind, such as a
   * `requestBody` ref to `#/components/schemas/…`
   */
  resolveOnce(): OasRef<T> | ResolvedRef<T> {
    if (this.refName === '') {
      throw new DanglingRefError(this.$ref)
    }

    const resolved = this.#resolveOasOnce(this.#document.value)

    if (!resolved) {
      throw new DanglingRefError(this.$ref, { remote: isRemoteRefPath(this.refPath) })
    }

    if (resolved.isRef()) {
      if (resolved.refType !== this.refType) {
        throw new Error(
          `Ref type mismatch for "${this.$ref}". Expected "${this.refType}" but got "${resolved.refType}"`
        )
      }
    } else {
      if (resolved.oasType !== this.refType) {
        throw new Error(
          `Type mismatch for "${this.$ref}". Expected "${this.refType}" but got "${resolved.oasType}"`
        )
      }
    }

    return resolved as OasRef<T> | ResolvedRef<T>
  }

  #resolveOasOnce(document: OasDocument): ResolvedRef<T> | OasRef<T> | undefined {
    // A `#/components/<bucket>/<name>` ref names its bucket. A request body
    // that is a `$ref` to `#/components/schemas/Pet` names a schema, so it is
    // never looked up in the request bodies. A ref to any other place
    // (`#/components/parameters/limit/schema`) names no bucket: the kind of
    // what it finds is checked in `resolveOnce`.
    const bucket = toRefPathBucket(this.refPath)
    const expected = toComponentsBucket(this.refType)

    if (bucket === undefined) {
      return document.toRefTarget(toRefPointer(this)) as ResolvedRef<T> | OasRef<T> | undefined
    }

    if (bucket !== expected) {
      throw new Error(
        `Ref type mismatch for "${this.$ref}". Expected a ref into "components/${expected}" but it names one in "components/${bucket}"`
      )
    }

    const refName = this.refName
    const c = document.components
    const refType: OasRefData['refType'] = this.refType
    switch (refType) {
      case 'schema':
        return c.schemas[refName] as ResolvedRef<T> | OasRef<T> | undefined
      case 'requestBody':
        return c.requestBodies[refName] as ResolvedRef<T> | OasRef<T> | undefined
      case 'parameter':
        return c.parameters[refName] as ResolvedRef<T> | OasRef<T> | undefined
      case 'response':
        return c.responses[refName] as ResolvedRef<T> | OasRef<T> | undefined
      case 'example':
        return c.examples[refName] as ResolvedRef<T> | OasRef<T> | undefined
      case 'header':
        return c.headers[refName] as ResolvedRef<T> | OasRef<T> | undefined
      case 'securityScheme':
        return c.securitySchemes[refName] as ResolvedRef<T> | OasRef<T> | undefined
      case 'link':
        return c.links[refName] as ResolvedRef<T> | OasRef<T> | undefined
      default: {
        const _exhaustive: never = refType
        throw new Error(`Unhandled ref type: ${_exhaustive}`)
      }
    }
  }

  /**
   * Narrows this reference to a schema reference.
   *
   * @returns True when this reference points at a schema component.
   */
  isSchemaRef(): this is OasRef<'schema'> {
    return this.refType === 'schema'
  }

  /**
   * Where the component schema that this reference points at comes from
   * ({@link RefOrigin}): the document, or the parser, which makes a
   * component of an inline schema and puts a reference in its place.
   *
   * `'structure'` for an object, a union, an intersection and an enum that
   * the parser made a component, at any place of the document, and for a
   * schema that the parser made from others (a property of a merged
   * `allOf`). `'root'` for an array or a scalar that is the schema of a
   * media type: of a body, of a response, or of the `content` of a
   * parameter or of a header.
   *
   * `'document'` for a reference to a component that the document has in
   * `components.schemas`, to a place inside a schema
   * (`#/components/schemas/Pet/properties/owner`), to nothing, to a schema
   * that the parser removed, and for a reference that is not a schema
   * reference (`OasRef<'response'>`). A document that `extractInlineSchemas`
   * wrote has the moved schemas as components, each with the extension
   * `x-skmtc-extracted`, so they keep their origin. It does not resolve the
   * reference, so it does not throw.
   */
  get origin(): RefOrigin {
    // It is a property, so a comparison of two refs reads it. A ref that a
    // test builds with no document has the origin of one that code builds.
    const document = this.#document?.value

    return document !== undefined && this.isSchemaRef() ? toSchemaOrigin(document, this) : 'document'
  }

  /**
   * The form that the target of this reference is, when the parser made the
   * target from a component that a request and a response share
   * ({@link SchemaForm}): `RecordRequest` has the source `Record` and the
   * side `request`. `nothing` for any other reference. It does not resolve
   * the reference, so it does not throw.
   */
  get form(): Maybe<SchemaForm> {
    const document = this.#document?.value

    return document !== undefined && this.isSchemaRef() ? toSchemaForm(document, this) : nothing
  }

  /**
   * Navigate an {@link SchemaPath} starting from this reference, resolving it
   * to descend through. See {@link traverseSchema}.
   *
   * Available on every `OasRef` so `.traverse()` works on the common
   * `OasSchema | OasRef<'schema'>` value (an object property, array `items`).
   * Schema paths only describe schemas for now, so it throws for non-schema
   * refs (response/parameter/…); {@link isSchemaRef} narrows `this`, keeping the
   * delegation cast-free.
   *
   * @returns The schema at the path (may be an unresolved `$ref`).
   * @throws Error when called on a non-schema ref.
   */
  traverse(path: SchemaPath): OasSchema | OasRef<'schema'> {
    if (!this.isSchemaRef()) {
      throw new Error(
        `Schema path traversal is not yet supported for "${this.refType}" refs (only schema refs)`
      )
    }

    return traverseSchema(this, path)
  }

  /**
   * Whether this reference adds anything at its site: a use-site flag
   * (`nullable`, `readOnly`, `writeOnly`) or another keyword next to it (see
   * {@link RefFields}). {@link resolve} then returns a copy of the target with
   * them applied, not the shared target.
   */
  hasSiblings(): boolean {
    return hasSiblingKeywords(this.siblings)
  }

  /**
   * A copy of this reference with what `ref` adds at its site merged in: its
   * flags, and its keywords over this reference's own
   * ({@link mergeSiblingKeywords}). It points at the same target. Each schema
   * class's `clone` does the same for a schema, so one step along a chain of
   * references can carry a site's keywords (`resolveSchemaRefOnce`). This
   * reference does not change.
   *
   * The copy has the keywords of the two sites as one set, for a generator
   * that renders it by name. {@link resolve} applies the two sites in turn,
   * as it does along a chain: whether a keyword fits, and which examples
   * stay, depends on the schema that the site before it gave.
   */
  clone(ref?: OasRef<'schema'>): OasRef<T> {
    const copy = new OasRef<T>(
      { refType: this.refType, $ref: this.$ref, ...mergeSiblingKeywords(toSiblings(this.siblings), toSiblings(ref?.siblings)) },
      { parsedDocument: this.#document, currentStackTrail: undefined }
    )
    copy.stackTrail = this.stackTrail
    copy.#sites = ref === undefined ? this.#sites : { base: this, over: ref }

    return copy
  }

  /**
   * Whether the keywords next to this reference change which values it
   * accepts (`minLength` next to a string, `properties` next to an object),
   * not only how it is described (`description`, `deprecated`, `x-*`). No
   * shared model accepts the same values as such a site, so a generator
   * applies these keywords where it renders the reference by name. See
   * {@link changesValues}.
   */
  hasValueSiblings(): boolean {
    if (!this.hasSiblings()) {
      return false
    }

    const { target, resolved } = this.#toResolution()
    // Widened from the generic ResolvedRef<T>, so `oasType` narrows them.
    const original: OasComponentType = target
    const applied: OasComponentType = resolved

    return (
      applied !== original &&
      applied.oasType === 'schema' &&
      original.oasType === 'schema' &&
      changesValues(applied, original, toSiblings(this.siblings))
    )
  }

  /**
   * The keywords next to this reference that {@link resolve} leaves out, by
   * their names in the document: ones the target's type does not take
   * (`minLength` next to an array), a `type` that disagrees, and values that
   * do not fit. The parser cannot tell them while the reference is lazy, so a
   * generator logs them when it renders the site. See {@link toSkippedSiblings}.
   */
  toSkippedSiblings(): string[] {
    if (!this.hasSiblings()) {
      return []
    }

    const component: OasComponentType = this.resolve()

    return component.oasType === 'schema'
      ? toSkippedSiblings(component, toSiblings(this.siblings), component.nullable)
      : []
  }

  /**
   * Whether the value is `readOnly` at this site, as Forge reads it: on this
   * reference (`{ allOf: [{ $ref }], readOnly: true }`), or on what it points
   * to, through any chain of references. A `readOnly: false` does not undo
   * another's `true`. `false` for a reference to anything but a schema. In a
   * loop ({@link toLoop}), which reaches no schema, only the references count.
   */
  isReadOnly(): boolean {
    return this.#someOnChain({
      onRef: ref => ref.readOnly,
      onTarget: target => target.isReadOnly()
    })
  }

  /**
   * Whether the value is `writeOnly` at this site: on this reference, or on
   * what it points to, as {@link isReadOnly} reads `readOnly`.
   */
  isWriteOnly(): boolean {
    return this.#someOnChain({
      onRef: ref => ref.writeOnly,
      onTarget: target => target.isWriteOnly()
    })
  }

  /**
   * Whether `onRef` holds for a reference on the chain from this one, or
   * `onTarget` for the component the chain reaches. A loop reaches no
   * component, so the walk ends when it comes back to a reference it has
   * passed.
   */
  #someOnChain(check: ChainCheck<T>, passed: ReadonlySet<OasRef<T>> = new Set()): boolean {
    if (check.onRef(this)) {
      return true
    }

    if (passed.has(this)) {
      return false
    }

    const next = this.resolveOnce()

    return next.isRef()
      ? next.#someOnChain(check, new Set([...passed, this]))
      : check.onTarget(next)
  }

  /**
   * Returns the parsed document this ref resolves through: the parent
   * `OasDocument`, wrapped.
   */
  get document(): SkmtcParsedDocument {
    return this.#document
  }

  /** `{ $ref }` only: the keywords next to the reference are not written (skmtc/skmtc#338). */
  toJSON(): OpenAPIV3.ReferenceObject {
    return { $ref: this.#toWrittenRef() }
  }

  /**
   * The `$ref` this reference writes out: `#/components/<bucket>/<name>` for
   * a component, with the name unescaped as before, and the whole pointer
   * (`toRefPointer`) for any other target, with `%` escaped: a `$ref` is a
   * URI fragment, so a reader decodes it.
   *
   * @throws {DanglingRefError} for a `$ref` with no name, such as
   * `#/components/parameters/`: written out, it would name nothing, so the
   * caller decides what to write in its place
   */
  #toWrittenRef(): string {
    if (this.refName === '') {
      throw new DanglingRefError(this.$ref)
    }

    return isDefaultRefPath({ refPath: this.refPath, refType: this.refType })
      ? `#/components/${toComponentsBucket(this.refType)}/${this.refName}`
      : isRemoteRefPath(this.refPath)
        ? this.$ref
        : toRefPointer(this).replaceAll('%', '%25')
  }
}

/**
 * Union type of all OAS component types that can be referenced.
 *
 * Includes all OpenAPI component types that support $ref resolution.
 */
export type OasComponentType =
  | OasSchema
  | OasResponse
  | OasParameter
  | OasExample
  | OasRequestBody
  | OasHeader
  | OasSecurityScheme
  | OasLink

/**
 * Type representing a resolved reference to a specific component type.
 *
 * @template T - The type of component being referenced (e.g., 'schema', 'response')
 */
export type ResolvedRef<T extends OasRefData['refType']> = Extract<OasComponentType, { oasType: T }>

/** What `OasRef.resolve` found: the target, and the result at the reference's site. */
type Resolution<T extends OasRefData['refType']> = {
  target: ResolvedRef<T>
  resolved: ResolvedRef<T>
}

/** The two sites of a reference that `OasRef.clone` made: the reference it copied, and the one whose keywords it took. */
type Sites<T extends OasRefData['refType']> = {
  base: OasRef<T>
  over: OasRef<'schema'>
}

/** What `OasRef.isReadOnly` and `isWriteOnly` look for on a chain of references. */
type ChainCheck<T extends OasRefData['refType']> = {
  /** True for a reference on the chain that has the keyword. */
  onRef: (ref: OasRef<T>) => boolean
  /** True for the component the chain reaches. */
  onTarget: (target: ResolvedRef<T>) => boolean
}
