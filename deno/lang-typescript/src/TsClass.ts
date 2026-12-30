import type { Stringable } from '@skmtc/core'
import { Group } from '@skmtc/core/Group'
import { List } from '@skmtc/core/List'
import { type Maybe, nothing } from '@skmtc/core/Nothing'
import type { TsHeritage } from './TsHeritage.ts'
import { TsTypeAnnotation } from './TsTypeAnnotation.ts'
import { withDescription } from './withDescription.ts'

/**
 * Member accessibility — the leading `public` / `private` / `protected`
 * keyword. `nothing` is the default (public, no keyword). The `#`-private form is
 * spelled in the member `name` itself (`'#encoder'`), so it needs no entry
 * here.
 */
export type TsAccessibility = 'public' | 'private' | 'protected'

/** The keywords before a member's name, with a space after each: `protected static `. */
type TsMemberModifiers = Group<string>

/** Constructor arguments for {@link TsInitializer}. */
type TsInitializerArgs = {
  /** The value. */
  value: Stringable
}

/** The value that a property starts with: ` = 600000`. */
class TsInitializer {
  value: Stringable

  constructor({ value }: TsInitializerArgs) {
    this.value = value
  }

  toString(): string {
    return ` = ${this.value}`
  }
}

/**
 * Constructor arguments for {@link TsProperty}.
 */
export type TsClassPropertyArgs = {
  name: string
  /** The property's type annotation (`: <type>`). Any `Stringable`, or `nothing`. */
  type: Maybe<Stringable>
  /** The initializer (`= <value>`). Any `Stringable`, or `nothing`. */
  value: Maybe<Stringable>
  /** Renders the optional marker (`name?`). */
  optional?: boolean
  readonly?: boolean
  static?: boolean
  accessibility: Maybe<TsAccessibility>
  /** JSDoc rendered above the property. */
  description: Maybe<string>
}

/**
 * One class property/field — renders
 * `[jsdoc][access ][static ][readonly ]name[?][: type][ = value];`. A pure
 * {@link Stringable}; {@link TsClass} owns its placement.
 */
export class TsProperty {
  name: string
  modifiers: Maybe<TsMemberModifiers>
  type: Maybe<TsTypeAnnotation>
  value: Maybe<TsInitializer>
  isOptional: boolean
  description: Maybe<string>

  constructor(args: TsClassPropertyArgs) {
    this.name = args.name
    this.modifiers = Group.from(
      new List<string>(
        [
          args.accessibility,
          args.static ? 'static' : nothing,
          args.readonly ? 'readonly' : nothing
        ],
        ' '
      ),
      '',
      ' '
    )
    this.type = args.type.map(type => new TsTypeAnnotation({ type }))
    this.value = args.value.map(value => new TsInitializer({ value }))
    this.isOptional = args.optional ?? false
    this.description = args.description
  }

  toString(): string {
    const optional = this.isOptional ? '?' : ''

    return withDescription(`${this.modifiers}${this.name}${optional}${this.type}${this.value};`, {
      description: this.description
    })
  }
}

/**
 * Constructor arguments for {@link TsMethod}.
 */
export type TsMethodArgs = {
  name: string
  /** Parameters, each already rendered (`'model: string'`, `'options?: RequestOptions'`). */
  parameters?: (Stringable | Maybe<Stringable>)[]
  /** The return-type annotation (`: <returnType>`). */
  returnType: Maybe<Stringable>
  /** The method body — statements without the braces. */
  body: Maybe<Stringable>
  /** JSDoc rendered above the method. */
  description: Maybe<string>
  async?: boolean
  static?: boolean
  accessibility: Maybe<TsAccessibility>
}

/**
 * One class method — renders
 * `[jsdoc][access ][static ][async ]name(params)[: returnType] { body }`.
 */
export class TsMethod {
  name: string
  modifiers: Maybe<TsMemberModifiers>
  parameters: List
  returnType: Maybe<TsTypeAnnotation>
  body: Maybe<Stringable>
  description: Maybe<string>

  constructor(args: TsMethodArgs) {
    this.name = args.name
    this.modifiers = Group.from(
      new List<string>(
        [
          args.accessibility,
          args.static ? 'static' : nothing,
          args.async ? 'async' : nothing
        ],
        ' '
      ),
      '',
      ' '
    )
    this.parameters = new List(args.parameters ?? [])
    this.returnType = args.returnType.map(type => new TsTypeAnnotation({ type }))
    this.body = args.body
    this.description = args.description
  }

  toString(): string {
    return withDescription(
      `${this.modifiers}${this.name}(${this.parameters})${this.returnType} {${this.body}}`,
      { description: this.description }
    )
  }
}

/**
 * Constructor arguments for {@link TsConstructor}.
 */
export type TsConstructorArgs = {
  parameters?: (Stringable | Maybe<Stringable>)[]
  body: Maybe<Stringable>
  description: Maybe<string>
  accessibility: Maybe<TsAccessibility>
}

/**
 * The single class constructor — renders
 * `[jsdoc][access ]constructor(params) { body }`. A method without a name or
 * return type.
 */
export class TsConstructor {
  modifiers: Maybe<TsMemberModifiers>
  parameters: List
  body: Maybe<Stringable>
  description: Maybe<string>

  constructor(args: TsConstructorArgs) {
    this.modifiers = Group.from(new List<string>([args.accessibility]), '', ' ')
    this.parameters = new List(args.parameters ?? [])
    this.body = args.body
    this.description = args.description
  }

  toString(): string {
    return withDescription(`${this.modifiers}constructor(${this.parameters}) {${this.body}}`, {
      description: this.description
    })
  }
}

/**
 * Constructor arguments for {@link TsClass}.
 */
export type TsClassArgs = {
  /** The heritage — a {@link TsHeritage} entity composing the `extends` /
   *  `implements` clauses (which each own their rendering and imports). */
  heritage: Maybe<TsHeritage>
  /** The single constructor. Named `classConstructor` (not `constructor`) so it
   *  can't collide with `Object.prototype.constructor` when read off the args. */
  classConstructor: Maybe<TsConstructor>
}

/**
 * TypeScript's structured class *value* — what a `class`-kind
 * {@link import('./TsDefinition.ts').TsDefinition} wraps (`export class Name
 * <value>`). It is to a class declaration what {@link TsFile} is to a file: a
 * container of self-rendering members ({@link TsProperty} / {@link TsConstructor}
 * / {@link TsMethod}) that it dedups (by member name, first-write-wins — the
 * {@link TsFile} policy) and arranges (properties → constructor → methods,
 * newline-joined, no indentation).
 *
 * A pure {@link Stringable}: it owns the class *structure* only. **Imports are
 * not its concern** — {@link TsFile} is the import authority (storage, dedup,
 * merge). The heritage is a {@link TsHeritage} entity composing the `extends` /
 * `implements` clauses, which each own their rendering and register the import
 * of the symbol they name; the members' imports are registered by the generator
 * through the normal `register` flow. So `TsClass` carries no `context` and
 * never registers; `toString()` is a pure render of the accumulated members.
 */
export class TsClass {
  heritage: Maybe<TsHeritage>

  /** Properties keyed by name; first write for a name wins. */
  properties: Map<string, TsProperty> = new Map()
  /** The items of the property block of the body: {@link properties}, in order. */
  #propertyItems: TsProperty[] = []
  /** The single constructor, supplied at construction. */
  classConstructor: Maybe<TsConstructor>
  /** Methods keyed by name; first write for a name wins. */
  methods: Map<string, TsMethod> = new Map()
  /** The items of the method block of the body: {@link methods}, in order. */
  #methodItems: TsMethod[] = []
  /** What the braces hold. A block with no member is nothing, so the body leaves it out. */
  body: List<List<TsProperty> | TsConstructor | List<TsMethod>>

  constructor(args: TsClassArgs) {
    this.heritage = args.heritage
    this.classConstructor = args.classConstructor

    // Properties render as one flush block (no blank line between sub-resource
    // fields); the constructor and each method are blank-line-separated. That
    // separation is NOT formatting the consumer's formatter can restore —
    // Prettier preserves but never *inserts* blank lines between class members
    // — so it's emitted here (verified end-to-end: dropping it left methods
    // flush, the only diff from byte-exact openai-node; see note 42). A method
    // body's *internal* whitespace stays the formatter's job (`{return x;}`
    // renders inline). An empty class renders `{\n\n}`.
    //
    // A `List` reads its items when it renders, so it has the members added later.
    this.body = new List<List<TsProperty> | TsConstructor | List<TsMethod>>(
      [new List(this.#propertyItems, '\n'), this.classConstructor, new List(this.#methodItems, '\n\n')],
      '\n\n'
    )
  }

  /** Add a property; a no-op if one of the same name is already present. */
  addProperty(property: TsProperty): void {
    if (!this.properties.has(property.name)) {
      this.properties.set(property.name, property)
      this.#propertyItems.push(property)
    }
  }

  /** Add a method; a no-op if one of the same name is already present. */
  addMethod(method: TsMethod): void {
    if (!this.methods.has(method.name)) {
      this.methods.set(method.name, method)
      this.#methodItems.push(method)
    }
  }

  toString(): string {
    // `this.heritage` renders the `extends … implements …` clause (with its
    // trailing space); a missing one contributes nothing.
    return `${this.heritage}{\n${this.body}\n}`
  }
}
