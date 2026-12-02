import { DefinitionBase } from '@skmtc/core/Definition'
import type { GeneratedValue } from '@skmtc/core/GeneratedValue'
import type { GenerateContextType } from '@skmtc/core/generate'
import type { JavaIdentifier } from '@/src/JavaIdentifier.ts'

/** Constructor arguments for {@link JavaDefinition}. */
export type JavaDefinitionArgs<Value extends GeneratedValue> = {
  context: GenerateContextType
  identifier: JavaIdentifier
  value: Value
}

/**
 * Java's definition: a name, and the value that renders its declaration.
 *
 * ```java
 * /**
 *  * An order.
 *  *\/
 * @JsonIgnoreProperties(ignoreUnknown = true)
 * public record Order(
 *   @JsonProperty("id") String id
 * ) {}
 * ```
 *
 * Java writes the doc comment, the annotations and the return type of a
 * method before the name. So the value renders all of the declaration,
 * the name too: a `JavaRecord`, a `JavaEnum`, a `JavaClass` or a
 * `JavaMethod`, or a projection that renders one. The definition adds
 * nothing.
 */
export class JavaDefinition<
  Value extends GeneratedValue = GeneratedValue
> extends DefinitionBase<Value> {
  declare identifier: JavaIdentifier

  constructor({ context, identifier, value }: JavaDefinitionArgs<Value>) {
    super({ context, identifier, value })
  }

  override toString(): string {
    return `${this.value}`
  }
}
