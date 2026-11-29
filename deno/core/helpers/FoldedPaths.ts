/**
 * The file paths of a run, by a hash of each path folded (case, Unicode
 * form), to find two paths that a file system that ignores case sees as one
 * file. Internal: `mod.ts` does not list this file.
 */

/** A path as a file system that ignores case compares it. */
const toFoldedPath = (path: string): string => path.normalize('NFD').toLowerCase()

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
export class FoldedPaths {
  #toHash: (foldedPath: string) => number
  /** By hash: the first path with it. */
  #first = new Map<number, string>()
  /** By hash: each later path with it, whose folded path differs from the others. */
  #more = new Map<number, string[]>()

  constructor(toHash: (foldedPath: string) => number = toFnv1aHash) {
    this.#toHash = toHash
  }

  /**
   * Keeps `path`, unless a path it kept folds to the same path. Returns that
   * path, or `undefined` when `path` is kept.
   */
  add(path: string): string | undefined {
    const foldedPath = toFoldedPath(path)
    const hash = this.#toHash(foldedPath)
    const first = this.#first.get(hash)

    if (first === undefined) {
      this.#first.set(hash, path)
      return undefined
    }

    const more = this.#more.get(hash) ?? []
    const clash = [first, ...more].find(kept => toFoldedPath(kept) === foldedPath)

    if (clash === undefined) {
      this.#more.set(hash, [...more, path])
    }

    return clash
  }
}
