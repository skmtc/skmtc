import { setOwn } from '@/helpers/ownKeys.ts'
import { toFreeKey } from '@/helpers/toFreeKey.ts'
import { toRawRefTarget, toRefParts, toRefPathSegments, toRefPointer, toWrittenSchemaRef } from '@/helpers/refFns.ts'
import { isPlainObject } from '@/parse/isPlainObject.ts'
import { readSchemaRoots, type SchemaSide } from '@/parse/schemaRoots.ts'
import { DATA_KEYWORDS, type RawRef, SCHEMA_MAP_KEYWORDS, toDocumentRefs } from '@/parse/toCyclicRefs.ts'
import { escapeSegment, fromJsonPointer, toJsonPointer } from '@/types/JsonPointer.ts'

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
  /** True when the form of the side differs from the schema, before any `$ref` is pointed at a form. */
  drops: boolean
  /** The key of each component schema that the form of the side refers to. */
  refs: Set<string>
}

/** A schema of a position of an operation, by the pointer that the document has it at, and each side that reads it. */
type Root = { source: string; schema: Record<string, unknown>; sides: Set<SchemaSide> }

/** A {@link Root} that one side reads, and what the side reads of it. */
type SidedRoot = { root: Root; side: SchemaSide; scan: Scan }

/** The keys of the forms of a component schema: one for each side that uses it. */
type FormKeys = Partial<Record<SchemaSide, string>>

type Ancestors = Set<object>

type Names = ReadonlySet<string>

/** One reading of a schema for a side. With `scan`, the reading records what the side reads. */
type Pass = { side: SchemaSide; scan: Scan | undefined }

/** What a `$ref` inside the document points at. */
type RefTarget = {
  /** The key of the component schema that holds the target. `undefined` for any other place. */
  key: string | undefined
  /** The segments of the pointer: below the component when there is a `key`, and from the document if not. */
  segments: readonly string[]
}

/** A `$ref` to a place that is not in a component schema, and the side of the place that writes it. `undefined` for a place without a side. */
type PlaceRef = { segments: readonly string[]; side: SchemaSide | undefined }

/**
 * What the form of one side does with the properties of one object: those
 * of a schema, of each member of its `allOf`, and of each target of a
 * `$ref` among them.
 */
type Group = {
  /** The names that the form leaves out. */
  marked: Names
  /**
   * The names that the form never leaves out: a discriminator reads the
   * property, or a schema of the object marks it and another has it again
   * without the mark.
   */
  kept: Names
}

/** The names that the schema around a schema decides for the same object. */
type Around = {
  /** The names that it leaves out. */
  out: Names
  /** The names that it keeps. */
  keep: Names
}

/** The names of one object, as {@link Group} reads it. */
type GroupNames = {
  /** The name of each property. */
  declared: Set<string>
  /** Each name in a `required`. */
  required: Set<string>
}

const NO_NAMES: Names = new Set()

const NO_AROUND: Around = { out: NO_NAMES, keep: NO_NAMES }

const EMPTY_GROUP: Group = { marked: NO_NAMES, kept: NO_NAMES }

const NO_GROUP_NAMES: GroupNames = { declared: new Set(), required: new Set() }

/** The places that a side reads, as a tree of the steps of their pointers. */
type ReadPlace = { isRead: boolean; below: Map<string, ReadPlace> }

/** Adds the place at `segments` to `place`. */
const addReadPlace = (place: ReadPlace, segments: readonly string[]): void => {
  const end = segments.reduce((above, segment) => {
    const known = above.below.get(segment)
    const below = known ?? { isRead: false, below: new Map() }

    if (known === undefined) {
      above.below.set(segment, below)
    }

    return below
  }, place)

  end.isRead = true
}

const UNIONS = ['anyOf', 'oneOf']

/** The keywords that give a schema a {@link Group} of its own. */
const GROUP_KEYWORDS = ['properties', 'allOf', '$ref', ...UNIONS]

/** True when `value`, or a value inside it, has `readOnly: true` or `writeOnly: true`. */
const hasFormKeyword = (value: object, ancestors: Ancestors = new Set()): boolean => {
  if (ancestors.has(value)) {
    return false
  }

  if (isPlainObject(value) && (value.readOnly === true || value.writeOnly === true)) {
    return true
  }

  ancestors.add(value)

  try {
    return Object.values(value).some(child => typeof child === 'object' && child !== null && hasFormKeyword(child, ancestors))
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
  /** True when the version reads the keywords beside a `$ref`: OpenAPI 3.1 and later. */
  #readsSiblings: boolean
  /** What each side reads of each component schema that it reaches, by the key of the component. */
  #scans: Record<SchemaSide, Map<string, Scan>> = { request: new Map(), response: new Map() }
  /** The key of each component schema that stays as written: a place without a side refers to it, or a `$ref` that no form can hold. */
  #pinned: Set<string> = new Set()
  /** Each `$ref` to a place that is not in a component schema. */
  #placeRefs: PlaceRef[] = []
  /** Each object that was read for the `$ref`s of a place without a side. */
  #walked: Set<object> = new Set()
  #targets: Map<string, RefTarget | undefined> = new Map()
  #resolved: Map<string, unknown> = new Map()
  /** Whether a schema is marked, by the keyword and the schema. */
  #marks: Record<string, Map<object, boolean>> = { readOnly: new Map(), writeOnly: new Map() }
  #groups: Record<SchemaSide, Map<object, Group>> = { request: new Map(), response: new Map() }
  #members: Map<object, Record<string, unknown>[]> = new Map()
  /** Each schema whose {@link Group} is being read. */
  #grouping: Set<object> = new Set()
  /**
   * The names that a discriminator reads in the target of a `$ref`, by the
   * pointer of the target: the union with the discriminator can be that
   * schema. They are read when the first marked property is found.
   */
  #keptByRef: Map<string, Set<string>> = new Map()
  #hasKeptNames = false
  /** Each schema whose unions are being read. */
  #inUnions: Set<object> = new Set()
  #roots: Map<string, Root> = new Map()
  /** The keys of the forms of each component schema that has a form under a key of its own. */
  #formKeys: Map<string, FormKeys> = new Map()

  constructor(document: T) {
    const components = isPlainObject(document.components) ? document.components : {}

    this.#document = document
    this.#schemas = isPlainObject(components.schemas) ? components.schemas : {}
    this.#readsSiblings = typeof document.openapi === 'string' && !document.openapi.startsWith('3.0')
  }

  run(): SplitSchemaFormsResult<T> {
    this.#roots = this.#toRoots()

    const sided = this.#read(this.#roots, new Set())

    // No form leaves out a property: nothing changes, and nothing more is read.
    if (sided === undefined) {
      return { document: this.#document, forms: {}, changed: [], removed: [], refs: undefined }
    }

    this.#nameForms()

    const rewrite = new Rewrite(this.#document)
    const changed: ChangedSchema[] = []
    const written: Record<string, unknown> = {}
    const formSchemas: Record<string, unknown> = {}
    const forms: Record<string, SchemaForm> = {}

    sided.forEach(({ root, side, scan }) => {
      const value = this.#needsForm(scan, side) ? this.#toForm(root.schema, { side, scan: undefined }) : root.schema

      if (value !== root.schema) {
        rewrite.set(fromJsonPointer(root.source) ?? [], value)
        changed.push({ pointer: root.source, value })
      }
    })

    Object.entries(this.#schemas).forEach(([key, schema]) => {
      const keys = this.#formKeys.get(key)

      if (keys !== undefined) {
        SIDES.forEach(side => {
          const formKey = keys[side]

          if (formKey !== undefined) {
            setOwn(formSchemas, formKey, this.#toForm(schema, { side, scan: undefined }, new Set(), this.#toComponentAround(key)))
            setOwn(forms, formKey, { source: key, side })
          }
        })

        if (this.#pinned.has(key)) {
          setOwn(written, key, schema)
        }

        return
      }

      // A component with no form under a key of its own: one side uses it, or its forms are equal.
      const [side, other] = this.#toSides(key)
      const scan = side === undefined || other !== undefined ? undefined : this.#scans[side].get(key)
      const isChanged = side !== undefined && scan !== undefined && this.#needsForm(scan, side)
      const value = isChanged ? this.#toForm(schema, { side, scan: undefined }, new Set(), this.#toComponentAround(key)) : schema

      if (value !== schema) {
        changed.push({ pointer: toJsonPointer(['components', 'schemas', key]), value })
      }

      setOwn(written, key, value)
    })

    if (changed.length === 0 && this.#formKeys.size === 0) {
      return { document: this.#document, forms, changed, removed: [], refs: undefined }
    }

    Object.entries(formSchemas).forEach(([key, schema]) => setOwn(written, key, schema))
    rewrite.set(['components', 'schemas'], written)

    const removed = [...this.#formKeys.keys()].filter(key => !this.#pinned.has(key))

    return { document: rewrite.document, forms, changed, removed, refs: toDocumentRefs(rewrite.document) }
  }

  /** Each schema of a position of an operation, by the pointer that the document has it at. */
  #toRoots(): Map<string, Root> {
    const roots = new Map<string, Root>()

    readSchemaRoots(this.#document, ({ source, schema, side }) => {
      const known = roots.get(source)

      if (known === undefined) {
        roots.set(source, { source, schema, sides: new Set([side]) })
      } else {
        known.sides.add(side)
      }
    })

    return roots
  }

  /**
   * Reads the document for each side, and gives the positions that have one
   * side. A position is not one of them when both sides read it (a media
   * type of `components.mediaTypes`), or when it is in `frozen`: a `$ref`
   * that its form cannot hold points into it. Such a position stays as
   * written, so it is read as a place without a side. A position that is
   * found to be so goes into `frozen`, and the document is read again.
   */
  #read(roots: Map<string, Root>, frozen: Set<string>): SidedRoot[] | undefined {
    this.#scans = { request: new Map(), response: new Map() }
    this.#pinned = new Set()
    this.#placeRefs = []
    this.#walked = new Set()

    const sided = [...roots.values()].flatMap((root): SidedRoot[] => {
      const [side, other] = [...root.sides]

      return side === undefined || other !== undefined || frozen.has(root.source)
        ? []
        : [{ root, side, scan: this.#toScan(root.schema, side) }]
    })

    sided.forEach(({ scan, side }) => this.#reach(scan, side))

    if (!sided.some(({ scan }) => scan.drops) && !SIDES.some(side => [...this.#scans[side].values()].some(({ drops }) => drops))) {
      return undefined
    }

    // A side reads these places. The document can give a new object on each read, so the pointer says which they are.
    const read: ReadPlace = { isRead: false, below: new Map() }
    const sidedKeys = Object.keys(this.#schemas).filter(key => this.#toSides(key).length > 0)

    sided.forEach(({ root }) => addReadPlace(read, fromJsonPointer(root.source) ?? []))
    sidedKeys.forEach(key => addReadPlace(read, ['components', 'schemas', key]))

    this.#pinRefsAt(this.#document, read)
    // The set grows while it is walked: a component that stays as written keeps what it refers to as written.
    this.#pinned.forEach(key => this.#pinRefsIn(this.#schemas[key]))

    const found = this.#toFrozen(sided).filter(source => !frozen.has(source))

    if (found.length === 0) {
      return sided
    }

    found.forEach(source => frozen.add(source))

    return this.#read(roots, frozen)
  }

  /** The pointer of each position that has to stay as written: a `$ref` of another side, or of a place without a side, points into it, or a `$ref` to a place that its form leaves out. */
  #toFrozen(sided: SidedRoot[]): string[] {
    const bySource = new Map(sided.map(entry => [entry.root.source, entry]))

    return this.#placeRefs.flatMap(({ segments, side }) => {
      const cut = segments.findLastIndex((_segment, index) => bySource.has(toJsonPointer(segments.slice(0, index + 1))))
      const entry = cut === -1 ? undefined : bySource.get(toJsonPointer(segments.slice(0, cut + 1)))

      if (entry === undefined) {
        return []
      }

      const isHeld = side === entry.side && this.#isInForm(entry.root.schema, segments.slice(cut + 1), entry.side)

      return isHeld ? [] : [entry.root.source]
    })
  }

  /**
   * Reads every `$ref` inside `value`, but not inside a place that a side
   * reads. `place` has those places below `value`.
   */
  #pinRefsAt(value: unknown, place: ReadPlace): void {
    if (typeof value !== 'object' || value === null || place.isRead || this.#walked.has(value)) {
      return
    }

    this.#walked.add(value)
    this.#pinOwnRefs(value)

    Object.entries(value).forEach(([key, child]) => {
      const below = place.below.get(key)

      if (below === undefined) {
        this.#pinRefsIn(child)
      } else {
        this.#pinRefsAt(child, below)
      }
    })
  }

  /**
   * Reads every `$ref` inside `value`, a part of the document that no side
   * reads: a component schema that it names stays as written.
   */
  #pinRefsIn(value: unknown): void {
    if (typeof value !== 'object' || value === null || this.#walked.has(value)) {
      return
    }

    this.#walked.add(value)
    this.#pinOwnRefs(value)

    Object.values(value).forEach(child => this.#pinRefsIn(child))
  }

  /** Reads the `$ref` of `value`, and the values of the `mapping` of its discriminator. */
  #pinOwnRefs(value: object): void {
    if (!isPlainObject(value)) {
      return
    }

    if (typeof value.$ref === 'string') {
      this.#pinRef(this.#toTarget(value.$ref))
    }

    if (isPlainObject(value.discriminator)) {
      toMappingValues(value.discriminator).forEach(name => this.#pinRef(this.#toMapped(name)))
    }
  }

  #pinRef(target: RefTarget | undefined): void {
    if (target?.key !== undefined) {
      this.#pinned.add(target.key)
    } else if (target !== undefined) {
      this.#placeRefs.push({ segments: target.segments, side: undefined })
    }
  }

  /** The sides that reach the component schema `key`. */
  #toSides(key: string): SchemaSide[] {
    return SIDES.filter(side => this.#scans[side].has(key))
  }

  /** Reads each component schema that `scan` refers to for `side`, and each that those refer to. */
  #reach(scan: Scan, side: SchemaSide): void {
    const scans = this.#scans[side]
    const pending = [...scan.refs]

    for (const key of pending) {
      if (!scans.has(key)) {
        const hadKeptNames = this.#hasKeptNames
        const first = this.#toScan(this.#schemas[key], side, this.#toComponentAround(key))
        // The names that the discriminators keep were read in the middle of this scan: it is made again with them.
        const isStale = !hadKeptNames && this.#hasKeptNames && this.#keptByRef.size > 0
        const reached = isStale ? this.#toScan(this.#schemas[key], side, this.#toComponentAround(key)) : first

        scans.set(key, reached)
        reached.refs.forEach(ref => pending.push(ref))
      }
    }
  }

  /** What `side` reads of `schema`: the form of the side, before any component has a form under a key of its own. */
  #toScan(schema: unknown, side: SchemaSide, around: Around = NO_AROUND): Scan {
    const scan: Scan = { drops: false, refs: new Set() }

    scan.drops = this.#toForm(schema, { side, scan }, new Set(), around) !== schema

    return scan
  }

  /** What the document decides for the component schema `key` from the outside: the names that a discriminator keeps in it. */
  #toComponentAround(key: string): Around {
    const keep = this.#keptByRef.size === 0 ? undefined : this.#keptByRef.get(toJsonPointer(['components', 'schemas', key]))

    return keep === undefined ? NO_AROUND : { out: NO_NAMES, keep }
  }

  /** The names that a discriminator keeps in the target of `$ref`. */
  #toKeptOf($ref: string): Names {
    return (this.#keptByRef.size === 0 ? undefined : this.#keptByRef.get(toRefPointer(toRefParts({ $ref })))) ?? NO_NAMES
  }

  /** The value that a `$ref` inside the document points at. */
  #resolve($ref: string): unknown {
    if (!this.#resolved.has($ref)) {
      this.#resolved.set($ref, toRawRefTarget(this.#document, toRefParts({ $ref })))
    }

    return this.#resolved.get($ref)
  }

  /** What `$ref` points at. `undefined` for a `$ref` to another document. */
  #toTarget($ref: string): RefTarget | undefined {
    if (!this.#targets.has($ref)) {
      this.#targets.set($ref, $ref.startsWith('#') ? this.#toLocalTarget($ref) : undefined)
    }

    return this.#targets.get($ref)
  }

  #toLocalTarget($ref: string): RefTarget {
    const { refName, refPath } = toRefParts({ $ref })
    const segments = [...toRefPathSegments(refPath), refName]
    const [components, bucket, key] = segments
    const isInComponent =
      components === 'components' && bucket === 'schemas' && key !== undefined && Object.hasOwn(this.#schemas, key)

    return isInComponent ? { key, segments: segments.slice(3) } : { key: undefined, segments }
  }

  /** What a value of a discriminator `mapping` names: a `$ref`, or the key of a component schema. */
  #toMapped(value: string): RefTarget | undefined {
    if (value.startsWith('#')) {
      return this.#toTarget(value)
    }

    return Object.hasOwn(this.#schemas, value) ? { key: value, segments: [] } : undefined
  }

  /** The key of the component schema that a value of a discriminator `mapping` names. `undefined` when it names a place below one, or no component. */
  #toMappedName(value: string): string | undefined {
    const target = this.#toMapped(value)

    return target === undefined || target.segments.length > 0 ? undefined : target.key
  }

  /**
   * True when `schema` is marked with `keyword`: it has the keyword, or it
   * is a `$ref` to a schema that is marked, or a member of its `allOf` is
   * marked. In OpenAPI 3.0 a `$ref` is read alone: what is beside it does
   * not count. A property and the target of a `$ref` are read the same way.
   */
  #isMarked(schema: unknown, keyword: string): boolean {
    if (!isPlainObject(schema)) {
      return false
    }

    // Most schemas have no `$ref` and no `allOf`: the keyword decides.
    if (typeof schema.$ref !== 'string' && !Array.isArray(schema.allOf)) {
      return schema[keyword] === true
    }

    return this.#isMarkedThrough(schema, keyword, new Set())
  }

  /** {@link #isMarked} for a schema with a `$ref` or an `allOf`. */
  #isMarkedThrough(schema: unknown, keyword: string, seen: Set<object>): boolean {
    if (!isPlainObject(schema) || seen.has(schema)) {
      return false
    }

    const known = this.#marks[keyword]?.get(schema)

    if (known !== undefined) {
      return known
    }

    seen.add(schema)

    const { $ref, allOf } = schema
    const readsOwn = typeof $ref !== 'string' || this.#readsSiblings
    const isMarked =
      (readsOwn && schema[keyword] === true) ||
      (typeof $ref === 'string' && this.#isMarkedThrough(this.#resolve($ref), keyword, seen)) ||
      (readsOwn && Array.isArray(allOf) && allOf.some(member => this.#isMarkedThrough(member, keyword, seen)))

    this.#marks[keyword]?.set(schema, isMarked)

    return isMarked
  }

  /**
   * Finds each discriminator in the component schemas and in the positions.
   * The property that it names is kept in the schema that has the
   * discriminator and in each schema that the union can be.
   */
  #keepDiscriminatorNames(): void {
    if (this.#hasKeptNames) {
      return
    }

    this.#hasKeptNames = true

    const seen = new Set<object>()
    const read = (value: unknown): void => {
      if (typeof value !== 'object' || value === null || seen.has(value)) {
        return
      }

      seen.add(value)

      if (Array.isArray(value)) {
        value.forEach(read)

        return
      }

      if (!isPlainObject(value)) {
        return
      }

      const { discriminator } = value

      if (isPlainObject(discriminator) && typeof discriminator.propertyName === 'string') {
        const mapped = toMappingValues(discriminator).map(name => (name.startsWith('#') ? name : toWrittenSchemaRef(name)))

        this.#keepInRefs([...toUnionRefs(value), ...mapped], discriminator.propertyName, new Set())
      }

      Object.entries(value).forEach(([key, child]) => {
        if (typeof child !== 'object' || child === null || DATA_KEYWORDS.includes(key) || key.startsWith('x-')) {
          return
        }

        if (SCHEMA_MAP_KEYWORDS.includes(key) && isPlainObject(child)) {
          Object.values(child).forEach(read)
        } else {
          read(child)
        }
      })
    }

    Object.values(this.#schemas).forEach(read)
    this.#roots.forEach(({ schema }) => read(schema))
  }

  /**
   * Keeps the property `name` in the target of each of `refs`. A target
   * that is a `$ref`, or a union, passes the name on to its own targets.
   * A member that is written in place gets the name from the schema
   * around it, when its form is made.
   */
  #keepInRefs(refs: readonly string[], name: string, seen: Set<string>): void {
    refs.forEach($ref => {
      const pointer = toRefPointer(toRefParts({ $ref }))

      if (seen.has(pointer)) {
        return
      }

      seen.add(pointer)

      const names = this.#keptByRef.get(pointer) ?? new Set()
      const target = this.#resolve($ref)

      names.add(name)
      this.#keptByRef.set(pointer, names)

      if (isPlainObject(target)) {
        this.#keepInRefs([...(typeof target.$ref === 'string' ? [target.$ref] : []), ...toUnionRefs(target)], name, seen)
      }
    })
  }

  /** `schema`, each member of its `allOf`, and each target of a `$ref` among them: the schemas that describe one object. */
  #toMembers(schema: Record<string, unknown>, seen: Set<object>): Record<string, unknown>[] {
    if (seen.has(schema)) {
      return []
    }

    seen.add(schema)

    const { $ref, allOf } = schema
    const readsOwn = typeof $ref !== 'string' || this.#readsSiblings
    const target = typeof $ref === 'string' ? this.#resolve($ref) : undefined
    const below = [target, ...(readsOwn && Array.isArray(allOf) ? allOf : [])]

    return [
      ...(readsOwn ? [schema] : []),
      ...below.flatMap(member => (isPlainObject(member) ? this.#toMembers(member, seen) : []))
    ]
  }

  /** {@link #toMembers} of `schema`, read one time. */
  #toAllMembers(schema: Record<string, unknown>): Record<string, unknown>[] {
    const known = this.#members.get(schema)

    if (known !== undefined) {
      return known
    }

    const members = this.#toMembers(schema, new Set())

    this.#members.set(schema, members)

    return members
  }

  /** The {@link Group} of `schema` for `side`. */
  #toGroup(schema: Record<string, unknown>, side: SchemaSide): Group {
    // Most schemas are not an object with parts: nothing is read or kept for them.
    if (GROUP_KEYWORDS.every(key => schema[key] === undefined)) {
      return EMPTY_GROUP
    }

    const known = this.#groups[side].get(schema)

    if (known !== undefined || this.#grouping.has(schema)) {
      return known ?? EMPTY_GROUP
    }

    this.#grouping.add(schema)

    const group = this.#readGroup(schema, side)

    this.#grouping.delete(schema)
    this.#groups[side].set(schema, group)

    return group
  }

  #readGroup(schema: Record<string, unknown>, side: SchemaSide): Group {
    const isAlone = typeof schema.$ref !== 'string' && !Array.isArray(schema.allOf)
    const members = isAlone ? [schema] : this.#toAllMembers(schema)
    const marked = members.flatMap(member => this.#toMarkedNames(member, side))
    const inUnions = members.flatMap(member => this.#toUnionMarks(member, side))

    // The property that a discriminator of the object names stays.
    const named = members.flatMap(toDiscriminatorName)

    // With no marked property, no form leaves a name out, and the discriminators of the document are not read.
    if (marked.length + inUnions.length === 0) {
      return named.length === 0 ? EMPTY_GROUP : { marked: NO_NAMES, kept: new Set(named) }
    }

    this.#keepDiscriminatorNames()

    // A member that has the property again without the mark says what the property is for this object: it stays.
    const plain = isAlone || marked.length === 0 ? [] : members.flatMap(member => this.#toPlainNames(member, side))
    const kept = [...named, ...marked.filter(name => plain.includes(name))]
    const out = [...marked, ...inUnions].filter(name => !kept.includes(name))

    return out.length + kept.length === 0 ? EMPTY_GROUP : { marked: new Set(out), kept: new Set(kept) }
  }

  /** The names of the properties of `schema` itself that are marked for `side`. */
  #toMarkedNames({ properties }: Record<string, unknown>, side: SchemaSide): string[] {
    return isPlainObject(properties)
      ? Object.keys(properties).filter(name => this.#isMarked(properties[name], KEYWORD[side]))
      : []
  }

  /** The names of the properties of `schema` itself that are not marked for `side`. */
  #toPlainNames({ properties }: Record<string, unknown>, side: SchemaSide): string[] {
    return isPlainObject(properties)
      ? Object.keys(properties).filter(name => !this.#isMarked(properties[name], KEYWORD[side]))
      : []
  }

  /**
   * Each name that the members of an `anyOf` or of a `oneOf` of `schema`
   * leave out for `side`: a member marks the property, and no member has
   * it without the mark.
   */
  #toUnionMarks(schema: Record<string, unknown>, side: SchemaSide): string[] {
    if (schema.anyOf === undefined && schema.oneOf === undefined) {
      return []
    }

    // A union that refers to itself is read one time.
    if (this.#inUnions.has(schema)) {
      return []
    }

    this.#inUnions.add(schema)

    const members = UNIONS.flatMap(key => (Array.isArray(schema[key]) ? schema[key] : [])).filter(isPlainObject)
    const marked = members.map(member => this.#toOwnMarked(member, side))

    this.#inUnions.delete(schema)

    if (marked.every(names => names.size === 0)) {
      return []
    }

    const isPlainIn = (name: string, index: number): boolean =>
      !marked[index]?.has(name) && this.#toGroupNames(members[index]).declared.has(name)

    return marked.flatMap(names => [...names]).filter(name => !members.some((_member, index) => isPlainIn(name, index)))
  }

  /**
   * The names that the form of `side` of `schema` leaves out when nothing
   * around it decides. For a `$ref`, that is the form of its target, which
   * keeps the names that a discriminator reads in it.
   */
  #toOwnMarked(schema: Record<string, unknown>, side: SchemaSide): Names {
    const { marked } = this.#toGroup(schema, side)
    const kept = typeof schema.$ref === 'string' && marked.size > 0 ? this.#toKeptOf(schema.$ref) : NO_NAMES

    return kept.size === 0 ? marked : new Set([...marked].filter(name => !kept.has(name)))
  }

  /** The name of each property of the object that `schema` describes, and each name in a `required` of it. */
  #toGroupNames(schema: Record<string, unknown> | undefined): GroupNames {
    const members = schema === undefined ? [] : this.#toAllMembers(schema)
    const declared = members.flatMap(({ properties }) => (isPlainObject(properties) ? Object.keys(properties) : []))
    const required = members.flatMap(member => (Array.isArray(member.required) ? member.required : []))

    return { declared: new Set(declared), required: new Set(required.filter(name => typeof name === 'string')) }
  }

  /**
   * The names of the properties that the form of `side` leaves out of the
   * object that `schema` describes. `around` is what the schema around it
   * decides: `schema` is a member of its `allOf`, or a member of its
   * `anyOf` or `oneOf` that is written in place.
   */
  #toLeftOut(schema: Record<string, unknown>, side: SchemaSide, { out, keep }: Around): Names {
    const group = this.#toGroup(schema, side)
    const { marked, kept } = group

    if (out.size === 0 && keep.size === 0) {
      return marked
    }

    const names = new Set(marked)

    out.forEach(name => {
      if (!kept.has(name)) {
        names.add(name)
      }
    })
    keep.forEach(name => names.delete(name))

    return names
  }

  /** What `schema` decides for each schema of the same object below it: the names that it leaves out, and those that it keeps. */
  #toAround(schema: Record<string, unknown>, side: SchemaSide, around: Around): Around {
    const { kept } = this.#toGroup(schema, side)
    const out = this.#toLeftOut(schema, side, around)

    if (kept.size === 0) {
      return out === around.out ? around : { out, keep: around.keep }
    }

    return { out, keep: around.keep.size === 0 ? kept : new Set([...around.keep, ...kept]) }
  }

  /** True when the form of `side` of the schema `value` has the place at `segments` below it. */
  #isInForm(value: unknown, segments: readonly string[], side: SchemaSide, around: Around = NO_AROUND): boolean {
    const [key, next, ...below] = segments

    if (key === undefined || typeof value !== 'object' || value === null) {
      return true
    }

    if (Array.isArray(value)) {
      return this.#isInForm(value[Number(key)], segments.slice(1), side, around)
    }

    if (!isPlainObject(value)) {
      return true
    }

    const child = value[key]
    const isBareRef = typeof value.$ref === 'string' && !this.#readsSiblings
    const inside = isBareRef ? NO_AROUND : this.#toAround(value, side, around)

    if (next !== undefined && key === 'properties' && inside.out.has(next)) {
      return false
    }

    if (next !== undefined && SCHEMA_MAP_KEYWORDS.includes(key) && isPlainObject(child)) {
      return this.#isInForm(child[next], below, side)
    }

    if (next !== undefined && (key === 'allOf' || UNIONS.includes(key)) && Array.isArray(child)) {
      const member: unknown = child[Number(next)]
      const isRefMember = isPlainObject(member) && typeof member.$ref === 'string'

      return this.#isInForm(member, below, side, isRefMember && key !== 'allOf' ? NO_AROUND : inside)
    }

    return this.#isInForm(child, segments.slice(1), side)
  }

  /**
   * Chooses the components that get a form under a key of its own, and
   * gives each form its key. A component is a candidate when both sides
   * reach it, or when one side reaches it and it stays as written for a
   * place without a side. A candidate gets its forms when a form differs
   * from it, or refers to a component that gets forms.
   */
  #nameForms(): void {
    const keys = Object.keys(this.#schemas)
    const toScans = (key: string): Scan[] => SIDES.flatMap(side => this.#scans[side].get(key) ?? [])
    const candidates = keys.filter(key => {
      const count = this.#toSides(key).length

      return count === 2 || (count === 1 && this.#pinned.has(key))
    })
    const users = new Map<string, string[]>()

    candidates.forEach(key =>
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

    const formed = new Set(candidates.filter(key => toScans(key).some(scan => scan.drops)))
    const pending = [...formed]

    // `pending` grows while it is walked: what refers to a component with forms gets forms too.
    for (const key of pending) {
      users.get(key)?.forEach(user => {
        if (!formed.has(user)) {
          formed.add(user)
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
      .filter(key => formed.has(key))
      .forEach(key => {
        const formKeys: FormKeys = {}

        this.#toSides(key).forEach(side => {
          formKeys[side] = toFormKey(key, side)
        })
        this.#formKeys.set(key, formKeys)
      })
  }

  /** True when the form of `side` of a schema with `scan` differs from the schema. */
  #needsForm(scan: Scan, side: SchemaSide): boolean {
    return scan.drops || [...scan.refs].some(ref => this.#toFormKey(ref, side) !== undefined)
  }

  /**
   * `value` as the side of `pass` reads it: without the properties that
   * the side leaves out, and with each `$ref` to a component that has a
   * form of the side pointed at that form. A part that does not change is
   * the same object.
   */
  #toForm(value: unknown, pass: Pass, ancestors: Ancestors = new Set(), around: Around = NO_AROUND): unknown {
    if (typeof value !== 'object' || value === null || ancestors.has(value)) {
      return value
    }

    ancestors.add(value)

    try {
      if (Array.isArray(value)) {
        const items = value.map(item => this.#toForm(item, pass, ancestors))

        return toSameOr(value, items)
      }

      return isPlainObject(value) ? this.#toFormObject({ value, pass, ancestors, around }) : value
    } finally {
      ancestors.delete(value)
    }
  }

  #toFormObject({ value, pass, ancestors, around }: FormObject): Record<string, unknown> {
    const { $ref } = value

    if (typeof $ref === 'string' && Object.keys(value).length === 1) {
      const ref = this.#toFormRef($ref, pass)

      return ref === $ref ? value : { $ref: ref }
    }

    const isBareRef = typeof $ref === 'string' && !this.#readsSiblings
    const below = isBareRef ? NO_AROUND : this.#toAround(value, pass.side, around)
    const keys = Object.keys(value)
    const made = keys.map(key => {
      const child = value[key]

      return key === 'required' ? toRequired(child, below.out) : this.#toFormEntry({ key, child, pass, below, ancestors })
    })

    if (keys.every((key, index) => made[index] === value[key])) {
      return value
    }

    // `undefined` is a `required` that lost each of its names.
    return toRecord(keys.flatMap((key, index): [string, unknown][] => (made[index] === undefined ? [] : [[key, made[index]]])))
  }

  /** The value of one keyword of a schema, as the side of `pass` reads it. */
  #toFormEntry({ key, child, pass, below, ancestors }: FormEntry): unknown {
    if (key === '$ref' && typeof child === 'string') {
      return this.#toFormRef(child, pass)
    }

    if (typeof child !== 'object' || child === null) {
      return child
    }

    if (DATA_KEYWORDS.includes(key) || key.startsWith('x-')) {
      // The parser does not read a `$ref` in data. One that is there keeps its target as written.
      if (pass.scan !== undefined) {
        this.#pinRefsIn(child)
      }

      return child
    }

    if (key === 'discriminator' && isPlainObject(child)) {
      return this.#toFormDiscriminator(child, pass)
    }

    if (SCHEMA_MAP_KEYWORDS.includes(key) && isPlainObject(child)) {
      const members = Object.entries(child).flatMap(([name, member]): [string, unknown][] =>
        key === 'properties' && below.out.has(name) ? [] : [[name, this.#toForm(member, pass, ancestors)]]
      )
      const isSame = members.length === Object.keys(child).length && members.every(([name, member]) => child[name] === member)

      return isSame ? child : toRecord(members)
    }

    if (key === 'allOf' && Array.isArray(child)) {
      return toSameOr(child, child.map(member => this.#toAllOfMember({ member, pass, below, ancestors })))
    }

    if (UNIONS.includes(key) && Array.isArray(child)) {
      // A member that is a `$ref` has the form of its target, which does not know the schema around it.
      const members = child.map(member =>
        this.#toForm(member, pass, ancestors, isPlainObject(member) && typeof member.$ref === 'string' ? NO_AROUND : below)
      )

      return toSameOr(child, members)
    }

    return this.#toForm(child, pass, ancestors)
  }

  /**
   * A member of an `allOf`, without the names that the object leaves out.
   * A member that is a `$ref` stays a `$ref` when the form of its target
   * leaves those names out too. If not, the member becomes the target,
   * written in place without the names.
   */
  #toAllOfMember({ member, pass, below, ancestors }: AllOfMember): unknown {
    // With nothing decided around the member, its own form is right: the target of a `$ref` is not read.
    const isDecided = below.out.size > 0 || below.keep.size > 0
    const target = isDecided && isPlainObject(member) && typeof member.$ref === 'string' ? this.#toRefEnd(member.$ref) : undefined

    if (!isPlainObject(member) || target === undefined || ancestors.has(target) || !this.#isCutBy(member, target, below, pass.side)) {
      return this.#toForm(member, pass, ancestors, below)
    }

    const inPlace = this.#toForm(target, pass, ancestors, below)
    const { $ref: _ref, ...beside } = member

    if (!this.#readsSiblings || Object.keys(beside).length === 0) {
      return inPlace
    }

    const besideForm = this.#toFormObject({ value: beside, pass, ancestors, around: below })

    return { ...besideForm, allOf: [...(Array.isArray(besideForm.allOf) ? besideForm.allOf : []), inPlace] }
  }

  /** The schema that `$ref` leads to, through each schema that is only a `$ref`. */
  #toRefEnd($ref: string, seen: Set<string> = new Set()): Record<string, unknown> | undefined {
    const target = this.#resolve($ref)

    if (!isPlainObject(target) || seen.has($ref)) {
      return undefined
    }

    seen.add($ref)

    const isOnlyRef = typeof target.$ref === 'string' && (!this.#readsSiblings || Object.keys(target).length === 1)

    return isOnlyRef && typeof target.$ref === 'string' ? this.#toRefEnd(target.$ref, seen) : target
  }

  /**
   * True when the form of `side` of `target` differs from what the schema
   * around it decides: the form leaves out a name that the schema keeps,
   * or it keeps a name, as a property or in a `required`, that the schema
   * leaves out.
   */
  #isCutBy(member: Record<string, unknown>, target: Record<string, unknown>, { out, keep }: Around, side: SchemaSide): boolean {
    const marked = this.#toOwnMarked(member, side)

    if ([...keep].some(name => marked.has(name))) {
      return true
    }

    const { declared, required } = out.size === 0 ? NO_GROUP_NAMES : this.#toGroupNames(target)

    return [...out].some(name => (declared.has(name) || required.has(name)) && !marked.has(name))
  }

  /**
   * A `$ref` as the side of `pass` reads it. A `$ref` to a component that
   * has a form of the side points at the form. So does a `$ref` to a place
   * below the component, when the form has that place.
   */
  #toFormRef($ref: string, pass: Pass): string {
    const target = this.#toTarget($ref)

    if (target === undefined) {
      return $ref
    }

    const { key, segments } = target
    const { side, scan } = pass

    if (key === undefined) {
      if (scan !== undefined) {
        this.#placeRefs.push({ segments, side })
      }

      return $ref
    }

    const isHeld = segments.length === 0 || this.#isInForm(this.#schemas[key], segments, side, this.#toComponentAround(key))

    if (scan !== undefined && isHeld) {
      scan.refs.add(key)
    } else if (scan !== undefined) {
      this.#pinned.add(key)
    }

    const formKey = this.#toFormKey(key, side)

    return formKey === undefined || !isHeld ? $ref : [toWrittenSchemaRef(formKey), ...segments.map(toRefSegment)].join('/')
  }

  /** A discriminator with each value of its `mapping` that names a component with a form of the side pointed at that form. */
  #toFormDiscriminator(discriminator: Record<string, unknown>, { side, scan }: Pass): Record<string, unknown> {
    const toMapped = (value: unknown): unknown => {
      const name = typeof value === 'string' ? this.#toMappedName(value) : undefined
      const formKey = this.#toFormKey(name, side)

      if (name !== undefined) {
        scan?.refs.add(name)
      }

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

  /** The key of the form of `side` of the component `key`. `undefined` when it has none. */
  #toFormKey(key: string | undefined, side: SchemaSide): string | undefined {
    return key === undefined ? undefined : this.#formKeys.get(key)?.[side]
  }
}

type FormObject = {
  value: Record<string, unknown>
  pass: Pass
  ancestors: Ancestors
  /** What the schema around `value` decides for the same object. */
  around: Around
}

type FormEntry = {
  key: string
  child: unknown
  pass: Pass
  /** What the schema with the keyword decides for its object. */
  below: Around
  ancestors: Ancestors
}

type AllOfMember = {
  member: unknown
  pass: Pass
  /** What the schema with the `allOf` decides for its object. */
  below: Around
  ancestors: Ancestors
}

/** A `required` without the names of `leftOut`. `undefined` when it loses each of its names. */
const toRequired = (required: unknown, leftOut: Names): unknown => {
  if (!Array.isArray(required) || leftOut.size === 0) {
    return required
  }

  const names = required.filter(name => !leftOut.has(name))

  if (names.length === required.length) {
    return required
  }

  return names.length === 0 ? undefined : names
}

/** `given` when `made` has the same items, and `made` if not. */
const toSameOr = (given: readonly unknown[], made: unknown[]): readonly unknown[] =>
  made.length === given.length && made.every((item, index) => item === given[index]) ? given : made

/** A segment of a pointer as a `$ref` has it. */
/** The name of the property that the discriminator of `schema` reads. */
const toDiscriminatorName = ({ discriminator }: Record<string, unknown>): string[] =>
  isPlainObject(discriminator) && typeof discriminator.propertyName === 'string' ? [discriminator.propertyName] : []

/** The `$ref` of each member of the `anyOf` and of the `oneOf` of `schema` that is a `$ref`. */
const toUnionRefs = (schema: Record<string, unknown>): string[] =>
  UNIONS.flatMap(key => (Array.isArray(schema[key]) ? schema[key] : [])).flatMap(member =>
    isPlainObject(member) && typeof member.$ref === 'string' ? [member.$ref] : []
  )

const toRefSegment = (segment: string): string => escapeSegment(segment).replaceAll('%', '%25')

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
 * models. The request form of a schema is the schema without its `readOnly`
 * properties, and the response form is the schema without its `writeOnly`
 * properties:
 *
 * - The schema of a body, a response, a parameter or a header becomes the
 *   form of its side.
 * - A component changes where it is only when every reference to it has
 *   the same side. Then it becomes the form of that side.
 * - A component `Record` that a request and a response reach, and whose two
 *   forms differ, becomes `RecordRequest` and `RecordResponse`. Each `$ref`
 *   to it is pointed at the form of its side, in a discriminator `mapping`
 *   too. A form that refers to a component with a form of its own differs,
 *   so what refers to such a component gets forms too.
 * - A component that one side reaches, and that a place without a side
 *   refers to, stays as written, and the side gets one form.
 *
 * Only the operations under `paths` have a side. A webhook, a callback, a
 * component that no operation reaches, and a media type of
 * `components.mediaTypes` that both sides use have none. Such a place
 * stays as written, with each component that it refers to: a component
 * with two forms stays beside them. A side reaches a schema through each
 * `$ref`, but not through a property that its form leaves out.
 *
 * A `$ref` to a place below a component is a use of the component. It is
 * pointed at the same place in the form of its side. When the form does
 * not have the place, the `$ref` stays and the component stays as written.
 * The schema of a position that a `$ref` of another side, or of a place
 * without a side, points into stays as written.
 *
 * A schema is marked when it has the keyword, or is a `$ref` to a marked
 * schema, or has a marked member in its `allOf`. In OpenAPI 3.0 a `$ref`
 * is read alone. A form leaves out each property whose schema is marked,
 * but for two:
 *
 * - The property that a discriminator names.
 * - A property that another member of the same `allOf` has again without
 *   the keyword. The target of a `$ref` member and an `allOf` inside the
 *   `allOf` count.
 *
 * The name of a property that a form leaves out leaves each `required` of
 * the same object: that of the schema, of each member of its `allOf`, of
 * each member of its `anyOf` and `oneOf` that is not a `$ref`, and the one
 * beside a union whose members mark the property. When the form of the
 * target of a `$ref` member of an `allOf` decides another way than the
 * object, the form of the object has the target in place of the `$ref`.
 *
 * A taken key gets a counter (`toFreeKey`). Only what changes is copied:
 * the result shares every other part with `document`, which is not
 * changed. A document with no `readOnly` and no `writeOnly` is given back,
 * and so is a document that the step wrote.
 */
export const splitSchemaForms = <T>(document: T): SplitSchemaFormsResult<T> => {
  // Most documents have the keywords in their components: those are read first, so the check ends early.
  const hasKeyword = isPlainObject(document) && [document.components, document].some(part => isPlainObject(part) && hasFormKeyword(part))

  if (!isPlainObject(document) || !hasKeyword) {
    return { document, forms: {}, changed: [], removed: [], refs: undefined }
  }

  return new FormSplit(document).run()
}
