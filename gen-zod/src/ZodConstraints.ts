import { SnippetBase, type GenerateContextType } from '@skmtc/core'

type ZodConstraintArgs = {
  context: GenerateContextType;
  name: string;
  value: number;
};

export class ZodConstraint extends SnippetBase {
  name: string;
  value: number;
  constructor({ context, name, value }: ZodConstraintArgs) {
    super({ context });

    this.name = name;
    this.value = value;
  }

  override toString(): string {
    return `.${this.name}(${this.value})`;
  }
}
