import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import { type Maybe, nothing, Present } from '@skmtc/core/Nothing'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { SwiftEntityType } from '@/src/createIdentifier.ts'
import { SwiftDefinition } from '@/src/SwiftDefinition.ts'
import type { SwiftIdentifier } from '@/src/SwiftIdentifier.ts'
import { defineAndRegister } from '@/src/register.ts'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'

/** Arguments for `declare` of a {@link SwiftTypeScope}. */
export type SwiftDeclareArgs = {
  /** The kind of the declaration: `createStruct` or `createEnum`. */
  createIdentifier: (name: string) => SwiftIdentifier
  /** What follows the name of the type: a {@link import('@/src/SwiftTypeBody.ts').SwiftTypeBody}. */
  value: GeneratedValue
}

/**
 * The place where an inline schema gets a type of its own.
 *
 * Swift has no struct and no enum that a property can write in place of
 * its type: each has a name and a declaration. A scope gives both. The
 * producer of a schema that needs a type calls `declare` and writes the
 * name that it returns. The producer that holds a part of a schema gives
 * that part the scope of `toChild`, so the name of a type says where it
 * is.
 *
 * There are three scopes:
 *
 * - {@link SwiftNestedTypes}: the types are declared inside a parent
 *   type, as a person writes them (`Order.ShipTo`).
 * - {@link SwiftFileTypes}: the types are declared in a file, beside a
 *   declaration that has no braces of its own (a type alias, a function).
 * - {@link SwiftOwnType}: the type is the declaration of a model itself.
 */
export type SwiftTypeScope = {
  /** The scope of a part: a property (its Swift name), the items of an array (`'Item'`). */
  toChild(part: string): SwiftTypeScope
  /** Declares a type under the name of this scope, and returns the name. */
  declare(args: SwiftDeclareArgs): string
}

/** Constructor arguments for {@link SwiftNestedTypes}. */
export type SwiftNestedTypesArgs = {
  context: GenerateContextType
  /** The type name of a text: the name rule of the generator. */
  toTypeName: (text: string) => string
  /** The parts of the name, from the parent type down. */
  parts?: string[]
  /** The declarations of the parent type. A child scope adds to the same list. */
  definitions?: SwiftDefinition[]
}

/**
 * The types that a parent type declares for its inline parts.
 *
 * ```swift
 * public struct Order: Codable {
 *     public var shipTo: ShipTo?
 *     public var lines: [LinesItem]
 *
 *     public struct ShipTo: Codable { … }
 *
 *     public struct LinesItem: Codable { … }
 * }
 * ```
 *
 * The parent makes one scope and gives a child of it to each property. It
 * puts each of the `definitions` among its members, after it has built its
 * properties: `...nestedTypes.definitions`.
 * A nested name is read inside the parent with no prefix, and outside it
 * as `Order.ShipTo`. It cannot meet the name of a type of the module.
 */
export class SwiftNestedTypes implements SwiftTypeScope {
  context: GenerateContextType
  toTypeName: (text: string) => string
  parts: string[]
  definitions: SwiftDefinition[]

  constructor({ context, toTypeName, parts = [], definitions = [] }: SwiftNestedTypesArgs) {
    this.context = context
    this.toTypeName = toTypeName
    this.parts = parts
    this.definitions = definitions
  }

  toChild(part: string): SwiftNestedTypes {
    return new SwiftNestedTypes({
      context: this.context,
      toTypeName: this.toTypeName,
      parts: [...this.parts, part],
      definitions: this.definitions
    })
  }

  declare({ createIdentifier, value }: SwiftDeclareArgs): string {
    const identifier = createIdentifier(this.toTypeName(this.parts.join(' ')))

    this.definitions.push(
      new SwiftDefinition({ context: this.context, identifier, value, description: nothing })
    )

    return identifier.name
  }
}

/** Constructor arguments for {@link SwiftOwnType}. */
export type SwiftOwnTypeArgs = {
  context: GenerateContextType
  /** The file of the declaration. */
  destinationPath: WorkspacePath
  /** The type name of a text: the name rule of the generator. */
  toTypeName: (text: string) => string
  /** The name of the declaration. */
  name: string
}

/**
 * The scope of the schema that a declaration is made from: a model.
 *
 * A model generator gives it to its router with the schema of the model.
 * A schema that needs a type of its own (an object with properties, a
 * string with an `enum`) calls `declare`, and the model is that type: the
 * scope keeps the `value` and the `kind`, and declares nothing. Any other
 * schema does not call it, and the model is a type alias of the type that
 * the router gave.
 *
 * ```ts
 * const own = new SwiftOwnType({ context, destinationPath, toTypeName, name })
 * const type = toType({ schema, scope: own, … })
 *
 * this.value = own.value.valueOr(type)
 * this.declareAs(own.kind)
 * ```
 *
 * The parts of the schema get a {@link SwiftFileTypes} named after the
 * model: the items of `typealias Pets = [PetsItem]`.
 */
export class SwiftOwnType implements SwiftTypeScope {
  name: string
  parts: SwiftFileTypes
  kind: SwiftEntityType = 'typealias'
  /** What the schema declared, or `nothing` for a schema that needs no type of its own. */
  value: Maybe<GeneratedValue> = nothing

  constructor({ context, destinationPath, toTypeName, name }: SwiftOwnTypeArgs) {
    this.name = name
    this.parts = new SwiftFileTypes({ context, destinationPath, toTypeName, parts: [name] })
  }

  toChild(part: string): SwiftFileTypes {
    return this.parts.toChild(part)
  }

  declare({ createIdentifier, value }: SwiftDeclareArgs): string {
    this.kind = createIdentifier(this.name).type
    this.value = new Present(value)

    return this.name
  }
}

/** Constructor arguments for {@link SwiftFileTypes}. */
export type SwiftFileTypesArgs = {
  context: GenerateContextType
  /** The file that gets the declarations. */
  destinationPath: WorkspacePath
  /** The type name of a text: the name rule of the generator. */
  toTypeName: (text: string) => string
  /** The parts of the name. The first is the name of the declaration that the types belong to. */
  parts: string[]
}

/**
 * The types that a file declares for the inline parts of a declaration
 * with no braces of its own: a type alias, the parameters and the result
 * of a function.
 *
 * ```swift
 * public typealias Pets = [PetsItem]
 *
 * public struct PetsItem: Codable { … }
 * ```
 *
 * Each name starts with the name of the declaration, so two declarations
 * of a module do not give one name. The Swift compiler reports a name
 * that a module declares twice.
 */
export class SwiftFileTypes implements SwiftTypeScope {
  context: GenerateContextType
  destinationPath: WorkspacePath
  toTypeName: (text: string) => string
  parts: string[]

  constructor({ context, destinationPath, toTypeName, parts }: SwiftFileTypesArgs) {
    this.context = context
    this.destinationPath = destinationPath
    this.toTypeName = toTypeName
    this.parts = parts
  }

  toChild(part: string): SwiftFileTypes {
    return new SwiftFileTypes({
      context: this.context,
      destinationPath: this.destinationPath,
      toTypeName: this.toTypeName,
      parts: [...this.parts, part]
    })
  }

  declare({ createIdentifier, value }: SwiftDeclareArgs): string {
    const identifier = createIdentifier(this.toTypeName(this.parts.join(' ')))

    defineAndRegister(this.context, {
      identifier,
      value,
      destinationPath: this.destinationPath
    })

    return identifier.name
  }
}
