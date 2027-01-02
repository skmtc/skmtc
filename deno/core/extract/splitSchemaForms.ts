import { setOwn } from '@/helpers/ownKeys.ts'
import { toFreeKey } from '@/helpers/toFreeKey.ts'
import { toRawRefTarget, toRefParts, toRefPathSegments, toWrittenSchemaRef } from '@/helpers/refFns.ts'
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

/**
 * Why a schema stays as the document has it:
 *
 * - `'no-side'`: a place without a side refers to it. That is a webhook, a
 *   callback, a component that no operation uses, a position that both
 *   sides read, or a part of the document that the parser does not read.
 * - `'ref-below'`: a `$ref` points to a place below it.
 * - `'discriminator'`: a discriminator names a property that a form of it
 *   leaves out.
 *
 * A schema that stays as written keeps what it refers to as written, with
 * the same reason.
 */
export type KeptReason = 'no-side' | 'ref-below' | 'discriminator'

/** A schema that stays as the document has it. */
export type KeptSchema = {
  /** The pointer of the schema in the document. */
  pointer: string
  reason: KeptReason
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
  /** Each schema that stays as the document has it, where the form of a side would change it. */
  kept: KeptSchema[]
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

/**
 * What the form of one side does with the properties of one object: those
 * of a schema, of each member of its `allOf`, and of each target of a
 * `$ref` among them.
 */
type Group = {
  /** The names that the form leaves out. */
  marked: Names
  /**
   * The names that the form never leaves out: a schema of the object marks
   * the property, and another has it again without the mark.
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

/** The value at `segments` of the document. */
const toValueAt = (document: unknown, segments: readonly string[]): unknown =>
  segments.reduce<unknown>((value, segment) => {
    if (Array.isArray(value)) {
      return /^\d+$/.test(segment) ? value[Number(segment)] : undefined
    }

    return isPlainObject(value) && Object.hasOwn(value, segment) ? value[segment] : undefined
  }, document)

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

/** Where a schema is: in a component schema, or in the schema of a position of an operation. */
type Home = { key: string | undefined; source: string | undefined }

/** A place of the document to read for what it refers to, and why what it refers to stays as written. */
type Zone = { segments: readonly string[]; reason: KeptReason }

/** One run of {@link splitSchemaForms} on a document. */
class FormSplit<T extends Record<string, unknown>> {
  #document: T
  #schemas: Record<string, unknown>
  /** True when the version reads the keywords beside a `$ref`: OpenAPI 3.1 and later. */
  #readsSiblings: boolean
  /** What each side reads of each component schema that it reaches, by the key of the component. */
  #scans: Record<SchemaSide, Map<string, Scan>> = { request: new Map(), response: new Map() }
  /** The key of each component schema that stays as written, and why. */
  #keptKeys: Map<string, KeptReason> = new Map()
  /** The pointer of each position whose schema stays as written, and why. */
  #keptRoots: Map<string, KeptReason> = new Map()
  /** Each value of a keyword for data, or of an extension, in a schema that a side reads. The parser does not read a `$ref` there. */
  #data: unknown[] = []
  /** Each schema that stays as written, in the order in which it was found: what it refers to stays too. */
  #keptZones: Zone[] = []
  #targets: Map<string, RefTarget | undefined> = new Map()
  #resolved: Map<string, unknown> = new Map()
  /** Whether a schema is marked, by the keyword and the schema. */
  #marks: Record<string, Map<object, boolean>> = { readOnly: new Map(), writeOnly: new Map() }
  #groups: Record<SchemaSide, Map<object, Group>> = { request: new Map(), response: new Map() }
  #members: Map<object, Record<string, unknown>[]> = new Map()
  /** Each schema whose {@link Group} is being read. */
  #grouping: Set<object> = new Set()
  /** Each schema whose unions are being read. */
  #inUnions: Set<object> = new Set()
  #roots: Map<string, Root> = new Map()
  /** The pointer of each body, response, parameter, header and media type that an operation refers to. */
  #used: string[] = []
  /** The pointer of each position that both sides read, and that a form of a side would change. */
  #twoSided: string[] = []
  /** The positions at each pointer above a position, and at its own. */
  #rootsBelow: Map<string, string[]> | undefined
  #near: Map<string, string[]> = new Map()
  /** For a component schema, the components whose `allOf` refers to it. */
  #children: Map<string, string[]> | undefined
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

    const sided = this.#read()

    // No form leaves out a property: nothing changes, and nothing more is read.
    if (sided === undefined) {
      return { document: this.#document, forms: {}, changed: [], removed: [], kept: [], refs: undefined }
    }

    this.#keepByShape()
    this.#keepWithoutSide(sided)
    this.#nameForms()

    const rewrite = new Rewrite(this.#document)
    const changed: ChangedSchema[] = []
    const written: Record<string, unknown> = {}
    const formSchemas: Record<string, unknown> = {}
    const forms: Record<string, SchemaForm> = {}

    sided.forEach(({ root, side, scan }) => {
      const isChanged = !this.#keptRoots.has(root.source) && this.#needsForm(scan, side)
      const value = isChanged ? this.#toForm(root.schema, { side, scan: undefined }) : root.schema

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
            setOwn(formSchemas, formKey, this.#toForm(schema, { side, scan: undefined }))
            setOwn(forms, formKey, { source: key, side })
          }
        })

        return
      }

      // A component with no form under a key of its own: it stays as written, or one side uses it, or its forms are equal.
      const [side, other] = this.#toSides(key)
      const scan = side === undefined || other !== undefined || this.#keptKeys.has(key) ? undefined : this.#scans[side].get(key)
      const isChanged = side !== undefined && scan !== undefined && this.#needsForm(scan, side)
      const value = isChanged ? this.#toForm(schema, { side, scan: undefined }) : schema

      if (value !== schema) {
        changed.push({ pointer: toJsonPointer(['components', 'schemas', key]), value })
      }

      setOwn(written, key, value)
    })

    const kept = this.#toKept(sided)

    if (changed.length === 0 && this.#formKeys.size === 0) {
      return { document: this.#document, forms, changed, removed: [], kept, refs: undefined }
    }

    Object.entries(formSchemas).forEach(([key, schema]) => setOwn(written, key, schema))
    rewrite.set(['components', 'schemas'], written)

    return { document: rewrite.document, forms, changed, removed: [...this.#formKeys.keys()], kept, refs: toDocumentRefs(rewrite.document) }
  }

  /** Each schema that stays as written, and that the form of a side would change. */
  #toKept(sided: SidedRoot[]): KeptSchema[] {
    const roots = sided.flatMap(({ root, scan }): KeptSchema[] => {
      const reason = this.#keptRoots.get(root.source)

      return reason === undefined || !scan.drops ? [] : [{ pointer: root.source, reason }]
    })
    const components = [...this.#keptKeys].flatMap(([key, reason]): KeptSchema[] =>
      SIDES.some(side => this.#scans[side].get(key)?.drops === true)
        ? [{ pointer: toJsonPointer(['components', 'schemas', key]), reason }]
        : []
    )

    return [...roots, ...this.#twoSided.map((pointer): KeptSchema => ({ pointer, reason: 'no-side' })), ...components]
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
    }, pointer => this.#used.push(pointer))

    return roots
  }

  /**
   * Reads the document for each side, and gives the positions that have one
   * side. A position is not one of them when both sides read it (a media
   * type of `components.mediaTypes`). `undefined` when no form leaves a
   * property out.
   */
  #read(): SidedRoot[] | undefined {
    const sided = [...this.#roots.values()].flatMap((root): SidedRoot[] => {
      const [side, other] = [...root.sides]

      return side === undefined || other !== undefined ? [] : [{ root, side, scan: this.#toScan(root.schema, side) }]
    })

    sided.forEach(({ scan, side }) => this.#reach(scan, side))

    // A position that both sides read stays as written. It is read for each side, to know what the sides reach and whether a form would change it.
    this.#roots.forEach(root => {
      if (root.sides.size > 1) {
        const scans = SIDES.map(side => ({ side, scan: this.#toScan(root.schema, side) }))

        scans.forEach(({ side, scan }) => this.#reach(scan, side))

        if (scans.some(({ scan }) => scan.drops)) {
          this.#twoSided.push(root.source)
        }
      }
    })

    const drops =
      this.#twoSided.length > 0 ||
      sided.some(({ scan }) => scan.drops) ||
      SIDES.some(side => [...this.#scans[side].values()].some(scan => scan.drops))

    return drops ? sided : undefined
  }

  #keepKey(key: string, reason: KeptReason): void {
    if (!this.#keptKeys.has(key)) {
      this.#keptKeys.set(key, reason)
      this.#keptZones.push({ segments: ['components', 'schemas', key], reason })
    }
  }

  #keepRoot(source: string, reason: KeptReason): void {
    if (!this.#keptRoots.has(source)) {
      this.#keptRoots.set(source, reason)
      this.#keptZones.push({ segments: fromJsonPointer(source) ?? [], reason })
    }
  }

  /** The pointer of each position whose schema is at `segments`, above it or below it. */
  #toRootsNear(segments: readonly string[]): string[] {
    const pointer = toJsonPointer(segments)
    const known = this.#near.get(pointer)

    if (known !== undefined) {
      return known
    }

    const above = segments.flatMap((_, index) => {
      const prefix = toJsonPointer(segments.slice(0, index))

      return this.#roots.has(prefix) ? [prefix] : []
    })
    const near = [...above, ...(this.#toRootsBelow().get(pointer) ?? [])]

    this.#near.set(pointer, near)

    return near
  }

  /** The positions at each pointer above a position, and at its own: read one time. */
  #toRootsBelow(): Map<string, string[]> {
    if (this.#rootsBelow === undefined) {
      const below = new Map<string, string[]>()

      this.#roots.forEach((_, source) => {
        const segments = fromJsonPointer(source) ?? []

        segments.forEach((_, index) => {
          const prefix = toJsonPointer(segments.slice(0, index + 1))
          const sources = below.get(prefix)

          if (sources === undefined) {
            below.set(prefix, [source])
          } else {
            sources.push(source)
          }
        })
      })

      this.#rootsBelow = below
    }

    return this.#rootsBelow
  }

  /**
   * Keeps as written each schema with a form that is not plain to make: a
   * `$ref` points to a place below it, or a discriminator names a property
   * that a form leaves out. The sides are not read for this.
   */
  #keepByShape(): void {
    Object.entries(this.#schemas).forEach(([key, schema]) => this.#readShape(schema, { key, source: undefined }, new Set()))
    this.#roots.forEach(({ source, schema }) => this.#readShape(schema, { key: undefined, source }, new Set()))
  }

  #readShape(value: unknown, home: Home, ancestors: Ancestors): void {
    if (typeof value !== 'object' || value === null || ancestors.has(value)) {
      return
    }

    ancestors.add(value)

    if (isPlainObject(value)) {
      const mapped = isPlainObject(value.discriminator) ? toMappingValues(value.discriminator).map(name => this.#toMapped(name)) : []
      const targets = [typeof value.$ref === 'string' ? this.#toTarget(value.$ref) : undefined, ...mapped]

      // The schema that has such a `$ref` stays too. A form of it can leave the `$ref` out, and a second run would then read another document.
      if (targets.filter(target => this.#keepBelow(target)).length > 0) {
        this.#keepHome(home, 'ref-below')
      }

      if (isPlainObject(value.discriminator)) {
        this.#readDiscriminator(value, value.discriminator, home)
      }
    }

    Object.values(value).forEach(child => this.#readShape(child, home, ancestors))
    ancestors.delete(value)
  }

  /** A `$ref` in a schema to a place below a component schema keeps the component as written. One to a position, or to a place in one, keeps the schema of that position. */
  #keepBelow(target: RefTarget | undefined): boolean {
    if (target === undefined) {
      return false
    }

    if (target.key === undefined) {
      const near = this.#toRootsNear(target.segments)

      near.forEach(source => this.#keepRoot(source, 'ref-below'))

      return near.length > 0
    }

    if (target.segments.length > 0) {
      this.#keepKey(target.key, 'ref-below')
    }

    return target.segments.length > 0
  }

  #keepHome({ key, source }: Home, reason: KeptReason): void {
    if (key !== undefined) {
      this.#keepKey(key, reason)
    }

    if (source !== undefined) {
      this.#keepRoot(source, reason)
    }
  }

  /** The components whose `allOf` refers to the component schema `key`, and those whose `allOf` refers to them. */
  #toChildren(key: string): string[] {
    if (this.#children === undefined) {
      const children = new Map<string, string[]>()

      Object.entries(this.#schemas).forEach(([child, schema]) => {
        const members = isPlainObject(schema) && Array.isArray(schema.allOf) ? schema.allOf : []

        members.forEach(member => {
          const target = isPlainObject(member) && typeof member.$ref === 'string' ? this.#toTarget(member.$ref) : undefined

          if (target?.key !== undefined && target.segments.length === 0) {
            children.set(target.key, [...(children.get(target.key) ?? []), child])
          }
        })
      })

      this.#children = children
    }

    const found = new Set<string>()
    const pending = [key]

    for (const parent of pending) {
      const children = this.#children.get(parent) ?? []

      children.forEach(child => {
        if (child !== key && !found.has(child)) {
          found.add(child)
          pending.push(child)
        }
      })
    }

    return [...found]
  }

  /** True when `schema` has the property `name` as one that a form of one of `sides` leaves out: in it, in a member of its `allOf`, `anyOf` or `oneOf`, or in the target of a `$ref`. */
  #marksProperty(schema: unknown, name: string, sides: SchemaSide[], seen: Set<object>): boolean {
    if (!isPlainObject(schema) || seen.has(schema)) {
      return false
    }

    seen.add(schema)

    const { properties, $ref } = schema

    if (isPlainObject(properties) && sides.some(side => this.#isMarked(properties[name], KEYWORD[side]))) {
      return true
    }

    const members = ['allOf', ...UNIONS].flatMap(key => (Array.isArray(schema[key]) ? schema[key] : []))
    const below = [typeof $ref === 'string' ? this.#resolve($ref) : undefined, ...members]

    return below.some(member => this.#marksProperty(member, name, sides, seen))
  }

  /**
   * A discriminator that names a property which a form leaves out: in the
   * schema with the discriminator, or in a schema that the union can be.
   * The schema with the discriminator and each such schema stay as written.
   */
  #readDiscriminator(schema: Record<string, unknown>, discriminator: Record<string, unknown>, home: Home): void {
    const { propertyName } = discriminator
    const root = home.source === undefined ? undefined : this.#roots.get(home.source)
    // A form of a side that does not reach the schema is never made.
    const sides = home.key === undefined ? [...(root?.sides ?? [])] : this.#toSides(home.key)

    if (typeof propertyName !== 'string' || sides.length === 0) {
      return
    }

    // With the discriminator on a base, each schema that has the base in its `allOf` is one that the base can be.
    const children = home.key !== undefined && this.#schemas[home.key] === schema ? this.#toChildren(home.key) : []
    const mapped = toMappingValues(discriminator).flatMap(name => {
      const key = this.#toMappedName(name)

      return key === undefined ? [] : [key]
    })
    const members = [schema, ...[...mapped, ...children].map(key => this.#schemas[key])]
    const seen = new Set<object>()

    if (members.some(member => this.#marksProperty(member, propertyName, sides, seen))) {
      // What these refer to stays too: each schema that the union can be.
      this.#keepHome(home, 'discriminator')
      ;[...mapped, ...children].forEach(key => this.#keepKey(key, 'discriminator'))
    }
  }

  /**
   * Keeps as written what a place without a side refers to: a webhook, a
   * callback, a component that no operation uses, and each other part of
   * the document that no side reads. A schema that stays as written keeps
   * what it refers to as written too.
   */
  #keepWithoutSide(sided: SidedRoot[]): void {
    // The component entries that an operation refers to, and those with a position of one side in them.
    const toEntry = (pointer: string): string => toJsonPointer((fromJsonPointer(pointer) ?? []).slice(0, 3))
    const read = new Set([...this.#used, ...sided.map(({ root }) => root.source)].map(toEntry))
    const isRead = (segments: readonly string[]): boolean => read.has(toJsonPointer(segments))
    const { paths, webhooks, components } = this.#document
    const zones: Zone[] = []
    const add = (segments: readonly string[], reason: KeptReason): void => {
      zones.push({ segments, reason })
    }

    if (webhooks !== undefined) {
      add(['webhooks'], 'no-side')
    }

    // A component that no side reads is a place without a side. In one that a side reads, the side reads the positions only.
    const unread: string[][] = []
    const partlyRead: string[][] = []

    if (isPlainObject(components)) {
      Object.entries(components).forEach(([bucket, entries]) => {
        if (isPlainObject(entries)) {
          Object.keys(entries).forEach(name => {
            const isSided = bucket === 'schemas' ? this.#toSides(name).length > 0 : isRead(['components', bucket, name])

            if (!isSided) {
              unread.push(['components', bucket, name])
            } else if (bucket !== 'schemas') {
              partlyRead.push(['components', bucket, name])
            }
          })
        }
      })
    }

    unread.forEach(segments => add(segments, 'no-side'))

    // A position that both sides read stays as written. So does one in a webhook or a callback that an operation refers to.
    this.#roots.forEach(({ source, sides }) => {
      const segments = fromJsonPointer(source) ?? []
      const [first, second, , fourth] = segments
      const isInPlaceWithoutSide =
        first === 'webhooks' || (first === 'paths' && fourth === 'callbacks') || (first === 'components' && second === 'callbacks')

      if (sides.size > 1) {
        add(segments, 'no-side')
      } else if (isInPlaceWithoutSide) {
        this.#keepRoot(source, 'no-side')
      }
    })

    const walked = new Set<string>()
    const keep = (target: RefTarget | undefined, reason: KeptReason, isHolderRead: boolean): void => {
      if (target === undefined) {
        return
      }

      if (target.key !== undefined) {
        this.#keepKey(target.key, reason)

        return
      }

      // An operation under `paths` refers to its body, its responses and its parameters: the side reads those.
      if (!isHolderRead) {
        add(target.segments, reason)
        this.#toRootsNear(target.segments).forEach(source => this.#keepRoot(source, reason))
      }
    }
    // `pointer`: where the value is in the document, when the positions of the sides can be below it.
    const readRefs = (value: unknown, reason: KeptReason, isHolderRead: boolean, pointer: string | undefined): void => {
      if (typeof value !== 'object' || value === null) {
        return
      }

      if (isPlainObject(value)) {
        if (typeof value.$ref === 'string') {
          keep(this.#toTarget(value.$ref), reason, isHolderRead)
        }

        if (isPlainObject(value.discriminator)) {
          toMappingValues(value.discriminator).forEach(name => keep(this.#toMapped(name), reason, isHolderRead))
        }
      }

      Object.entries(value).forEach(([key, child]) => {
        const below = pointer === undefined ? undefined : `${pointer}/${escapeSegment(key)}`

        // The schema of a position under `paths` is read by its side, or is a place of its own here.
        if (below !== undefined && this.#roots.has(below)) {
          return
        }

        readRefs(child, reason, isHolderRead && key !== 'callbacks', below)
      })
    }

    // The parts of `paths` that no side reads: a callback, and what is beside the positions. The sides read the positions.
    readRefs(paths, 'no-side', true, toJsonPointer(['paths']))
    partlyRead.forEach(segments => readRefs(toValueAt(this.#document, segments), 'no-side', true, toJsonPointer(segments)))
    this.#data.forEach(value => readRefs(value, 'no-side', false, undefined))

    const done = { count: 0 }
    const addKept = (): void => {
      while (done.count < this.#keptZones.length) {
        const zone = this.#keptZones[done.count]

        done.count += 1

        if (zone !== undefined) {
          zones.push(zone)
        }
      }
    }

    addKept()

    // `zones` grows while it is walked: a place that stays as written keeps what it refers to as written.
    for (const { segments, reason } of zones) {
      const pointer = toJsonPointer(segments)

      if (!walked.has(pointer)) {
        walked.add(pointer)
        readRefs(toValueAt(this.#document, segments), reason, false, undefined)
        addKept()
      }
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
        const reached = this.#toScan(this.#schemas[key], side)

        scans.set(key, reached)
        reached.refs.forEach(ref => pending.push(ref))
      }
    }
  }

  /** What `side` reads of `schema`: the form of the side, before any component has a form under a key of its own. */
  #toScan(schema: unknown, side: SchemaSide): Scan {
    const scan: Scan = { drops: false, refs: new Set() }

    scan.drops = this.#toForm(schema, { side, scan }) !== schema

    return scan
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

    // With no marked property, no form leaves a name out.
    if (marked.length + inUnions.length === 0) {
      return EMPTY_GROUP
    }

    // A schema of the object that has the property again without the mark says what the property is for this object: it stays.
    const plain = members.flatMap(member => this.#toPlainNames(member, side))
    const kept = [...marked, ...inUnions].filter(name => plain.includes(name))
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

  /** The names that the form of `side` of `schema` leaves out when nothing around it decides. */
  #toOwnMarked(schema: Record<string, unknown>, side: SchemaSide): Names {
    return this.#toGroup(schema, side).marked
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

  /**
   * Chooses the components that get a form under a key of its own, and
   * gives each form its key. A component is a candidate when both sides
   * reach it, and it does not stay as written. A candidate gets its forms
   * when a form differs from it, or refers to a component that gets forms.
   */
  #nameForms(): void {
    const keys = Object.keys(this.#schemas)
    const toScans = (key: string): Scan[] => SIDES.flatMap(side => this.#scans[side].get(key) ?? [])
    const candidates = keys.filter(key => this.#toSides(key).length === 2 && !this.#keptKeys.has(key))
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

      if (key === 'discriminator' && isPlainObject(child)) {
        return this.#toFormDiscriminator(child, value, pass)
      }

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
        this.#data.push(child)
      }

      return child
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
   * A `$ref` as the side of `pass` reads it: a `$ref` to a component that
   * has a form of the side points at the form. A component with a `$ref`
   * to a place below it has no forms, so such a `$ref` stays.
   */
  #toFormRef($ref: string, { side, scan }: Pass): string {
    const target = this.#toTarget($ref)

    if (target?.key === undefined) {
      return $ref
    }

    scan?.refs.add(target.key)

    const formKey = target.segments.length === 0 ? this.#toFormKey(target.key, side) : undefined

    return formKey === undefined ? $ref : toWrittenSchemaRef(formKey)
  }

  /**
   * The discriminator of `schema` for the side of the pass. Each value of
   * its `mapping` that names a component with a form of the side points at
   * that form. A member of the union that no value names has the name of
   * its component as its value (OpenAPI, Discriminator Object). So a member
   * that is pointed at a form gets an entry with the name of the component
   * that the document has: the value of the property does not change.
   */
  #toFormDiscriminator(discriminator: Record<string, unknown>, schema: Record<string, unknown>, { side, scan }: Pass): Record<string, unknown> {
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
    const given = isPlainObject(mapping) ? mapping : {}
    const named = new Set(toMappingValues(discriminator).flatMap(value => this.#toMappedName(value) ?? []))
    const implied = toUnionRefs(schema).flatMap(($ref): [string, unknown][] => {
      const target = this.#toTarget($ref)
      const key = target === undefined || target.segments.length > 0 ? undefined : target.key
      const formKey = this.#toFormKey(key, side)

      return key === undefined || formKey === undefined || named.has(key) || Object.hasOwn(given, key) ? [] : [[key, toWrittenSchemaRef(formKey)]]
    })
    const mapped = toRecord([...Object.entries(given).map(([name, value]): [string, unknown] => [name, toMapped(value)]), ...implied])
    const isSameMapping = implied.length === 0 && Object.keys(given).every(name => given[name] === mapped[name])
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

/** The `$ref` of each member of the `anyOf` and of the `oneOf` of `schema` that is a `$ref`. */
const toUnionRefs = (schema: Record<string, unknown>): string[] =>
  UNIONS.flatMap(key => (Array.isArray(schema[key]) ? schema[key] : [])).flatMap(member =>
    isPlainObject(member) && typeof member.$ref === 'string' ? [member.$ref] : []
  )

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
 *
 * The step makes forms in the plain case only. In three cases a schema
 * stays as the document has it, with each property ({@link KeptReason}),
 * and each schema that it refers to stays too:
 *
 * - A place without a side refers to it. Only the operations under `paths`
 *   have a side. A webhook, a callback, a component that no operation
 *   reaches, and a media type of `components.mediaTypes` that both sides
 *   use have none.
 * - A `$ref` points to a place below it, or to the schema of a position by
 *   its path. The schema that has the `$ref` stays too.
 * - A discriminator names a property that a form of a side that reaches it
 *   leaves out: in the schema with the discriminator, in a schema that the
 *   union can be, or in a schema with that schema in its `allOf`.
 *
 * `kept` of the result names each such schema that a form would change. A
 * side reaches a schema through each `$ref`, but not through a property
 * that its form leaves out.
 *
 * A schema is marked when it has the keyword, or is a `$ref` to a marked
 * schema, or has a marked member in its `allOf`. In OpenAPI 3.0 a `$ref`
 * is read alone. A form leaves out each property whose schema is marked,
 * but for one: a property that another schema of the same object has again
 * without the keyword. That is another member of the same `allOf` (the
 * target of a `$ref` member and an `allOf` inside the `allOf` count), or
 * the schema beside an `anyOf` or a `oneOf` whose member marks it.
 *
 * With no `mapping`, the value of a discriminator is the name of the
 * schema. So the form of a union gets a `mapping` entry with the name that
 * the document has, for each member that gets a form.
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
    return { document, forms: {}, changed: [], removed: [], kept: [], refs: undefined }
  }

  return new FormSplit(document).run()
}
