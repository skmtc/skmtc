import type { Stringable } from '@skmtc/core'
import { type Maybe, nothing } from '@skmtc/core/Nothing'
import type { KtAnnotation } from './KtAnnotation.ts'
import { KtAssignedValue, KtTypeAnnotation } from './KtClauses.ts'

/** A single parameter of a Kotlin function signature. */
export type KtFunctionParameterArgs = {
  /**
   * The FINAL parameter name — already sanitized by the generator
   * (`sanitizePropertyName(camelCase(wireName))`); may be backticked.
   */
  name: string
  type: Stringable
  /** Whether the type is nullable (`Type?`). */
  nullable?: boolean
  /** The default (` = …`), or `nothing` — e.g. `null` on optional seam params,
   * enabling named-args-only call sites. */
  defaultValue: Maybe<Stringable>
  /** Inline annotations rendered before the name (e.g. `@PathVariable("…")`). */
  annotations?: KtAnnotation[]
}

/**
 * Renders a Kotlin function parameter: `@PathVariable("id") id: String`,
 * `verbose: Boolean?`.
 *
 * Grammar only — WHICH annotations to attach (`@PathVariable`,
 * `@RequestParam`, `@RequestBody`) is generator policy riding
 * {@link import('./KtAnnotation.ts').KtAnnotation}. Distinct from
 * {@link import('./KtParameterList.ts').KtParameterArgs} (primary-constructor
 * parameters, `val` prefix + defaults) — the two are different productions.
 */
export class KtFunctionParameter {
  name: string
  type: Stringable
  nullable: boolean
  /** The default, as a caller gives it: `null`. */
  defaultValue: Maybe<Stringable>
  /** What follows the type: ` = null`. */
  defaultClause: Maybe<KtAssignedValue>
  annotations: KtAnnotation[]

  constructor({
    name,
    type,
    nullable = false,
    defaultValue,
    annotations = []
  }: KtFunctionParameterArgs) {
    this.name = name
    this.type = type
    this.nullable = nullable
    this.defaultValue = defaultValue
    this.defaultClause = defaultValue.map(value => new KtAssignedValue(value))
    this.annotations = annotations
  }

  toString(): string {
    const annotations = this.annotations.map(annotation => `${annotation} `).join('')
    const nullable = this.nullable ? '?' : ''

    return `${annotations}${this.name}: ${this.type}${nullable}${this.defaultClause}`
  }
}

/**
 * A modifier rendered before `fun`. `suspend` is deliberately absent —
 * coroutine handlers are a WebFlux concern this grammar does not cover.
 */
export type KtFunctionModifier = 'override' | 'open' | 'private' | 'internal' | 'protected'

/**
 * Constructor arguments for {@link KtFunctionSignature}.
 */
export type KtFunctionSignatureArgs = {
  /** The FINAL method name — already derived/sanitized by the generator. */
  name: string
  /**
   * Modifiers rendered before `fun`, in the order given — Kotlin's own
   * convention is visibility first (`private override fun`).
   */
  modifiers?: KtFunctionModifier[]
  parameters: KtFunctionParameterArgs[]
  /** `nothing` → no `: T` (Kotlin's implicit `Unit`). */
  returnType: Maybe<Stringable>
  /** Annotations rendered one per line above the signature (e.g. `@GetMapping("…")`). */
  annotations?: KtAnnotation[]
  /** KDoc rendered above the annotations, indented with the signature. */
  description: Maybe<string>
  /**
   * Expression body (` = …`), e.g. a delegation
   * (`service.getUsersId(id, verbose)`). `nothing` → the abstract form.
   * Block bodies are deliberately unsupported.
   */
  body: Maybe<Stringable>
}

/**
 * Renders a Kotlin method signature — the building block of an
 * `interface` or `class` body:
 *
 * ```kotlin
 *     @GetMapping("/users/{id}")
 *     fun getUsersId(@PathVariable("id") id: String, @RequestParam("verbose") verbose: Boolean?): User
 * ```
 *
 * Indented one level (it lives inside a declaration body); parameters on
 * one line (formatting is the consumer's formatter's job). Abstract by
 * default; an expression `body` renders the delegation form (` = …` —
 * block bodies deliberately unsupported). Optional KDoc `description`
 * above the annotations and per-parameter `= default`. `modifiers`
 * renders `override fun` and friends. Grammar only — no `suspend`; the
 * mapping annotations are generator policy.
 */
export class KtFunctionSignature {
  name: string
  modifiers: KtFunctionModifier[]
  parameters: KtFunctionParameter[]
  /** What follows the parameters: `: User`. */
  returnType: Maybe<KtTypeAnnotation>
  annotations: KtAnnotation[]
  /** The KDoc line above the annotations. */
  description: Maybe<KtMethodDoc>
  /** The expression body: ` = service.getUsersId(id)`. */
  body: Maybe<KtAssignedValue>

  constructor({
    name,
    modifiers = [],
    parameters,
    returnType,
    annotations = [],
    description,
    body
  }: KtFunctionSignatureArgs) {
    this.name = name
    this.modifiers = modifiers
    this.parameters = parameters.map(parameter => new KtFunctionParameter(parameter))
    this.returnType = returnType.map(type => new KtTypeAnnotation(type))
    this.annotations = annotations
    this.description = description.map(text => (text === '' ? nothing : new KtMethodDoc(text)))
    this.body = body.map(value => new KtAssignedValue(value))
  }

  toString(): string {
    const annotations = this.annotations.map(annotation => `    ${annotation}\n`).join('')
    const modifiers = this.modifiers.map(modifier => `${modifier} `).join('')
    const parameters = this.parameters.join(', ')

    return `${this.description}${annotations}    ${modifiers}fun ${this.name}(${parameters})${this.returnType}${this.body}`
  }
}

/** The KDoc of a method, on a line of its own, indented with the signature. */
class KtMethodDoc {
  text: string

  constructor(text: string) {
    this.text = text
  }

  toString(): string {
    return `    /** ${this.text} */\n`
  }
}
