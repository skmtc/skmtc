import type { GenerateContextType, Stringable } from '@skmtc/core'
import { type Maybe, Nothing } from '@skmtc/core/Nothing'
import { register } from './register.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/**
 * Kotlin's annotation use-site targets — the `field:` in
 * `@field:JsonAnySetter`. Grammar-level, so the set is closed and owned
 * here; WHICH target a generator picks is its policy.
 */
export type KtAnnotationTarget =
  | 'field'
  | 'get'
  | 'set'
  | 'param'
  | 'property'
  | 'receiver'
  | 'setparam'
  | 'delegate'
  | 'file'
  | 'all'

/**
 * Constructor arguments for {@link KtAnnotation}.
 */
export type KtAnnotationArgs = {
  context: GenerateContextType
  name: string
  /** Pre-quoted argument list rendered inside `(…)`; omitted → bare `@Name`. */
  args?: Stringable[]
  /**
   * Use-site target rendered as `@<target>:<Name>` — needed when the
   * declaration site is ambiguous (a constructor `val` is parameter,
   * property, field, and getter at once). The imported symbol is still
   * `name` alone; the target is render-only grammar.
   */
  target: Maybe<KtAnnotationTarget>
  /**
   * Dotted package the annotation class lives in — self-registers
   * `import <packageName>.<name>` into `destinationPath`. `nothing` for
   * default-scope annotations (`@Deprecated`, `@Suppress` — `kotlin.*`
   * needs no import): the annotation then only renders.
   */
  packageName: Maybe<string>
  /**
   * The file the annotation renders into — where its import registers.
   * Always explicit, like every snippet: the parent knows its target
   * file, so every combination of these args is valid.
   */
  destinationPath: WorkspacePath
}

/**
 * Renders a Kotlin annotation: `@Serializable`, `@SerialName("user_id")`.
 *
 * A registering LEAF entity (the `TsHeritage` precedent): given a
 * `packageName` it registers its own class's import into
 * `destinationPath`, so the annotation and its import are one statement
 * that cannot drift apart. It registers unconditionally — a same-package
 * annotation's import is dropped centrally by `KtFile`'s render-time
 * suppression, so callers need no such check. Container renderers
 * ({@link KtAnnotations}, `KtParameterList`, `KtFunctionSignature`) stay
 * pure and just interpolate.
 *
 * NOT a `KtSnippet` subclass: `KtDefinition` imports {@link toKtAnnotations}
 * from this module, so extending `KtSnippet` would close a load-time module
 * cycle (`KtSnippet → KtLang → KtDefinition → KtAnnotation → KtSnippet`).
 * It calls this package's {@link register} function directly instead — the
 * same write path `KtSnippet.register` delegates to.
 *
 * Generic grammar only — args are {@link Stringable} and pre-quoted by the
 * caller. WHICH annotation to emit is generator policy (the serialization
 * seam lives in `gen-kotlin`); this package only renders what it is handed.
 */
export class KtAnnotation {
  name: string
  args: Stringable[]
  /** The use-site target, with its colon: `field:`. */
  target: Maybe<KtUseSite>

  constructor({ context, name, args = [], target, packageName, destinationPath }: KtAnnotationArgs) {
    this.name = name
    this.args = args
    this.target = target.map(site => new KtUseSite(site))

    if (!Nothing.is(packageName)) {
      register(context, {
        imports: { [packageName.inner]: [name] },
        destinationPath
      })
    }
  }

  toString(): string {
    const head = `@${this.target}${this.name}`

    return this.args.length ? `${head}(${this.args.join(', ')})` : head
  }
}

/** The use-site target of an annotation, before its name: `field:`. */
class KtUseSite {
  target: KtAnnotationTarget

  constructor(target: KtAnnotationTarget) {
    this.target = target
  }

  toString(): string {
    return `${this.target}:`
  }
}

/**
 * The protocol by which a Definition's VALUE supplies class-level
 * annotations to {@link import('./KtDefinition.ts').KtDefinition}.
 *
 * `Lang.toDefinition`'s neutral signature has no annotations slot, so
 * annotations ride on the value: a generator's projection sets an
 * `annotations` field, and `KtDefinition.toString()` collects it via
 * {@link toKtAnnotations} and renders the annotations above the
 * declaration head.
 */
export type KtAnnotated = {
  annotations: KtAnnotation[]
}

const isKtAnnotated = (value: unknown): value is KtAnnotated => {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  if (!('annotations' in value)) {
    return false
  }

  return (
    Array.isArray(value.annotations) &&
    value.annotations.every(item => item instanceof KtAnnotation)
  )
}

/**
 * A class-level annotation block — zero or more {@link KtAnnotation}s,
 * rendered one per line above a declaration head. Empty renders the empty
 * string, so it interpolates unconditionally
 * (`${annotations}${head}${value}`).
 */
export class KtAnnotations {
  annotations: KtAnnotation[]

  constructor(annotations: KtAnnotation[] = []) {
    this.annotations = annotations
  }

  toString(): string {
    return this.annotations.map(annotation => `${annotation}\n`).join('')
  }
}

/**
 * Collect a value's {@link KtAnnotated} protocol field into a
 * {@link KtAnnotations} block — empty when the value carries none, so the
 * caller renders it without a guard.
 */
export const toKtAnnotations = (value: unknown): KtAnnotations => {
  return new KtAnnotations(isKtAnnotated(value) ? value.annotations : [])
}
