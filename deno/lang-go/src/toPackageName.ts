import { basename } from "@std/path/posix/basename";
import { dirname } from "@std/path/posix/dirname";
import { toWorkspacePath } from "@skmtc/core/toWorkspacePath";
import type { ClientSettings } from "@skmtc/core/Settings";
import { goKeywords } from "@/src/keywords.ts";

/** The package of a file whose folder has no name that Go can use. */
export const DEFAULT_PACKAGE = "api";

/**
 * The folder that holds the file at `path`, below `basePath`: `''` for a
 * file at the top. Every file of one folder is one Go package.
 */
export const toPackageFolder = (path: string): string => {
  const folder = dirname(toWorkspacePath(path));

  return folder === "." ? "" : folder;
};

/**
 * The name in the `package` line of the file at `path`.
 *
 * Go names a package after its folder, in lower case and with no
 * punctuation:
 *
 * - `@/petstore/pet.go` → `petstore`
 * - `@/pet.go`, with `settings.basePath` of `./pkg/pet-store` → `petstore`
 * - `@/pet.go`, with no `basePath` → `api` ({@link DEFAULT_PACKAGE})
 *
 * A file at the top of the project is in the folder that
 * `settings.basePath` names. Go lets a package have another name than its
 * folder, so the default is a correct program. It is the name to change:
 * set `basePath` to the folder of the package.
 *
 * A folder named `main` gives the default too: `package main` is a
 * program, and needs a function `main`.
 */
export const toPackageName = (
  path: string,
  settings: ClientSettings | undefined,
): string => {
  const folder = toPackageFolder(path) ||
    toWorkspacePath(settings?.basePath ?? "");

  const name = basename(folder).toLowerCase().replace(/[^a-z0-9]/g, "");

  return /^[a-z]/.test(name) && !goKeywords.has(name) && name !== "main"
    ? name
    : DEFAULT_PACKAGE;
};
