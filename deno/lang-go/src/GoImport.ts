import { ImportBase } from "@skmtc/core/ImportBase";
import { hasWorkspaceAnchor } from "@skmtc/core/normalizeWorkspacePath";
import { toStringLiteral } from "@/src/toStringLiteral.ts";

/**
 * The concise import form a Go generator passes to `register`: the path
 * of a package (`'net/http'`), or `{ path, alias }` for
 * `import querystring "github.com/google/go-querystring/query"`.
 */
export type GoImportArg = string | { path: string; alias?: string };

/**
 * Where an import goes in the import block. `gofmt` keeps two groups with
 * a blank line between: the standard library, then every other package.
 * A `project` import is a file of the project, and renders nothing.
 */
export type GoImportGroup = "standard" | "external" | "project";

/** Constructor arguments for {@link GoImport}. */
export type GoImportArgs = {
  path: string;
  alias?: string;
};

/**
 * Go's import: one package.
 *
 * Go imports a package, never a name, and reads a name of the package
 * through the package (`http.Client`). The path has two forms:
 *
 * - the path of a package (`'net/http'`,
 *   `'github.com/google/go-querystring/query'`), which a generator
 *   registers for a library;
 * - an export path (`'@/pet.go'`), which is a file of the project. The
 *   engine passes this form for a definition in another file. Every file
 *   of one folder is one package, and a file reads a name of its own
 *   package with no import, so {@link import('@/src/GoFile.ts').GoFile}
 *   renders nothing for it.
 */
export class GoImport extends ImportBase {
  path: string;
  alias: string | undefined;

  constructor({ path, alias }: GoImportArgs) {
    super();
    this.path = path;
    this.alias = alias;
  }

  /** Build from the concise form a generator passes. */
  static fromConcise(argument: GoImportArg): GoImport {
    return new GoImport(
      typeof argument === "string" ? { path: argument } : argument,
    );
  }

  /**
   * The group of the import. The standard library is known by its path:
   * the first part of any other package is a host, which has a dot.
   */
  get group(): GoImportGroup {
    if (hasWorkspaceAnchor(this.path)) {
      return "project";
    }

    return this.path.split("/")[0].includes(".") ? "external" : "standard";
  }

  /**
   * What the import block sorts by: the path, then the alias, with the
   * import that has no alias first. A path has no space, so the space
   * keeps two paths apart.
   */
  get sortKey(): string {
    return `${this.path} ${this.alias ?? ""}`;
  }

  /** One package under two aliases is two imports. */
  override mergeKey(): string {
    return `${this.alias ?? ""} ${this.path}`;
  }

  /** Two imports of one key are the same import. */
  override merge(_other: ImportBase): GoImport {
    return this;
  }

  /** One line of an import block: `"net/http"`, or `query "…/query"`. */
  override toString(): string {
    const path = toStringLiteral(this.path);

    return this.alias === undefined ? path : `${this.alias} ${path}`;
  }
}
