import type { GenerateContextType } from '@/context/generateTypes.ts'
import { ModelSubject, type PlannedSubject } from '@/context/Subject.ts'
import type { DeclaredProjection } from '@/dsl/DeclaredProjection.ts'
import type { GeneratorEntry } from '@/types/GeneratorType.ts'
import { fromModelKey } from '@/helpers/refFns.ts'
import type { ToWorkspacePath, WorkspacePath } from '@/types/WorkspacePath.ts'
import { toVariantList } from '@/helpers/toVariantList.ts'
import type { Reach } from '@/parse/Reach.ts'

type FilePlanArgs = {
  context: GenerateContextType
  /** Every subject of the run, of each kind. */
  subjects: readonly PlannedSubject[]
  /** The projection classes the entries of the run declared, each one time. */
  projections: readonly DeclaredProjection[]
  reach: Reach
  /** Makes an export path a projection gives into the path of a file of the run. */
  toFilePath: (exportPath: WorkspacePath) => WorkspacePath
  /** What the `toExportPath` of a projection of a generator gets to make its path. */
  toWorkspacePath: (generatorId: string) => ToWorkspacePath
  /** Finds the entry of a projection's generator. Throws when the stack has none. */
  findEntry: (generatorId: string) => GeneratorEntry<unknown>
}

/** What a subject holds: its own files, and the models it names. */
type Held = {
  /** The index of the file each declared projection of its kind maps it to. Two can map it to one file. */
  files: number[]
  /** The keys of the models it names. It holds the files of each, and of what each reaches. */
  models: readonly string[]
}

/** Declared projections whose answers are the same: the plan asks one for all of them. */
type ProjectionGroup = {
  projection: DeclaredProjection
  /** How many declared projections it answers for, itself included. */
  size: number
}

/** The declared projections of one kind. */
type DeclaredOfType = {
  groups: ProjectionGroup[]
  /** For each declared projection, in order: the index of its group in `groups`. */
  groupOf: number[]
}

/**
 * Whether two declared projections of one kind give every subject the same
 * answer. A projection always does with itself, also when it gives a new
 * function each time a static is read.
 */
const haveSameAnswers = (first: DeclaredProjection, second: DeclaredProjection): boolean =>
  first === second ||
  (first.id === second.id && first.toExportPath === second.toExportPath)

/** Whether the projection has no file of its own: it is written in an Index, which no entry lists. */
const isIndexMember = (projection: DeclaredProjection): boolean =>
  projection.type === 'oasOperation' && projection.hasFile === false

/** Groups the declared projections of one kind. The groups keep the order of their first projections. */
const toDeclaredOfType = (projections: DeclaredProjection[]): DeclaredOfType => {
  const asked = projections.filter(
    (projection, index) => projections.findIndex(other => haveSameAnswers(other, projection)) === index
  )
  const groupOf = projections.map(projection => asked.findIndex(other => haveSameAnswers(other, projection)))
  const groups = asked.map((projection, index) => ({
    projection,
    size: groupOf.filter(group => group === index).length
  }))

  return { groups, groupOf }
}

/**
 * Which subjects of a run hold each file, known before the run from what the
 * entries declared. A subject holds a file when it can write to it or read
 * from it:
 *
 * - a declared projection of the subject's kind maps the subject to the file;
 * - the file is one that a declared model projection maps a model to, and
 *   the subject names that model or a model that reaches it.
 *
 * A declared projection with no file of its own is written in an Index, and
 * the plan does not know the file of that Index: only the insert names it.
 * It can be any file of the plan. So each subject of that projection holds
 * every file, until the last of those subjects has run.
 *
 * The plan says nothing of an Index whose members have their own files. The
 * run keeps the file of each Index from its first insert (`#keepToEnd` in
 * `GenerateContext`). That does not replace the hold above: the first
 * insert can come after the plan has the file complete.
 *
 * When the last subject that holds a file has run, the file is complete.
 * {@link finish} gives those files.
 *
 * The plan may hold a file for longer than the run needs it: a reach can
 * have a model no generator gets to. It never knows a file that no declared
 * projection maps a subject to, so such a file is never given by `finish`.
 *
 * Many subjects name one model, so the plan counts in two steps: the
 * subjects left that name a model, and for a file, its own subjects left
 * plus the named models left that reach it. A model's reach is then read
 * one time, not one time for each subject that names the model.
 */
export class FilePlan {
  #context: GenerateContextType
  /** The declared projections with a file, by the kind of subject they take. */
  #projections: Map<DeclaredProjection['type'], DeclaredOfType>
  /** The kinds of subject that a declared projection with no file of its own takes. */
  #memberTypes: Set<DeclaredProjection['type']>
  /** How many subjects of those kinds are left to run. */
  #membersLeft: number
  /** The files that only the subjects in `#membersLeft` hold still. */
  #waiting: WorkspacePath[] = []
  #toFilePath: (exportPath: WorkspacePath) => WorkspacePath
  #toWorkspacePath: (generatorId: string) => ToWorkspacePath
  #findEntry: (generatorId: string) => GeneratorEntry<unknown>
  #paths: WorkspacePath[] = []
  #indexes = new Map<WorkspacePath, number>()
  /** By a file's index: the holds on it by subjects left to run, plus the named models left that reach it. */
  #left: number[] = []
  #held = new Map<PlannedSubject, Held>()
  /** By a model's key: how many subjects that name it are left to run. */
  #namedLeft = new Map<string, number>()
  /** By a named model's key: the indexes of the files of every model it reaches, its own included. */
  #filesBehind = new Map<string, number[]>()
  /** By a model's key: the indexes of the files the declared model projections map it to. */
  #modelFiles = new Map<string, number[]>()

  /**
   * How many times a projection could not say where a subject's file is: a
   * static threw, or the subject's enrichments have variants and no `main`.
   * Each declared projection counts, also one that another is asked for.
   * The run reports such a fault where it happens. The plan leaves the file out.
   */
  unanswered = 0

  constructor({
    context,
    subjects,
    projections,
    reach,
    toFilePath,
    toWorkspacePath,
    findEntry
  }: FilePlanArgs) {
    this.#context = context
    this.#memberTypes = new Set(projections.filter(isIndexMember).map(({ type }) => type))
    this.#membersLeft = subjects.filter(({ type }) => this.#memberTypes.has(type)).length
    this.#projections = new Map(
      [
        ...Map.groupBy(
          projections.filter(projection => !isIndexMember(projection)),
          projection => projection.type
        )
      ].map(([type, ofType]) => [
        type,
        toDeclaredOfType(ofType)
      ])
    )
    this.#toFilePath = toFilePath
    this.#toWorkspacePath = toWorkspacePath
    this.#findEntry = findEntry

    subjects.forEach(subject => {
      // A model names itself, so its own files are among the files behind
      // its key; asking for them here too would answer each projection twice.
      const files = subject.type === 'model' ? [] : this.#toFiles(subject)
      const models = subject.toNamedModels(reach)

      files.forEach(file => {
        this.#left[file] += 1
      })

      models.forEach(key => {
        const namedLeft = this.#namedLeft.get(key) ?? 0

        if (namedLeft === 0) {
          this.#toFilesBehind(key, reach).forEach(file => {
            this.#left[file] += 1
          })
        }

        this.#namedLeft.set(key, namedLeft + 1)
      })

      this.#held.set(subject, { files, models })
    })
  }

  /** Whether the plan knows the file at `path`. */
  has(path: WorkspacePath): boolean {
    return this.#indexes.has(path)
  }

  /** The files that a declared projection or a named model gives `subject`, while it is left to run. */
  filesOf(subject: PlannedSubject): WorkspacePath[] {
    const held = this.#held.get(subject)

    if (held === undefined) {
      return []
    }

    const behind = held.models.flatMap(key => this.#filesBehind.get(key) ?? [])

    return [...new Set([...held.files, ...behind])].map(file => this.#paths[file])
  }

  /**
   * `subject` has run. Gives the files that no subject left to run holds:
   * nothing writes to them or reads from them after this.
   */
  finish(subject: PlannedSubject): WorkspacePath[] {
    const held = this.#held.get(subject)

    if (held === undefined) {
      return []
    }

    this.#held.delete(subject)

    if (this.#memberTypes.has(subject.type)) {
      this.#membersLeft -= 1
    }

    const released = held.models.flatMap(key => {
      const namedLeft = (this.#namedLeft.get(key) ?? 0) - 1

      this.#namedLeft.set(key, namedLeft)

      return namedLeft === 0 ? (this.#filesBehind.get(key) ?? []) : []
    })

    const complete = [...held.files, ...released].flatMap(file => {
      this.#left[file] -= 1

      return this.#left[file] === 0 ? [this.#paths[file]] : []
    })

    this.#waiting.push(...complete)

    return this.#membersLeft === 0 ? this.#waiting.splice(0) : []
  }

  /** The files of every model a named model reaches, read one time for each named model. */
  #toFilesBehind(key: string, reach: Reach): number[] {
    const found = this.#filesBehind.get(key)

    if (found !== undefined) {
      return found
    }

    const reached = [...reach.ofModel(fromModelKey(key))]
    const files = [...new Set(reached.flatMap(model => this.#toModelFiles(model)))]

    this.#filesBehind.set(key, files)

    return files
  }

  /** The files the declared model projections map a model to, read one time for each model. */
  #toModelFiles(key: string): number[] {
    const found = this.#modelFiles.get(key)

    if (found !== undefined) {
      return found
    }

    const files = this.#toFiles(new ModelSubject(fromModelKey(key)))

    this.#modelFiles.set(key, files)

    return files
  }

  /**
   * The files the declared projections of a subject's kind map it to, for
   * each of its variants, in the order of the declared projections. A file is
   * listed one time for each declared projection and variant that maps the
   * subject to it.
   */
  #toFiles(subject: PlannedSubject): number[] {
    const declared = this.#projections.get(subject.type)

    if (declared === undefined) {
      return []
    }

    const filesOfGroup = declared.groups.map(group => this.#toGroupFiles(subject, group))

    return declared.groupOf.flatMap(group => filesOfGroup[group])
  }

  /**
   * The files one group maps a subject to. Each variant is answered on its
   * own, as the run runs each on its own: a variant that throws leaves out its
   * file only.
   */
  #toGroupFiles(subject: PlannedSubject, group: ProjectionGroup): number[] {
    const { projection, size } = group

    return this.#toVariants(subject, group).flatMap(variant => {
      try {
        const exportPath = subject.toExportPath({
          context: this.#context,
          projection,
          entry: this.#findEntry(projection.id),
          toWorkspacePath: this.#toWorkspacePath(projection.id),
          variant
        })

        return exportPath === undefined ? [] : [this.#toIndex(this.#toFilePath(exportPath))]
      } catch {
        this.unanswered += size

        return []
      }
    })
  }

  /** The variants of a subject's enrichments for a group, or none when they have no `main`. */
  #toVariants(subject: PlannedSubject, { projection, size }: ProjectionGroup): string[] {
    try {
      return toVariantList({
        opEnrichments: this.#context.readEnrichment([projection.id, ...subject.enrichmentPath]),
        generatorId: projection.id,
        operationLabel: subject.label
      })
    } catch {
      this.unanswered += size

      return []
    }
  }

  #toIndex(path: WorkspacePath): number {
    const found = this.#indexes.get(path)

    if (found !== undefined) {
      return found
    }

    const index = this.#paths.length

    this.#paths.push(path)
    this.#left.push(0)
    this.#indexes.set(path, index)

    return index
  }
}
