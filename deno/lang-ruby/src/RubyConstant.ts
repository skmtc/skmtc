import { RubyList } from '@/src/RubyList.ts'
import { RubyNamespace } from '@/src/RubyNamespace.ts'

/**
 * A constant of Ruby itself, or of a library, read from the top:
 * `::Data`, `::Time`, `::File`.
 *
 * Generated code is inside the module of the project, where a model can
 * have the name of such a constant. Ruby reads a name with no `::` from
 * the module first, and would find the model. The leading `::` starts at
 * the top, so every producer that names a core constant writes it with
 * this class.
 */
export class RubyTopConstant {
  name: string

  constructor(name: string) {
    this.name = name
  }

  toString(): string {
    return `::${this.name}`
  }
}

/** Constructor arguments for {@link RubyConstantRef}. */
export type RubyConstantRefArgs = {
  /** The constant: `Pet`. */
  name: string
  /** The file that declares the constant. */
  path: string
  /** The file of the code that reads it. */
  from: string
}

/**
 * A constant of the project, as the code of another file reads it: `Pet`
 * from a file of the same folder, and `Models::Pet` from a file of
 * another one.
 *
 * Ruby looks for the first name in the modules around the code, from the
 * inside out. Every file is in the root module, so the modules of the
 * folder below the root are enough to find the constant.
 */
export class RubyConstantRef {
  modules: RubyList<RubyModulePrefix>
  name: string

  constructor({ name, path, from }: RubyConstantRefArgs) {
    const namespace = new RubyNamespace(path)

    this.name = name

    this.modules = new RubyList(
      namespace.folder === new RubyNamespace(from).folder
        ? []
        : namespace.names.map(module => new RubyModulePrefix(module)),
      { separator: '' }
    )
  }

  toString(): string {
    return `${this.modules}${this.name}`
  }
}

/** A module in front of a constant that it holds: `Models::`. */
class RubyModulePrefix {
  name: string

  constructor(name: string) {
    this.name = name
  }

  toString(): string {
    return `${this.name}::`
  }
}

/** Constructor arguments for {@link RubyNestedConstant}. */
export type RubyNestedConstantArgs = {
  /** The class or the module that holds the constant. */
  owner: { toString(): string }
  name: string
}

/** A constant that a class or a module holds, read through it: `Order::Gift`. */
export class RubyNestedConstant {
  owner: { toString(): string }
  name: string

  constructor({ owner, name }: RubyNestedConstantArgs) {
    this.owner = owner
    this.name = name
  }

  toString(): string {
    return `${this.owner}::${this.name}`
  }
}
