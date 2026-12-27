import {
  CodeFileBase,
  DefinitionBase,
  FileIndex,
  IdentifierBase,
  ImportBase,
  SnippetBase,
} from "@skmtc/core";
import type { GeneratedValue, Lang } from "@skmtc/core";

/** A neutral language for the server's tests: the server depends on no
 *  language package. */

class PlainImport extends ImportBase {
  override mergeKey(): string {
    return "";
  }

  override merge(): ImportBase {
    return this;
  }

  override toString(): string {
    return "";
  }
}

class PlainDefinition<V extends GeneratedValue> extends DefinitionBase<V> {
  override toString(): string {
    return `${this.identifier.name} = ${this.value}`;
  }
}

class PlainFile extends CodeFileBase {
  index: FileIndex<DefinitionBase> = new FileIndex<DefinitionBase>({
    typeOf: () => undefined,
  });

  override addImports(): void {}

  override addReExports(): void {}

  override toString(): string {
    return [...this.index.definitions.values()].join("\n");
  }
}

const plainLang: Lang = {
  createFile: ({ path }) => new PlainFile({ path }),
  toDefinition: ({ context, identifier, value }) =>
    new PlainDefinition({ context, identifier, value }),
  toImport: () => new PlainImport(),
  toIdentifier: ({ name, typeName }) => new IdentifierBase({ name, typeName }),
};

export class PlainSnippet extends SnippetBase {
  static lang: Lang = plainLang;

  override toString(): string {
    return "";
  }
}
