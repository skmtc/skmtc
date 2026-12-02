/**
 * In a run with `onArtifact`, pass 1 keeps each operation without its path
 * item, parameters, request body and responses, and lets it go before the
 * file plan is built. It lets each component schema go as soon as it is
 * parsed, and keeps a mark in its place. Each is built again from the input
 * document when the plan or a generator reads it, and let go after the last
 * subject that can read it. Internal: `mod.ts` does not list this file.
 */
import type { OasDocument } from '@/oas/document/Document.ts'
import type { OasOperation } from '@/oas/operation/Operation.ts'
import type { OasSchema } from '@/oas/schema/Schema.ts'
import type { OasRef } from '@/oas/ref/Ref.ts'
import type { RefName } from '@/types/RefName.ts'
import type { Reach } from '@/parse/Reach.ts'
import type { PlannedSubject } from '@/context/Subject.ts'
import { OasOperationSubject, type OperationLoader } from '@/context/Subject.ts'
import { fromModelKey } from '@/helpers/refFns.ts'
import {
  setUnlistedOperations,
  toDocumentSource,
  type DocumentSource,
  type OperationPlace
} from '@/oas/document/documentSource.ts'

type BuiltOnReadArgs = {
  document: OasDocument
  /** The subjects of the run, in the order their steps run. */
  subjects: PlannedSubject[]
  reach: Reach
}

/**
 * The run's operations and component schemas, built when read. `start` and
 * `finish` go round each step, as `FilePlan.finish` does.
 */
export class BuiltOnRead {
  #operations: OperationsOnRead
  #schemas: SchemasOnRead

  private constructor({ document, source, subjects, reach }: BuiltOnReadArgs & { source: DocumentSource }) {
    this.#operations = new OperationsOnRead({ document, source })
    this.#schemas = new SchemasOnRead({ document, source, subjects, reach })

    subjects.forEach(subject => {
      if (subject instanceof OasOperationSubject) {
        subject.buildOnRead(this.#operations)
      }
    })
  }

  /**
   * Lets the operations pass 1 kept go, and replaces the entries it kept for
   * the component schemas of `document` with schemas built on read, or
   * returns `undefined` when its parse context builds nothing again (a run
   * without `onArtifact`). Each operation subject of `subjects` then builds
   * its operation on read. Call it before the file plan is built, so the plan
   * reads built operations and schemas too: pass 1 kept no operation's body.
   * A schema the plan reads is kept while a subject reaches it, or until the
   * first step has run.
   */
  static start({ document, subjects, reach }: BuiltOnReadArgs): BuiltOnRead | undefined {
    const source = toDocumentSource(document)

    return source === undefined ? undefined : new BuiltOnRead({ document, source, subjects, reach })
  }

  /** The file plan is built: from now on an operation is built only in its step. */
  planBuilt(): void {
    this.#operations.planBuilt()
  }

  /**
   * `subject`'s step starts. The first read of its operation in the step
   * builds it, and every generator of the step gets that object.
   */
  start(subject: PlannedSubject): void {
    if (subject instanceof OasOperationSubject) {
      subject.startStep()
    }
  }

  /**
   * Calls `fn` with each operation, in document order. An operation that is
   * not held is built for the call and not kept.
   */
  eachOperation(fn: (operation: OasOperation) => void): void {
    this.#operations.each(fn)
  }

  /** `subject`'s step has run: its operation goes, and each schema no subject left reaches. */
  finish(subject: PlannedSubject): void {
    if (subject instanceof OasOperationSubject) {
      subject.finishStep()
    }

    this.#schemas.finish(subject)
  }
}

type OperationsOnReadArgs = {
  document: OasDocument
  source: DocumentSource
}

/** The key of an operation's place. A method has no space in it. */
const toPlaceKey = ({ path, method }: OperationPlace): string => `${method} ${path}`

/**
 * The operations of a document, built when the file plan or a step reads one. Listing
 * `document.operations` builds every one and keeps it for the rest of the
 * run: a subject's operation is then the listed object.
 */
class OperationsOnRead implements OperationLoader {
  #source: DocumentSource
  /** The place of each operation pass 1 kept, in document order. */
  #places: OperationPlace[]
  /** The operations loaded and not let go yet. */
  #held = new Map<string, OasOperation>()
  /** Every operation, once they are listed. */
  #listed: Map<string, OasOperation> | undefined
  /** While the file plan is built: the operation it read last. */
  #planned: { key: string; operation: OasOperation } | undefined
  #planning = true

  constructor({ document, source }: OperationsOnReadArgs) {
    this.#source = source

    const operations = document.operations

    this.#places = operations.map(({ path, method }) => ({ path, method }))

    // The getter gives the document's own array: emptying it lets the pass 1 operations go.
    operations.splice(0)

    setUnlistedOperations(document, () => this.#list())
  }

  /**
   * The plan reads the projections' statics for one subject after another,
   * so it keeps only the operation it read last.
   */
  toPlanned(place: OperationPlace): OasOperation | undefined {
    if (!this.#planning) {
      return undefined
    }

    const key = toPlaceKey(place)
    const listed = this.#listed?.get(key)

    if (listed !== undefined) {
      return listed
    }

    if (this.#planned?.key !== key) {
      this.#planned = { key, operation: this.#source.toOperation(place) }
    }

    return this.#planned.operation
  }

  planBuilt(): void {
    this.#planning = false
    this.#planned = undefined
  }

  load(place: OperationPlace): OasOperation {
    const key = toPlaceKey(place)
    const found = this.#listed?.get(key) ?? this.#held.get(key)

    if (found !== undefined) {
      return found
    }

    const operation = this.#source.toOperation(place)

    this.#held.set(key, operation)

    return operation
  }

  letGo(place: OperationPlace): void {
    this.#held.delete(toPlaceKey(place))
  }

  /** Each operation, in document order: the one that is listed or held, or one built for the call. */
  each(fn: (operation: OasOperation) => void): void {
    this.#places.forEach(place => {
      const key = toPlaceKey(place)

      fn(this.#listed?.get(key) ?? this.#held.get(key) ?? this.#source.toOperation(place))
    })
  }

  /** Every operation, in document order. One a step holds now is listed as it is. */
  #list(): OasOperation[] {
    const operations = this.#places.map(place => this.load(place))

    this.#listed = new Map(operations.map(operation => [toPlaceKey(operation), operation]))
    this.#held.clear()

    return operations
  }
}

type SchemasOnReadArgs = {
  document: OasDocument
  source: DocumentSource
  subjects: PlannedSubject[]
  reach: Reach
}

/**
 * The component schemas of a document, built when read. `components.schemas`
 * keeps its names in their order, and each entry is built when it is read. A
 * built schema is kept while a subject left to run reaches it, and while the
 * step that read it runs. A read after that builds it again.
 *
 * The count is the plan's two-step count: by a model's key, how many
 * subjects left name it; by a schema's name, how many named models with
 * subjects left reach it.
 */
class SchemasOnRead {
  #source: DocumentSource
  #reach: Reach
  /** The names of the schemas, which are their model keys. */
  #names: Set<string>
  #built = new Map<string, OasSchema | OasRef<'schema'>>()
  /** The schemas built in this step that no subject left reaches. */
  #readInStep = new Set<string>()
  #named = new Map<PlannedSubject, readonly string[]>()
  /** By a model's key: how many subjects that name it are left to run. */
  #namedLeft = new Map<string, number>()
  /** By a schema's name: how many named models with subjects left reach it. */
  #reachedLeft = new Map<string, number>()

  constructor({ document, source, subjects, reach }: SchemasOnReadArgs) {
    this.#source = source
    this.#reach = reach

    const record = document.components?.schemas ?? {}
    const names = document.components?.toSchemasRefNames() ?? []

    this.#names = new Set(names)

    subjects.forEach(subject => {
      const named = subject.toNamedModels(reach)

      named.forEach(key => {
        const namedLeft = this.#namedLeft.get(key) ?? 0

        if (namedLeft === 0) {
          this.#toReached(key).forEach(name => {
            this.#reachedLeft.set(name, (this.#reachedLeft.get(name) ?? 0) + 1)
          })
        }

        this.#namedLeft.set(key, namedLeft + 1)
      })

      this.#named.set(subject, named)
    })

    // Each entry becomes a getter at its own position, so the names keep
    // their order, and what it held goes: the mark, or a schema that is a `$ref`.
    names.forEach(name => {
      Object.defineProperty(record, name, {
        get: () => this.#read(name),
        enumerable: true,
        configurable: true
      })
    })
  }

  finish(subject: PlannedSubject): void {
    const named = this.#named.get(subject) ?? []

    this.#named.delete(subject)

    named.forEach(key => {
      const namedLeft = (this.#namedLeft.get(key) ?? 0) - 1

      this.#namedLeft.set(key, namedLeft)

      if (namedLeft === 0) {
        this.#toReached(key).forEach(name => {
          const reachedLeft = (this.#reachedLeft.get(name) ?? 0) - 1

          this.#reachedLeft.set(name, reachedLeft)

          if (reachedLeft === 0) {
            this.#built.delete(name)
          }
        })
      }
    })

    this.#readInStep.forEach(name => this.#built.delete(name))
    this.#readInStep.clear()
  }

  #read(name: RefName): OasSchema | OasRef<'schema'> {
    const found = this.#built.get(name)

    if (found !== undefined) {
      return found
    }

    const schema = this.#source.toSchema(name)

    this.#built.set(name, schema)

    if ((this.#reachedLeft.get(name) ?? 0) === 0) {
      this.#readInStep.add(name)
    }

    return schema
  }

  /** The names of the schemas a named model reaches, its own included. A model that is no component schema has none. */
  #toReached(key: string): string[] {
    return this.#reach.ofModel(fromModelKey(key)).filter(model => this.#names.has(model))
  }
}
