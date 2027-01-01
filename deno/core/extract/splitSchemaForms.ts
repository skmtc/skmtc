import { setOwn } from '@/helpers/ownKeys.ts'
import { toFreeKey } from '@/helpers/toFreeKey.ts'
import { toRawRefTarget, toRefParts, toRefPathSegments, toWrittenSchemaRef } from '@/helpers/refFns.ts'
import { isPlainObject } from '@/parse/isPlainObject.ts'
import { readSchemaRoots, type SchemaRoot, type SchemaSide } from '@/parse/schemaRoots.ts'
import {
  DATA_KEYWORDS,
  type RawRef,
  SCHEMA_MAP_KEYWORDS,
  toDocumentRefs,
  withinAncestors
} from '@/parse/toCyclicRefs.ts'
import { fromJsonPointer, toJsonPointer } from '@/types/JsonPointer.ts'

/** The form of a component schema for one side of an operation, and the component that it is a form of. */
export type SchemaForm = {
  /** The key of the component schema, as the document has it. */
  source: string
  /** `'request'`: the component without its `readOnly` properties. `'response'`: without its `writeOnly` properties. */
  side: SchemaSide
}

/** A schema that the step changed where it is: the schema of a position of an operation, or a component that one side uses. */
export type ChangedSchema = {
  /** The pointer of the schema in the document. */
  pointer: string
  /** The schema that the place has now. */
  value: unknown
}

export type SplitSchemaFormsResult<T> = {
  /** The document with the forms as components. The document as given when the step changed nothing. */
  document: T
  /** Each component schema that the step added, by its key, in the order of the result. */
  forms: Record<string, SchemaForm>
  /** Each schema that the step changed where it is. */
  changed: ChangedSchema[]
  /** The key of each component schema that the step removed: it has two forms, and nothing refers to it. */
  removed: string[]
  /** Each `$ref` object of the result, when the step changed the document. */
  refs: readonly RawRef[] | undefined
}

/** The keyword that leaves a property out of the form of each side. */
const KEYWORD: Record<SchemaSide, string> = { request: 'readOnly', response: 'writeOnly' }

const SIDES: readonly SchemaSide[] = ['request', 'response']

const SUFFIX: Record<SchemaSide, string> = { request: 'Request', response: 'Response' }

/** What one side reads of a schema. */
type Scan = {
  /** True when the form of the side leaves out a property of the schema. */
  drops: boolean
  /** The key of each component schema that the form of the side refers to. */
  refs: Set<string>
}

type ScannedRoot = { root: SchemaRoot; scan: Scan }

/** The keys of the two forms of a component schema. */
type FormKeys = Record<SchemaSide, string>

type Ancestors = Set<object>

/** True when `value`, or a value inside it, has `readOnly: true` or `writeOnly: true`. */
const hasFormKeyword = (value: unknown, ancestors: Ancestors = new Set()): boolean => {
  if (typeof value !== 'object' || value === null || ancestors.has(value)) {
    return false
  }

  if (isPlainObject(value) && (value.readOnly === true || value.writeOnly === true)) {
    return true
  }

  ancestors.add(value)

  try {
    return Object.values(value).some(child => hasFormKeyword(child, ancestors))
  } finally {
    ancestors.delete(value)
  }
}

/** A copy of an object or of an array, with the same entries. */
const toShallowCopy = <T extends object>(value: T): T => (Array.isArray(value) ? Object.assign([], value) : { ...value })

/** A copy of a document that shares each part that is not set. */
class Rewrite<T extends object> {
  document: T
  /** Each object that this made, so it is copied one time. */
  #fresh: Set<object> = new Set()

  constructor(document: T) {
    this.document = toShallowCopy(document)
  }

  /** Puts `value` at `segments`, and copies each object on the way. It does nothing when the way does not exist. */
  set(segments: readonly string[], value: unknown): void {
    const last = segments.at(-1)
    const holder = segments.slice(0, -1).reduce<object | undefined>((above, segment) => {
      const child: unknown = above === undefined ? undefined : Reflect.get(above, segment)

      if (above === undefined || typeof child !== 'object' || child === null) {
        return undefined
      }

      const own = this.#fresh.has(child) ? child : toShallowCopy(child)

      this.#fresh.add(own)
      Reflect.set(above, segment, own)

      return own
    }, this.document)

    if (holder !== undefined && last !== undefined) {
      Reflect.set(holder, last, value)
    }
  }
}

/** One run of {@link splitSchemaForms} on a document. */
class FormSplit<T extends Record<string, unknown>> {
  #document: T
  #schemas: Record<string, unknown>
  /** True when the version reads `readOnly` and `writeOnly` beside a `$ref`: OpenAPI 3.1 and later. */
  #readsSiblings: boolean
  /** What each side reads of each component schema that it reaches, by {@link toScanKey}. */
  #scans: Map<string, Scan> = new Map()
  /** The key of the component schema that a `$ref` points at, by the `$ref`. `undefined` for any other `$ref`. */
  #refNames: Map<string, string | undefined> = new Map()
  /** Whether the target of a `$ref` has the keyword, by the keyword and the `$ref`. */
  #markedTargets: Map<string, boolean> = new Map()
  /** The keys of the forms of each component schema that is split. */
  #formKeys: Map<string, FormKeys> = new Map()

  constructor(document: T) {
    const components = isPlainObject(document.components) ? document.components : {}

    this.#document = document
    this.#schemas = isPlainObject(components.schemas) ? components.schemas : {}
    this.#readsSiblings = typeof document.openapi === 'string' && !document.openapi.startsWith('3.0')
  }

  run(): SplitSchemaFormsResult<T> {
    const roots: ScannedRoot[] = []
    const seen = new Set<string>()

    readSchemaRoots(this.#document, root => {
      if (seen.has(root.pointer)) {
        return
      }

      seen.add(root.pointer)

      const scan = this.#toScan(root.schema, root.side)

      this.#reach(scan, root.side)

      if (scan.drops || scan.refs.size > 0) {
        roots.push({ root, scan })
      }
    })

    this.#nameForms()

    const rewrite = new Rewrite(this.#document)
    const changed: ChangedSchema[] = []
    const schemas: Record<string, unknown> = {}
    const formSchemas: Record<string, unknown> = {}
    const forms: Record<string, SchemaForm> = {}

    roots.forEach(({ root, scan }) => {
      const value = this.#needsForm(scan) ? this.#toForm(root.schema, root.side) : root.schema

      // A media type that is a `$ref` has its schema at another place: that schema stays as written.
      if (value !== root.schema && root.isAtPointer) {
        rewrite.set(fromJsonPointer(root.pointer) ?? [], value)
        changed.push({ pointer: root.pointer, value })
      }
    })

    Object.entries(this.#schemas).forEach(([key, schema]) => {
      const keys = this.#formKeys.get(key)

      if (keys !== undefined) {
        SIDES.forEach(side => {
          setOwn(formSchemas, keys[side], this.#toForm(schema, side))
          setOwn(forms, keys[side], { source: key, side })
        })

        return
      }

      const [side] = SIDES.filter(candidate => this.#scans.has(toScanKey(key, candidate)))
      const scan = side === undefined ? undefined : this.#scans.get(toScanKey(key, side))
      // A component that both sides use and that is not split has equal forms.
      const isOneSided = SIDES.filter(candidate => this.#scans.has(toScanKey(key, candidate))).length === 1
      const value = side !== undefined && scan !== undefined && isOneSided && this.#needsForm(scan) ? this.#toForm(schema, side) : schema

      if (value !== schema) {
        changed.push({ pointer: toJsonPointer(['components', 'schemas', key]), value })
      }

      setOwn(schemas, key, value)
    })

    if (changed.length === 0 && this.#formKeys.size === 0) {
      return { document: this.#document, forms, changed, removed: [], refs: undefined }
    }

    // The document without the components that are split: what refers to one of them keeps it.
    rewrite.set(['components', 'schemas'], { ...schemas, ...formSchemas })

    const { kept, refs } = this.#toKept(toDocumentRefs(rewrite.document))
    const removed = [...this.#formKeys.keys()].filter(key => !kept.has(key))
    const written: Record<string, unknown> = {}

    Object.entries(this.#schemas).forEach(([key, schema]) => {
      if (!this.#formKeys.has(key)) {
        setOwn(written, key, schemas[key])
      } else if (kept.has(key)) {
        setOwn(written, key, schema)
      }
    })
    Object.entries(formSchemas).forEach(([key, schema]) => setOwn(written, key, schema))
    rewrite.set(['components', 'schemas'], written)

    return { document: rewrite.document, forms, changed, removed, refs }
  }

  /** Reads each component schema that `scan` refers to for `side`, and each that those refer to. */
  #reach(scan: Scan, side: SchemaSide): void {
    const pending = [...scan.refs]

    for (const key of pending) {
      const scanKey = toScanKey(key, side)

      if (!this.#scans.has(scanKey)) {
        const reached = this.#toScan(this.#schemas[key], side)

        this.#scans.set(scanKey, reached)
        reached.refs.forEach(ref => pending.push(ref))
      }
    }
  }

  #toScan(schema: unknown, side: SchemaSide): Scan {
    const scan: Scan = { drops: false, refs: new Set() }

    this.#scan(schema, side, scan, new Set())

    return scan
  }

  /** Adds to `scan` what `side` reads of `value`. It does not read a property that the form of the side leaves out. */
  #scan(value: unknown, side: SchemaSide, scan: Scan, ancestors: Ancestors): void {
    if (Array.isArray(value)) {
      withinAncestors(ancestors, value, () => value.forEach(item => this.#scan(item, side, scan, ancestors)))

      return
    }

    if (!isPlainObject(value)) {
      return
    }

    withinAncestors(ancestors, value, () => {
      if (typeof value.$ref === 'string') {
        this.#addRef(this.#toRefName(value.$ref), scan)
      }

      Object.entries(value).forEach(([key, child]) => {
        if (typeof child !== 'object' || child === null || DATA_KEYWORDS.includes(key) || key.startsWith('x-')) {
          return
        }

        if (key === 'discriminator' && isPlainObject(child)) {
          toMappingValues(child).forEach(name => this.#addRef(this.#toMappedName(name), scan))
        } else if (key === 'properties' && isPlainObject(child)) {
          Object.values(child).forEach(property => {
            if (this.#isLeftOut(property, side)) {
              scan.drops = true
            } else {
              this.#scan(property, side, scan, ancestors)
            }
          })
        } else if (SCHEMA_MAP_KEYWORDS.includes(key) && isPlainObject(child)) {
          Object.values(child).forEach(member => this.#scan(member, side, scan, ancestors))
        } else {
          this.#scan(child, side, scan, ancestors)
        }
      })
    })
  }

  #addRef(key: string | undefined, scan: Scan): void {
    if (key !== undefined) {
      scan.refs.add(key)
    }
  }

  /**
   * True when the form of `side` leaves out the property with the schema
   * `property`: the schema has the keyword of the side, or it is a `$ref`
   * and its target has the keyword, or that is so for a member of its
   * `allOf`. A keyword beside a `$ref` counts from OpenAPI 3.1.
   */
  #isLeftOut(property: unknown, side: SchemaSide, ancestors: Ancestors = new Set()): boolean {
    if (!isPlainObject(property) || ancestors.has(property)) {
      return false
    }

    const keyword = KEYWORD[side]
    const { $ref, allOf } = property
    const hasKeyword = property[keyword] === true && (typeof $ref !== 'string' || this.#readsSiblings)

    if (hasKeyword || (typeof $ref === 'string' && this.#isMarkedTarget($ref, keyword, new Set()))) {
      return true
    }

    ancestors.add(property)

    try {
      return Array.isArray(allOf) && allOf.some(member => this.#isLeftOut(member, side, ancestors))
    } finally {
      ancestors.delete(property)
    }
  }

  /** True when the schema that `$ref` leads to, through any `$ref`s, has `keyword: true`. */
  #isMarkedTarget($ref: string, keyword: string, seen: Set<string>): boolean {
    const cacheKey = `${keyword} ${$ref}`
    const known = this.#markedTargets.get(cacheKey)

    if (known !== undefined || seen.has($ref)) {
      return known ?? false
    }

    seen.add($ref)

    const target = toRawRefTarget(this.#document, toRefParts({ $ref }))
    const isMarked =
      isPlainObject(target) &&
      (target[keyword] === true || (typeof target.$ref === 'string' && this.#isMarkedTarget(target.$ref, keyword, seen)))

    this.#markedTargets.set(cacheKey, isMarked)

    return isMarked
  }

  /** The key of the component schema that `$ref` points at. `undefined` for a `$ref` to any other place, such as a place below a component. */
  #toRefName($ref: string): string | undefined {
    if (!this.#refNames.has($ref)) {
      const { refName, refPath } = toRefParts({ $ref })
      const isComponent = refPath === '#/components/schemas' && Object.hasOwn(this.#schemas, refName)

      this.#refNames.set($ref, isComponent ? refName : undefined)
    }

    return this.#refNames.get($ref)
  }

  /** The key of the component schema that a value of a discriminator `mapping` names: a `$ref`, or the key itself. */
  #toMappedName(value: string): string | undefined {
    if (value.startsWith('#')) {
      return this.#toRefName(value)
    }

    return Object.hasOwn(this.#schemas, value) ? value : undefined
  }

  /**
   * Chooses the components that are split, and gives each of their forms a
   * key. A component is split when both sides reach it and a form leaves
   * out a property, or refers to a component that is split.
   */
  #nameForms(): void {
    const keys = Object.keys(this.#schemas)
    const toScans = (key: string): Scan[] => SIDES.flatMap(side => this.#scans.get(toScanKey(key, side)) ?? [])
    const shared = keys.filter(key => toScans(key).length === 2)
    const users = new Map<string, string[]>()

    shared.forEach(key =>
      toScans(key).forEach(scan =>
        scan.refs.forEach(ref => {
          const known = users.get(ref)

          if (known === undefined) {
            users.set(ref, [key])
          } else {
            known.push(key)
          }
        })
      )
    )

    const split = new Set(shared.filter(key => toScans(key).some(scan => scan.drops)))
    const pending = [...split]

    // `pending` grows while it is walked: what refers to a split component is split too.
    for (const key of pending) {
      users.get(key)?.forEach(user => {
        if (!split.has(user)) {
          split.add(user)
          pending.push(user)
        }
      })
    }

    const taken = new Set(keys)
    const toFormKey = (key: string, side: SchemaSide): string => {
      const formKey = toFreeKey(`${key}${SUFFIX[side]}`, candidate => taken.has(candidate))

      taken.add(formKey)

      return formKey
    }

    keys
      .filter(key => split.has(key))
      .forEach(key => this.#formKeys.set(key, { request: toFormKey(key, 'request'), response: toFormKey(key, 'response') }))
  }

  /** True when the form of a schema with `scan` differs from the schema. */
  #needsForm(scan: Scan): boolean {
    return scan.drops || [...scan.refs].some(ref => this.#formKeys.has(ref))
  }

  /**
   * `value` as `side` reads it: without the properties that the side leaves
   * out, and with each `$ref` to a split component pointed at the form of
   * the side. A part that does not change is the same object.
   */
  #toForm(value: unknown, side: SchemaSide, ancestors: Ancestors = new Set()): unknown {
    if (typeof value !== 'object' || value === null || ancestors.has(value)) {
      return value
    }

    ancestors.add(value)

    try {
      if (Array.isArray(value)) {
        const items = value.map(item => this.#toForm(item, side, ancestors))

        return items.some((item, index) => item !== value[index]) ? items : value
      }

      return isPlainObject(value) ? this.#toFormObject(value, side, ancestors) : value
    } finally {
      ancestors.delete(value)
    }
  }

  #toFormObject(value: Record<string, unknown>, side: SchemaSide, ancestors: Ancestors): Record<string, unknown> {
    const { properties } = value
    const leftOut = isPlainObject(properties)
      ? Object.keys(properties).filter(name => this.#isLeftOut(properties[name], side))
      : []
    const entries = Object.entries(value).flatMap(([key, child]): [string, unknown][] => {
      if (key === 'required' && Array.isArray(child) && leftOut.length > 0) {
        const required = child.filter(name => !leftOut.includes(name))

        // An object with nothing required has no `required`.
        return required.length === 0 ? [] : [[key, required.length === child.length ? child : required]]
      }

      return [[key, this.#toFormEntry({ key, child, side, leftOut, ancestors })]]
    })
    const isSame = entries.length === Object.keys(value).length && entries.every(([key, child]) => value[key] === child)

    return isSame ? value : toRecord(entries)
  }

  /** The value of one keyword of a schema, as `side` reads it. */
  #toFormEntry({ key, child, side, leftOut, ancestors }: FormEntry): unknown {
    if (key === '$ref' && typeof child === 'string') {
      const formKey = this.#toFormKey(this.#toRefName(child), side)

      return formKey === undefined ? child : toWrittenSchemaRef(formKey)
    }

    if (typeof child !== 'object' || child === null || DATA_KEYWORDS.includes(key) || key.startsWith('x-')) {
      return child
    }

    if (key === 'discriminator' && isPlainObject(child)) {
      return this.#toFormDiscriminator(child, side)
    }

    if (SCHEMA_MAP_KEYWORDS.includes(key) && isPlainObject(child)) {
      const members = Object.entries(child).flatMap(([name, member]): [string, unknown][] =>
        key === 'properties' && leftOut.includes(name) ? [] : [[name, this.#toForm(member, side, ancestors)]]
      )
      const isSame = members.length === Object.keys(child).length && members.every(([name, member]) => child[name] === member)

      return isSame ? child : toRecord(members)
    }

    return this.#toForm(child, side, ancestors)
  }

  /** A discriminator with each value of its `mapping` that names a split component pointed at the form of `side`. */
  #toFormDiscriminator(discriminator: Record<string, unknown>, side: SchemaSide): Record<string, unknown> {
    const toMapped = (value: unknown): unknown => {
      const formKey = typeof value === 'string' ? this.#toFormKey(this.#toMappedName(value), side) : undefined

      if (formKey === undefined || typeof value !== 'string') {
        return value
      }

      return value.startsWith('#') ? toWrittenSchemaRef(formKey) : formKey
    }
    const { mapping, defaultMapping } = discriminator
    const mapped = isPlainObject(mapping) ? toRecord(Object.entries(mapping).map(([name, value]) => [name, toMapped(value)])) : mapping
    const isSameMapping = !isPlainObject(mapping) || !isPlainObject(mapped) || Object.keys(mapping).every(name => mapping[name] === mapped[name])
    const mappedDefault = toMapped(defaultMapping)

    if (isSameMapping && mappedDefault === defaultMapping) {
      return discriminator
    }

    return {
      ...discriminator,
      ...(isSameMapping ? {} : { mapping: mapped }),
      ...(mappedDefault === defaultMapping ? {} : { defaultMapping: mappedDefault })
    }
  }

  /** The key of the form of `side` of the component `key`. `undefined` when it is not split. */
  #toFormKey(key: string | undefined, side: SchemaSide): string | undefined {
    return key === undefined ? undefined : this.#formKeys.get(key)?.[side]
  }

  /**
   * The split components that stay in the document as written: a `$ref`
   * still points at one, or at a place below one. Those are `$ref`s of a
   * place that no operation reaches, such as a webhook, and of a component
   * that stays. `refs` are the `$ref`s of the document without the split
   * components. The result has those of the components that stay too.
   */
  #toKept(refs: RawRef[]): Kept {
    const kept = new Set<string>()
    const names = new Map<string, string | undefined>()
    const toSplitName = ($ref: string): string | undefined => {
      if (!names.has($ref)) {
        const { refName, refPath } = toRefParts({ $ref })
        const [components, bucket, key = refName] = refPath.startsWith('#') ? toRefPathSegments(refPath) : []

        names.set($ref, components === 'components' && bucket === 'schemas' && this.#formKeys.has(key) ? key : undefined)
      }

      return names.get($ref)
    }

    // `refs` grows while it is walked: a component that stays has `$ref`s of its own.
    for (const { $ref } of refs) {
      const key = toSplitName($ref)

      if (key !== undefined && !kept.has(key)) {
        kept.add(key)
        toDocumentRefs(this.#schemas[key], refs)
      }
    }

    return { kept, refs }
  }
}

type Kept = { kept: Set<string>; refs: RawRef[] }

type FormEntry = {
  key: string
  child: unknown
  side: SchemaSide
  /** The names of the properties of the schema that the side leaves out. */
  leftOut: readonly string[]
  ancestors: Ancestors
}

const toScanKey = (key: string, side: SchemaSide): string => `${side} ${key}`

const toRecord = (entries: [string, unknown][]): Record<string, unknown> => {
  const record: Record<string, unknown> = {}

  entries.forEach(([key, value]) => setOwn(record, key, value))

  return record
}

/** The values of a discriminator that name a schema: those of `mapping`, and `defaultMapping` (OpenAPI 3.2). */
const toMappingValues = ({ mapping, defaultMapping }: Record<string, unknown>): string[] =>
  [...(isPlainObject(mapping) ? Object.values(mapping) : []), defaultMapping].filter(value => typeof value === 'string')

/**
 * Writes the request form and the response form of each component schema
 * into a document, before it is parsed. A `readOnly` property is one that a
 * client does not send, and a `writeOnly` property is one that the API does
 * not send. So a schema that a request body and a response share is two
 * models:
 *
 * - A schema that only requests reach loses its `readOnly` properties where
 *   it is. A schema that only responses reach loses its `writeOnly`
 *   properties where it is. That is a component, and the schema of a body,
 *   a response, a parameter or a header.
 * - A component `Record` that a request and a response reach, and whose two
 *   forms differ, becomes `RecordRequest` and `RecordResponse`. Each `$ref`
 *   to it is pointed at the form of its side, in a discriminator `mapping`
 *   too. A form that refers to a split component differs, so what refers to
 *   a split component is split too. `Record` is removed, unless a place
 *   that no operation reaches, such as a webhook, still refers to it.
 * - `required` of an object leaves out the properties that the form leaves
 *   out.
 *
 * A side reaches a schema through each `$ref`, but not through a property
 * that its form leaves out. Only the operations under `paths` have a side.
 * A property is left out when its schema has the keyword, or is a `$ref` to
 * a schema that has it, or has such a member in its `allOf`. The keyword
 * beside a `$ref` counts from OpenAPI 3.1.
 * `readOnly` on a schema that is not a property leaves nothing out.
 *
 * A taken key gets a counter (`toFreeKey`). A `$ref` to a place below a
 * component stays as written, and keeps the component. Only what changes is
 * copied: the result shares every other part with `document`, which is not
 * changed. A document with no `readOnly` and no `writeOnly` is given back.
 */
export const splitSchemaForms = <T>(document: T): SplitSchemaFormsResult<T> => {
  if (!isPlainObject(document) || !hasFormKeyword(document)) {
    return { document, forms: {}, changed: [], removed: [], refs: undefined }
  }

  return new FormSplit(document).run()
}
