import { IdentifierBase } from "@skmtc/core/IdentifierBase";
import type { IdentifierBaseArgs } from "@skmtc/core/IdentifierBase";
import type { IdentifierType } from "@skmtc/core/IdentifierType";
import type { GoEntityType } from "@/src/createIdentifier.ts";

/**
 * What a Go projection's `toIdentifierType` returns: core's
 * {@link IdentifierType} with its `type` narrowed to {@link GoEntityType}.
 */
export type GoIdentifierType = IdentifierType & { type: GoEntityType };

/** Constructor arguments for {@link GoIdentifier}. */
export type GoIdentifierArgs = IdentifierBaseArgs & {
  type: GoEntityType;
};

/**
 * The name of the receiver in each generated method: `s`, the name that
 * hand-written Go clients use for a service.
 */
export const RECEIVER = "s";

/**
 * Go's identifier: a name and the kind of declaration it names.
 *
 * It renders the head of its own declaration, up to the place where the
 * value starts:
 *
 * | Kind | Head |
 * |---|---|
 * | `type` | `type Pet ` |
 * | `alias` | `type Tags = ` |
 * | `func` | `func newServices` |
 * | `method` | `func (s *PetsService) GetAPIPets` |
 *
 * {@link import('@/src/GoDefinition.ts').GoDefinition} puts the value after
 * it. To write the name into generated code, read `.name`.
 *
 * `typeName` is the receiver of a `method`: the type that the method
 * belongs to, as it is written in the head (`*PetsService`). No other kind
 * reads it.
 *
 * Go has no keyword for visibility: a name that starts with a capital is
 * exported. The case is a part of the name, so `exported` renders nothing.
 */
export class GoIdentifier extends IdentifierBase {
  type: GoEntityType;

  constructor({ name, typeName, exported, type }: GoIdentifierArgs) {
    super({ name, typeName, exported });
    this.type = type;

    if (type === "method" && typeName === undefined) {
      throw new Error(
        `The method '${name}' has no receiver. Return the type that the method belongs to as ` +
          `'typeName' from toIdentifierType: { type: 'method', typeName: '*PetsService' }.`,
      );
    }
  }

  /** Two types can each have a method of one name, so a method is keyed with its receiver. */
  override declarationKey(): string {
    return this.type === "method" ? `${this.typeName}.${this.name}` : this.name;
  }

  override toString(): string {
    switch (this.type) {
      case "type":
        return `type ${this.name} `;
      case "alias":
        return `type ${this.name} = `;
      case "func":
        return `func ${this.name}`;
      case "method":
        return `func (${RECEIVER} ${this.typeName}) ${this.name}`;
    }
  }
}

/** Narrows a neutral {@link IdentifierBase} to a {@link GoIdentifier}. */
export const isGoIdentifier = (
  identifier: IdentifierBase,
): identifier is GoIdentifier => identifier instanceof GoIdentifier;
