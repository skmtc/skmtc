import { fromModelKey, toRawRefTarget, toRefParts, toRefPointer } from '@/helpers/refFns.ts'
import { readSchemaRoots, type SchemaRoot } from '@/parse/schemaRoots.ts'
import { addSchemaRefTargets, canNameSchema } from '@/parse/toCyclicRefs.ts'
import { toPointersAbove } from '@/types/JsonPointer.ts'

/** The kinds of position, in the operations of a document, that reach a schema. */
export type SchemaPosition = {
  /** A position that can carry bytes reaches it, such as a `multipart/form-data` body. */
  bytes: boolean
  /**
   * The pointer of the first position that reaches it where a value can only
   * be text: the `schema` of a JSON body, or of a parameter. `undefined` when
   * none does.
   */
  text: string | undefined
}

/** A schema that a position reaches through a `$ref`. */
type Reached = { pointer: string; position: SchemaPosition }

/** The kinds of both positions. The first text position is that of `first`, when it has one. */
export const mergePositions = (first: SchemaPosition, second: SchemaPosition): SchemaPosition => ({
  bytes: first.bytes || second.bytes,
  text: first.text ?? second.text
})

const isSamePosition = (first: SchemaPosition, second: SchemaPosition): boolean =>
  first.bytes === second.bytes && first.text === second.text

/**
 * Which kinds of position reach each schema of a document, read from the
 * document as written. References are lazy while the document is parsed, so
 * the parsed values cannot say this in time.
 *
 * A position is a {@link SchemaRoot}. Only the operations under `paths` have
 * positions: a schema that only a webhook or a callback uses has none. A
 * position reaches its own schema, and each schema that a `$ref` inside a
 * reached schema points at.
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

  constructor(document: unknown) {
    this.#document = document

    readSchemaRoots(document, root => this.#reach(root))

    // Only the walk reads these.
    this.#targets = new Map()
    this.#refPointers = new Map()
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

  /**
   * Adds the position of a schema to it, and to each schema that the `$ref`s
   * in it lead to. `pending` grows while it is walked. A schema whose kinds
   * do not change has given them on already.
   */
  #reach({ pointer, schema, isText }: SchemaRoot): void {
    const position: SchemaPosition = { bytes: !isText, text: isText ? pointer : undefined }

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
