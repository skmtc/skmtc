import { toStringLiteral } from "@/src/toStringLiteral.ts";

/** A `{name}` part of an OpenAPI path. */
const PLACEHOLDER = /{([^}]*)}/g;

/**
 * An OpenAPI path as the format string of `fmt.Sprintf`:
 * `/pets/{petId}/toys/{toyId}` is `"pets/%v/toys/%v"`.
 *
 * - Each `{name}` is `%v`. {@link placeholders} has the names in the
 *   order of the path, which is the order of the arguments.
 * - A `%` of the path is `%%`.
 * - The path has no leading slash: Go clients write a path below a base
 *   URL that ends in one.
 */
export class GoPathFormat {
  path: string;

  /** The names of the `{name}` parts, in the order of the path. */
  placeholders: string[];

  constructor(path: string) {
    this.path = path;
    this.placeholders = Array.from(
      path.matchAll(PLACEHOLDER),
      ([, name]) => name,
    );
  }

  toString(): string {
    return toStringLiteral(
      this.path.replace(/^\/+/, "").replaceAll("%", "%%").replaceAll(
        PLACEHOLDER,
        "%v",
      ),
    );
  }
}
