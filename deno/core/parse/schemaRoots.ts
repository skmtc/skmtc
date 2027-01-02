import { isRef, toRawRefTarget, toRefParts, toRefPointer } from '@/helpers/refFns.ts'
import { isTextMediaType } from '@/oas/mediaType/textMediaType.ts'
import { isPlainObject } from '@/parse/isPlainObject.ts'
import { escapeSegment } from '@/types/JsonPointer.ts'
import { methodValues } from '@/types/Method.ts'

/** The side of an operation that a schema is on. A parameter is on the request side, and a response header on the response side. */
export type SchemaSide = 'request' | 'response'

/**
 * A position of an operation that holds a schema: the `schema` of a media
 * type of a request body or of a response, and the `schema` or `content` of
 * a parameter or of a response header.
 */
export type SchemaRoot = {
  /** The pointer that the parser reads the schema at. */
  pointer: string
  /** The schema as the document has it. */
  schema: Record<string, unknown>
  side: SchemaSide
  /** True when a value at the position can only be text: a body with a media type of text, or the `schema` of a parameter or of a header. */
  isText: boolean
  /**
   * The pointer of the schema in the document. It is `pointer`, but for the
   * schema of a media type that is a `$ref` (OpenAPI 3.2): the document has
   * that schema in `components.mediaTypes`, and the parser reads it at
   * `pointer`. So one `source` can have a root for each side.
   */
  source: string
}

/** A value of the document and its pointer. */
type Placed = { pointer: string; value: unknown }

/** A body, a response, a parameter or a header as the document has it, and its pointer. */
type Holder = { pointer: string; value: Record<string, unknown> }

/** The keys of a media type that hold a schema. `itemSchema` is OpenAPI 3.2. */
const MEDIA_TYPE_SCHEMAS = ['schema', 'itemSchema']

/** The keys of a path item that hold an operation. */
const METHODS: ReadonlySet<string> = new Set(methodValues)

const toChildPointer = (pointer: string, key: string | number): string => `${pointer}/${escapeSegment(String(key))}`

/** Calls `read` with each entry of an object or an array of the document, and the pointer of the entry. */
const readEntries = ({ pointer, value }: Placed, read: (entry: Placed) => void): void => {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => read({ pointer: toChildPointer(pointer, index), value: entry }))
  } else if (isPlainObject(value)) {
    Object.entries(value).forEach(([key, entry]) => read({ pointer: toChildPointer(pointer, key), value: entry }))
  }
}

/** One walk of the operations of a document, which gives each {@link SchemaRoot} to `onRoot`. */
class SchemaRootWalk {
  #document: unknown
  #onRoot: (root: SchemaRoot) => void
  /** Each `$ref` to a body, a response, a parameter or a header that was followed, by its side. */
  #read: Set<string> = new Set()
  #onUse: ((pointer: string) => void) | undefined

  constructor(document: unknown, onRoot: (root: SchemaRoot) => void, onUse?: (pointer: string) => void) {
    this.#document = document
    this.#onRoot = onRoot
    this.#onUse = onUse
  }

  run(): void {
    const paths = isPlainObject(this.#document) ? this.#document.paths : undefined

    readEntries({ pointer: '#/paths', value: paths }, pathItem => this.#readPathItem(pathItem))
  }

  #readPathItem({ pointer, value }: Placed): void {
    if (!isPlainObject(value)) {
      return
    }

    this.#readParameters({ pointer: toChildPointer(pointer, 'parameters'), value: value.parameters })

    // In the order of the document, so the first position of a schema is the first one written.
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
  #readSchemaHolder(placed: Placed, side: SchemaSide): void {
    const holder = this.#toHolder(placed, side)

    if (holder === undefined) {
      return
    }

    const { schema } = holder.value

    if (isPlainObject(schema)) {
      const pointer = toChildPointer(holder.pointer, 'schema')

      this.#onRoot({ pointer, schema, side, isText: true, source: pointer })
    }

    this.#readContent(holder, side)
  }

  /** Reads the `content` of a body, a response, a parameter or a header: each media type decides for its own schema. */
  #readContent({ pointer, value }: Holder, side: SchemaSide): void {
    const { content } = value

    if (!isPlainObject(content)) {
      return
    }

    Object.entries(content).forEach(([mediaType, entry]) => {
      // OpenAPI 3.2: a `$ref` to `components.mediaTypes`. The parser reads the media type that it names at the position of the entry.
      const parts = isRef(entry) ? toRefParts({ $ref: entry.$ref }) : undefined
      const item = parts === undefined ? entry : toRawRefTarget(this.#document, parts)

      if (!isPlainObject(item)) {
        return
      }

      if (parts !== undefined) {
        this.#onUse?.(toRefPointer(parts))
      }

      const isText = isTextMediaType(mediaType)
      const mediaTypePointer = toChildPointer(toChildPointer(pointer, 'content'), mediaType)
      const sourcePointer = parts === undefined ? mediaTypePointer : toRefPointer(parts)

      MEDIA_TYPE_SCHEMAS.forEach(key => {
        const schema = item[key]

        if (isPlainObject(schema)) {
          this.#onRoot({
            pointer: toChildPointer(mediaTypePointer, key),
            schema,
            side,
            isText,
            source: toChildPointer(sourcePointer, key)
          })
        }
      })
    })
  }

  /**
   * The object that `value` is, or that its `$ref`s lead to, with its
   * pointer. `undefined` when there is none, or when a `$ref` leads to one
   * that was read for `side` already, which also ends a loop of `$ref`s.
   */
  #toHolder({ pointer, value }: Placed, side: SchemaSide): Holder | undefined {
    if (!isPlainObject(value)) {
      return undefined
    }

    if (!isRef(value)) {
      return { pointer, value }
    }

    // Many operations share a parameter or a response: the `$ref` decides, before its pointer is built.
    const key = `${side} ${value.$ref}`

    if (this.#read.has(key)) {
      return undefined
    }

    this.#read.add(key)

    const parts = toRefParts({ $ref: value.$ref })

    this.#onUse?.(toRefPointer(parts))

    return this.#toHolder({ pointer: toRefPointer(parts), value: toRawRefTarget(this.#document, parts) }, side)
  }
}

/**
 * Gives each {@link SchemaRoot} of a document to `onRoot`, in the order of
 * the document. It reads the operations under `paths` only: a webhook and a
 * callback have no side. A body, a response, a parameter or a header that is
 * a `$ref` is read once for each side, at the pointer of what the `$ref`
 * names. `onUse` gets the pointer of each body, response, parameter,
 * header and media type that an operation refers to.
 */
export const readSchemaRoots = (document: unknown, onRoot: (root: SchemaRoot) => void, onUse?: (pointer: string) => void): void => {
  new SchemaRootWalk(document, onRoot, onUse).run()
}
