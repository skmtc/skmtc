import { fromModelKey, isRef, toRawRefTarget, toRefParts, toRefPointer } from '@/helpers/refFns.ts'
import { isTextMediaType } from '@/oas/mediaType/textMediaType.ts'
import { isPlainObject } from '@/parse/isPlainObject.ts'
import { addSchemaRefTargets, canNameSchema } from '@/parse/toCyclicRefs.ts'
import { escapeSegment, toPointersAbove } from '@/types/JsonPointer.ts'
import { methodValues } from '@/types/Method.ts'

/** The kinds of position, in the operations of a document, that reach a schema. */
export type SchemaPosition = {
  /** A request reaches it: a request body or a parameter. */
  request: boolean
  /** A response reaches it: the body of a response or a response header. */
  response: boolean
  /** A position that can carry bytes reaches it, such as a `multipart/form-data` body. */
  bytes: boolean
  /**
   * The pointer of the first position that reaches it where a value can only
   * be text: the `schema` of a JSON body, or of a parameter. `undefined` when
   * none does.
   */
  text: string | undefined
}

type Side = 'request' | 'response'

/** A value of the document and its pointer. */
type Placed = { pointer: string; value: unknown }

/** A body, a response, a parameter or a header as the document has it, and its pointer. */
type Holder = { pointer: string; value: Record<string, unknown> }

/** A schema that a position reaches through a `$ref`. */
type Reached = { pointer: string; position: SchemaPosition }

/** The schema of a position, as the document has it. */
type Root = Reached & { schema: unknown }

/** The keys of a media type that hold a schema. `itemSchema` is OpenAPI 3.2. */
const MEDIA_TYPE_SCHEMAS = ['schema', 'itemSchema']

/** The keys of a path item that hold an operation. */
const METHODS: ReadonlySet<string> = new Set(methodValues)

const toChildPointer = (pointer: string, key: string | number): string => `${pointer}/${escapeSegment(String(key))}`

/** The position of the schema at `pointer`, which `side` holds. */
const toPosition = (side: Side, pointer: string, isText: boolean): SchemaPosition => ({
  request: side === 'request',
  response: side === 'response',
  bytes: !isText,
  text: isText ? pointer : undefined
})

/** The kinds of both positions. The first text position is that of `first`, when it has one. */
export const mergePositions = (first: SchemaPosition, second: SchemaPosition): SchemaPosition => ({
  request: first.request || second.request,
  response: first.response || second.response,
  bytes: first.bytes || second.bytes,
  text: first.text ?? second.text
})

const isSamePosition = (first: SchemaPosition, second: SchemaPosition): boolean =>
  first.request === second.request &&
  first.response === second.response &&
  first.bytes === second.bytes &&
  first.text === second.text

/** Calls `read` with each entry of an object or an array of the document, and the pointer of the entry. */
const readEntries = ({ pointer, value }: Placed, read: (entry: Placed) => void): void => {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => read({ pointer: toChildPointer(pointer, index), value: entry }))
  } else if (isPlainObject(value)) {
    Object.entries(value).forEach(([key, entry]) => read({ pointer: toChildPointer(pointer, key), value: entry }))
  }
}

/**
 * Which kinds of position reach each schema of a document, read from the
 * document as written. References are lazy while the document is parsed, so
 * the parsed values cannot say this in time.
 *
 * A position is the `schema` of a media type of a request body or of a
 * response, and the `schema` or `content` of a parameter or of a response
 * header. Only the operations under `paths` have positions: a schema that
 * only a webhook or a callback uses has none. A position reaches its own
 * schema, and each schema that a `$ref` inside a reached schema points at.
 *
 * One walk of the operations builds it. Each schema that a `$ref` points at
 * is read once for its own `$ref`s, and a kind goes on from a schema only
 * when it is new there, so a cycle of `$ref`s ends.
 */
export class SchemaPositions {
  #document: unknown
  /** By the pointer of each position's schema and of each schema that a `$ref` reaches. */
  #positions: Map<string, SchemaPosition> = new Map()
  /** The pointer of each schema that the `$ref`s inside a schema point at, by the pointer of that schema. Only for a schema that a `$ref` points at: more than one position can reach it. */
  #targets: Map<string, readonly string[]> = new Map()
  /** The pointer of the schema that a `$ref` points at, by the `$ref`. `undefined` when it cannot point at a schema. */
  #refPointers: Map<string, string | undefined> = new Map()
  /** Each body, response, parameter and header that a `$ref` led to, by its side and pointer. */
  #read: Set<string> = new Set()

  constructor(document: unknown) {
    this.#document = document

    readEntries({ pointer: '#/paths', value: isPlainObject(document) ? document.paths : undefined }, pathItem =>
      this.#readPathItem(pathItem)
    )

    // Only the walk reads these.
    this.#targets = new Map()
    this.#refPointers = new Map()
    this.#read = new Set()
  }

  /**
   * The kinds of position that reach the schema at `pointer`: the schema of
   * a position, or one that a `$ref` points at, such as a component.
   * `undefined` when no operation reaches it.
   */
  at(pointer: string): SchemaPosition | undefined {
    return this.#positions.get(pointer)
  }

  /**
   * The kinds of position that reach the schema at `pointer` or a schema
   * that it is inside: a property of a component is in each position that
   * reaches the component. `undefined` when no operation reaches it.
   */
  around(pointer: string): SchemaPosition | undefined {
    return [pointer, ...toPointersAbove(pointer)]
      .flatMap(place => this.#positions.get(place) ?? [])
      .reduce<SchemaPosition | undefined>(
        (merged, position) => (merged === undefined ? position : mergePositions(merged, position)),
        undefined
      )
  }

  #readPathItem({ pointer, value }: Placed): void {
    if (!isPlainObject(value)) {
      return
    }

    this.#readParameters({ pointer: toChildPointer(pointer, 'parameters'), value: value.parameters })

    // In the order of the document, so the first text position of a schema is the first one written.
    Object.keys(value)
      .filter(key => METHODS.has(key))
      .forEach(method => this.#readOperation({ pointer: toChildPointer(pointer, method), value: value[method] }))
  }

  #readOperation({ pointer, value }: Placed): void {
    if (!isPlainObject(value)) {
      return
    }

    this.#readParameters({ pointer: toChildPointer(pointer, 'parameters'), value: value.parameters })

    const requestBody = this.#toHolder({ pointer: toChildPointer(pointer, 'requestBody'), value: value.requestBody }, 'request')

    if (requestBody !== undefined) {
      this.#readContent(requestBody, 'request')
    }

    readEntries({ pointer: toChildPointer(pointer, 'responses'), value: value.responses }, entry => {
      const response = this.#toHolder(entry, 'response')

      if (response !== undefined) {
        this.#readContent(response, 'response')

        readEntries({ pointer: toChildPointer(response.pointer, 'headers'), value: response.value.headers }, header =>
          this.#readSchemaHolder(header, 'response')
        )
      }
    })
  }

  #readParameters(parameters: Placed): void {
    readEntries(parameters, parameter => this.#readSchemaHolder(parameter, 'request'))
  }

  /** Reads a parameter or a header: its `schema` is a text position, and its `content` is as that of a body. */
  #readSchemaHolder(placed: Placed, side: Side): void {
    const holder = this.#toHolder(placed, side)

    if (holder === undefined) {
      return
    }

    const pointer = toChildPointer(holder.pointer, 'schema')
    const schema = holder.value.schema

    if (isPlainObject(schema)) {
      this.#reach({ pointer, position: toPosition(side, pointer, true), schema })
    }

    this.#readContent(holder, side)
  }

  /** Reads the `content` of a body, a response, a parameter or a header: each media type decides for its own schema. */
  #readContent({ pointer, value }: Holder, side: Side): void {
    const { content } = value

    if (!isPlainObject(content)) {
      return
    }

    Object.entries(content).forEach(([mediaType, entry]) => {
      // OpenAPI 3.2: a `$ref` to `components.mediaTypes`. The parser reads the media type that it names at the position of the entry.
      const item = isRef(entry) ? toRawRefTarget(this.#document, toRefParts({ $ref: entry.$ref })) : entry

      if (!isPlainObject(item)) {
        return
      }

      const isText = isTextMediaType(mediaType)
      const mediaTypePointer = toChildPointer(toChildPointer(pointer, 'content'), mediaType)

      MEDIA_TYPE_SCHEMAS.forEach(key => {
        const schema = item[key]
        const schemaPointer = toChildPointer(mediaTypePointer, key)

        if (isPlainObject(schema)) {
          this.#reach({ pointer: schemaPointer, position: toPosition(side, schemaPointer, isText), schema })
        }
      })
    })
  }

  /**
   * The object that `value` is, or that its `$ref`s lead to, with its
   * pointer. `undefined` when there is none, or when a `$ref` leads to one
   * that was read for `side` already, which also ends a loop of `$ref`s.
   */
  #toHolder({ pointer, value }: Placed, side: Side): Holder | undefined {
    if (!isPlainObject(value)) {
      return undefined
    }

    if (!isRef(value)) {
      return { pointer, value }
    }

    const parts = toRefParts({ $ref: value.$ref })
    const target = toRefPointer(parts)
    const key = `${side} ${target}`

    if (this.#read.has(key)) {
      return undefined
    }

    this.#read.add(key)

    return this.#toHolder({ pointer: target, value: toRawRefTarget(this.#document, parts) }, side)
  }

  /**
   * Adds the position of a schema to it, and to each schema that the `$ref`s
   * in it lead to. `pending` grows while it is walked. A schema whose kinds
   * do not change has given them on already.
   */
  #reach({ pointer, position, schema }: Root): void {
    this.#add(pointer, position)

    const pending: Reached[] = this.#toRefPointers(schema).map(target => ({ pointer: target, position }))

    for (const reached of pending) {
      if (this.#add(reached.pointer, position)) {
        this.#toTargets(reached.pointer).forEach(target => pending.push({ pointer: target, position }))
      }
    }
  }

  /** Adds `position` to the kinds of the schema at `pointer`, and says whether that changed them. */
  #add(pointer: string, position: SchemaPosition): boolean {
    const known = this.#positions.get(pointer)
    const merged = known === undefined ? position : mergePositions(known, position)

    if (known !== undefined && isSamePosition(known, merged)) {
      return false
    }

    this.#positions.set(pointer, merged)

    return true
  }

  /** The pointer of each schema that a `$ref` inside the schema at `pointer` points at. */
  #toTargets(pointer: string): readonly string[] {
    const known = this.#targets.get(pointer)

    if (known !== undefined) {
      return known
    }

    const targets = this.#toRefPointers(toRawRefTarget(this.#document, fromModelKey(pointer)))

    this.#targets.set(pointer, targets)

    return targets
  }

  /** The pointer of each schema that a `$ref` inside `schema` points at, once each. */
  #toRefPointers(schema: unknown): string[] {
    const refs = new Set<string>()

    addSchemaRefTargets(schema, refs)

    return [...new Set([...refs].flatMap($ref => this.#toRefPointer($ref) ?? []))]
  }

  /** The pointer of the schema that `$ref` points at. `undefined` for a `$ref` out of the document, or to a component of another kind. */
  #toRefPointer($ref: string): string | undefined {
    if (!this.#refPointers.has($ref)) {
      const parts = toRefParts({ $ref })

      this.#refPointers.set($ref, canNameSchema(parts) ? toRefPointer(parts) : undefined)
    }

    return this.#refPointers.get($ref)
  }
}
