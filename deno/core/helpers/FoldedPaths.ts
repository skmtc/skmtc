/**
 * The file paths of a run, by a hash of each path folded (case, Unicode
 * form), to find two paths that a file system that ignores case sees as one
 * file. Internal: `mod.ts` does not list this file.
 */

/** A path as a file system that ignores case compares it. */
export const toFoldedPath = (path: string): string => path.normalize('NFD').toLowerCase()

/** The 32-bit FNV-1a hash of the UTF-16 code units of `text`. */
export const toFnv1aHash = (text: string): number =>
  Array.from({ length: text.length }, (_, index) => text.charCodeAt(index)).reduce(
    (hash, codeUnit) => Math.imul(hash ^ codeUnit, 0x01000193),
    0x811c9dc5
  ) >>> 0

/**
 * Keeps each path it is given, by the hash of the path folded, and not a
 * folded copy of it. Paths whose hashes are the same are told apart by
 * folding them again and comparing, so a hash collision hides no clash.
 */
export class FoldedPaths<Path extends string = string> {
  #toHash: (foldedPath: string) => number
  /** By hash: the first path with it. */
  #first = new Map<number, Path>()
  /** By hash: each later path with it, whose folded path differs from the others. */
  #more = new Map<number, Path[]>()

  constructor(toHash: (foldedPath: string) => number = toFnv1aHash) {
    this.#toHash = toHash
  }

  /** The path it kept that folds to the same path as `path`: `path` itself, or one that differs from it only in case or Unicode form. */
  find(path: Path): Path | undefined {
    const foldedPath = toFoldedPath(path)
    const hash = this.#toHash(foldedPath)

    return this.#findAt({ hash, foldedPath })
  }

  /**
   * Keeps `path`, unless a path it kept folds to the same path. Returns that
   * path, or `undefined` when `path` is kept.
   */
  add(path: Path): Path | undefined {
    const foldedPath = toFoldedPath(path)
    const hash = this.#toHash(foldedPath)
    const first = this.#first.get(hash)

    if (first === undefined) {
      this.#first.set(hash, path)
      return undefined
    }

    const clash = this.#findAt({ hash, foldedPath })

    if (clash === undefined) {
      this.#more.set(hash, [...(this.#more.get(hash) ?? []), path])
    }

    return clash
  }

  #findAt({ hash, foldedPath }: FindAtArgs): Path | undefined {
    const first = this.#first.get(hash)

    if (first === undefined) {
      return undefined
    }

    return [first, ...(this.#more.get(hash) ?? [])].find(kept => toFoldedPath(kept) === foldedPath)
  }
}

type FindAtArgs = {
  hash: number
  foldedPath: string
}
