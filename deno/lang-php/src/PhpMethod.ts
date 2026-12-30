import { List } from '@skmtc/core/List'
import { type Maybe, Present } from '@skmtc/core/Nothing'
import { PhpCommaLines } from '@/src/PhpCommaLines.ts'
import type { Stringable } from '@skmtc/core/Stringable'
import { PhpDocBlock, type PhpDocTag } from '@/src/PhpDocBlock.ts'
import { PhpFunctionValue } from '@/src/PhpFunctionValue.ts'
import { PhpIndented } from '@/src/PhpIndented.ts'

/** The words before a declaration, with a space after the last: `public static `. */
class PhpModifiers {
  words: List<string>

  constructor(words: string[]) {
    this.words = new List(words, ' ')
  }

  toString(): string {
    return this.words.isNothing() ? '' : `${this.words} `
  }
}

/** The default of a parameter that the caller can leave out: ` = null`, ` = []`. */
class PhpDefault {
  value: Stringable

  constructor(value: Stringable) {
    this.value = value
  }

  toString(): string {
    return ` = ${this.value}`
  }
}

/** Constructor arguments for {@link PhpParameter}. */
export type PhpParameterArgs = {
  /** The name, with no `$`. */
  name: string
  type: Stringable
  /**
   * The words that make a parameter of a constructor a property of the
   * class: `['public']`. A parameter of any other method has none.
   */
  modifiers?: string[]
  /** Whether the caller can leave the parameter out. It then has the default `null`. */
  optional?: boolean
  /**
   * A default that is not `null`, as PHP code: `[]`. With `nothing` there is none. A parameter that
   * is `optional` does not read it.
   */
  defaultValue: Maybe<Stringable>
  /** The text of the doc comment above the parameter, or `nothing` for none. */
  description: Maybe<Stringable>
  /** The tags of the doc comment above the parameter: `@var list<Pet>`. */
  tags?: (PhpDocTag | Maybe<PhpDocTag>)[]
}

/**
 * One parameter of a method: `array $data`, or a property that a
 * constructor declares (`public ?string $note = null`), with its doc
 * comment above it.
 *
 * ```php
 * /**
 *  * @var list<OrderItem>
 *  *\/
 * public array $items
 * ```
 */
export class PhpParameter {
  name: string
  type: Stringable
  modifiers: PhpModifiers
  /** `nothing` for a parameter that the caller must give. */
  defaultValue: Maybe<PhpDefault>
  doc: PhpDocBlock

  constructor(
    { name, type, modifiers = [], optional = false, defaultValue, description, tags }:
      PhpParameterArgs,
  ) {
    this.name = name
    this.type = type
    this.modifiers = new PhpModifiers(modifiers)

    this.defaultValue = (optional ? new Present('null') : defaultValue)
      .map((value) => new PhpDefault(value))

    this.doc = new PhpDocBlock({ description, tags })
  }

  toString(): string {
    return `${this.doc}${this.modifiers}${this.type} $${this.name}${this.defaultValue}`
  }
}

/** Constructor arguments for {@link PhpMethod}. */
export type PhpMethodArgs = {
  name: string
  /** The words before `function`: `['public', 'static']`. */
  modifiers: string[]
  parameters: (Stringable | Maybe<Stringable>)[]
  returnType: Stringable
  statements: (Stringable | Maybe<Stringable>)[]
  /** The text of the doc comment above the method, or `nothing` for none. */
  description: Maybe<Stringable>
  /** The tags of the doc comment above the method. */
  tags?: (PhpDocTag | Maybe<PhpDocTag>)[]
}

/**
 * A method of a class or of an enum, with its doc comment above it.
 *
 * ```php
 * /**
 *  * @param array<string, mixed> $data
 *  *\/
 * public static function fromArray(array $data): self
 * {
 *     return new self(…);
 * }
 * ```
 */
export class PhpMethod {
  name: string
  modifiers: PhpModifiers
  value: PhpFunctionValue
  doc: PhpDocBlock

  constructor(
    { name, modifiers, parameters, returnType, statements, description, tags }: PhpMethodArgs,
  ) {
    this.name = name
    this.modifiers = new PhpModifiers(modifiers)
    this.value = new PhpFunctionValue({ parameters, returnType, statements })
    this.doc = new PhpDocBlock({ description, tags })
  }

  toString(): string {
    return `${this.doc}${this.modifiers}function ${this.name}${this.value}`
  }
}

/** Constructor arguments for {@link PhpConstructor}. */
export type PhpConstructorArgs = {
  /** The parameters, one on each line. Give at least one. */
  parameters: (Stringable | Maybe<Stringable>)[]
  statements?: (Stringable | Maybe<Stringable>)[]
}

/**
 * The constructor of a class, with one parameter on each line. A parameter
 * with a modifier ({@link PhpParameter}) is a property of the class too:
 * PHP calls this constructor property promotion.
 *
 * ```php
 * public function __construct(
 *     public string $id,
 *     public ?string $note = null,
 * ) {
 * }
 * ```
 *
 * PHP wants each parameter that has a default after each one that has
 * none. Give the parameters in that order.
 */
export class PhpConstructor {
  parameters: PhpCommaLines
  statements: List

  constructor({ parameters, statements = [] }: PhpConstructorArgs) {
    this.parameters = new PhpCommaLines(parameters)
    this.statements = new List(statements, '\n')
  }

  toString(): string {
    const body = this.statements.isNothing() ? '' : `${new PhpIndented(this.statements)}
`

    return `public function __construct(
${new PhpIndented(this.parameters)}
) {
${body}}`
  }
}
