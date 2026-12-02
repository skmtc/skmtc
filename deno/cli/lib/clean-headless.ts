/**
 * Headless `clean` path — deletes every generated file recorded in a
 * project's manifest, prunes the directories that held them, then
 * removes the manifest itself, returning the project to its
 * pre-generation state. The inverse of the write half of `generate`.
 *
 * Where `deletePreviousArtifacts` (see {@link lib/write-generated-files.ts})
 * prunes only the files the *next* run won't rewrite, `clean` removes
 * the full set — it's `make clean`, not an incremental prune.
 *
 * Strict mode invokes this directly. A `dryRun` enumerates what would
 * be deleted without touching disk — recommended before a real run
 * since the operation is destructive and not undoable.
 *
 * Resolves the schema and renders fresh content on demand (like
 * `status`) so the `modified` report can tell a formatter-config
 * change apart from a hand edit; degrades to lock-hash-only comparison
 * when the schema can't be reached. Either way, `clean` still deletes
 * the full generated set — the fresh render only affects what gets
 * *reported*, not what gets deleted.
 */

import { join } from '@std/path/join'
import { resolve } from '@std/path/resolve'
import { relative } from '@std/path/relative'
import { existsSync } from '@std/fs/exists'
import { isInsideRoot } from '@/lib/is-inside-root.ts'
import type { ClientSettings } from '@skmtc/core/Settings'
import { Manifest } from '@/lib/manifest.ts'
import { toRootPath } from '@/lib/to-root-path.ts'
import { pruneEmptyDirs, toAnchorDirs } from '@/lib/prune-empty-dirs.ts'
import { toEjectedArtifactPaths } from '@/lib/write-generated-files.ts'
import { readGeneratedLock, toGeneratedLockPath } from '@/lib/generated-lock.ts'
import { classifyDiskFile, type EditDetectionContext } from '@/lib/edit-detection.ts'
import { resolveFreshArtifacts } from '@/lib/resolve-fresh-artifacts.ts'
import { createReadOnlyBundle, type ReadOnlyBundle } from '@/lib/create-bundle.ts'

type CleanHeadlessArgs = {
  projectName: string
  dryRun: boolean
  /** Output anchors from the project's skmtc.config.json — used to bound
   *  empty-dir pruning. When absent (no basePath), dirs aren't pruned. */
  clientSettings: ClientSettings | undefined
  /** `skmtc.config.json#source` — resolved fresh to disambiguate a
   *  formatter-config change from a hand edit in the `modified` report.
   *  Absent, or unreachable, degrades to lock-hash-only comparison. */
  schemaSourceString: string | undefined
  /** The `overlays` of the project config. */
  overlays?: string[]
  /** `skmtc.config.json#serverUrl` — generate against a deployed stack
   *  server instead of the local bundle, when set. */
  stackUrl: string | undefined
  /** Builds the project's bundle without writing to the project.
   *  Defaults to `createReadOnlyBundle`; tests stand in for it. */
  buildBundle?: () => Promise<ReadOnlyBundle>
  /** Workspace root (`.skmtc`). Defaults to the cwd-derived
   *  `toRootPath()`. Injectable so tests can point at a temp workspace
   *  without depending on `Deno.cwd()`. */
  skmtcRootPath?: string
}

export type CleanHeadlessResult = {
  projectName: string
  dryRun: boolean
  /** Manifest-recorded paths that existed on disk (deleted, or — in a
   *  dry run — would be deleted). BasePath-relative, as the manifest
   *  stores them. */
  deleted: string[]
  /** Manifest-recorded paths already absent from disk — nothing to do. */
  missing: string[]
  /** Manifest-recorded paths that resolved outside the app root and
   *  were refused as a safety guard. Empty in normal operation. */
  skipped: string[]
  /** Ejected (user-owned) paths — never deleted, listed for visibility. */
  ejected: string[]
  /**
   * Deleted paths that carried manual edits (per the generated lock) —
   * `clean` removes the full generated set including these, but a hand
   * edit the system knows about must never be destroyed *silently*.
   */
  modified: string[]
  /** Directories removed (or, on a dry run, that would be removed)
   *  because deleting the files left them empty. App-root-relative. */
  removedDirs: string[]
  /** Whether the manifest file itself was removed (false on dry run or
   *  when there was no manifest to begin with). */
  manifestRemoved: boolean
  /** True when the project had no manifest — `clean` is a no-op. */
  noManifest: boolean
}

export const cleanHeadless = async ({
  projectName,
  dryRun,
  clientSettings,
  schemaSourceString,
  overlays,
  stackUrl,
  buildBundle,
  skmtcRootPath = toRootPath()
}: CleanHeadlessArgs): Promise<CleanHeadlessResult> => {
  const appRoot = resolve(join(skmtcRootPath, '..'))
  const projectPath = join(skmtcRootPath, projectName)
  const buildProjectBundle =
    buildBundle ?? (() => createReadOnlyBundle({ projectName, projectPath }))
  const manifestPath = join(projectPath, '.settings', 'manifest.json')

  const manifest = await Manifest.openFromPath(projectName, manifestPath)

  if (manifest.contents === null) {
    // No manifest (never generated, or stale/malformed → tolerant
    // read degraded to null). Nothing to clean.
    return {
      projectName,
      dryRun,
      deleted: [],
      missing: [],
      skipped: [],
      ejected: [],
      modified: [],
      removedDirs: [],
      manifestRemoved: false,
      noManifest: true
    }
  }

  const deleted: string[] = []
  const missing: string[] = []
  const skipped: string[] = []
  const ejected: string[] = []
  const modified: string[] = []
  const deletedAbsPaths: string[] = []
  const ejectedArtifactPaths = toEjectedArtifactPaths(clientSettings)

  const lock = readGeneratedLock(toGeneratedLockPath(manifestPath))
  const detection: EditDetectionContext = {
    lock,
    formatterCommand: clientSettings?.formatter,
    appRoot
  }

  // Fresh content only tells a formatter change apart from a hand edit,
  // so it is rendered once, and only for the first file that needs it.
  const loadFreshArtifacts = once(() =>
    resolveFreshArtifacts({
      schemaSourceString,
      overlays,
      clientSettings,
      stackUrl,
      buildBundle: buildProjectBundle
    })
  )

  const isHandEdited = async (path: string, absolutePath: string): Promise<boolean> => {
    const lockEntry = lock?.files[path]
    if (!lockEntry) return false
    const withoutFresh = classifyDiskFile({
      absolutePath,
      lockEntry,
      detection,
      freshCanonicalContent: undefined
    })
    if (!withoutFresh.edited || !detection.formatterCommand) return withoutFresh.edited
    const freshArtifacts = await loadFreshArtifacts()
    return classifyDiskFile({
      absolutePath,
      lockEntry,
      detection,
      freshCanonicalContent: freshArtifacts?.[path]
    }).edited
  }

  for (const [path, entry] of Object.entries(manifest.contents.files)) {
    const absolutePath = join(skmtcRootPath, '..', path)

    // Ejected files are the user's — `clean` removes generated output,
    // and these are no longer generated output. Belt and braces: honor
    // both the manifest annotation and the skmtc.config.json ejected set.
    if (entry.ejected || ejectedArtifactPaths.has(path)) {
      ejected.push(path)
      continue
    }

    // Containment guard: generated files always live under the app
    // root. A manifest key that escapes it (a stray `..` segment) is
    // refused rather than deleted — this command is destructive and
    // not undoable.
    if (!isInsideRoot(appRoot, absolutePath)) {
      skipped.push(path)
      continue
    }

    if (!existsSync(absolutePath)) {
      missing.push(path)
      continue
    }

    // Deleted either way (clean removes the FULL generated set), but a
    // file the lock knows is hand-edited is reported, never destroyed
    // silently. Use --dry-run to see these before a real run.
    if (await isHandEdited(path, absolutePath)) {
      modified.push(path)
    }

    if (!dryRun) {
      try {
        Deno.removeSync(absolutePath)
      } catch {
        // Treat an unexpected delete failure as "already gone" rather
        // than aborting the whole clean — match the tolerant stance of
        // `deletePreviousArtifacts`.
        missing.push(path)
        continue
      }
    }

    deleted.push(path)
    deletedAbsPaths.push(absolutePath)
  }

  // Prune directories the deletions emptied, bounded by the output
  // anchors so the walk can never remove basePath or a package root.
  const anchors = toAnchorDirs(appRoot, clientSettings)
  const removedDirs = anchors
    ? pruneEmptyDirs({ deletedAbsPaths, anchors, dryRun }).map(dir =>
        // Reported like manifest keys: relative to the app root, forward slashes.
        relative(appRoot, dir).replaceAll('\\', '/')
      )
    : []

  let manifestRemoved = false
  if (!dryRun) {
    try {
      Deno.removeSync(manifestPath)
      manifestRemoved = true
    } catch {
      // Leave manifestRemoved false; the next `generate` rewrites it.
    }
  }

  return {
    projectName,
    dryRun,
    deleted,
    missing,
    skipped,
    ejected,
    modified,
    removedDirs,
    manifestRemoved,
    noManifest: false
  }
}

/** Runs `load` on the first call only; later calls share its result. */
const once = <T>(load: () => Promise<T>): (() => Promise<T>) => {
  let result: Promise<T> | undefined
  return () => (result ??= load())
}
