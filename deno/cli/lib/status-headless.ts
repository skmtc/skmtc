/**
 * Headless `status` path — classifies every generated file a project's
 * manifest records against the generated lock, answering "what does
 * the tool think is going on?":
 *
 *   - `clean`      — disk matches what the last generate run wrote
 *                    (directly, or via formatter-drift resolution)
 *   - `modified`   — disk was hand-edited since the last run; the next
 *                    generate will protect this file, not overwrite it
 *   - `missing`    — the manifest records it but it's gone from disk;
 *                    the next generate rewrites it
 *   - `unverified` — no lock entry (pre-lock project or fresh clone
 *                    without the lock); edit detection can't classify
 *                    it until a generate run seeds the lock
 *
 * `orphaned` lists lock entries for files the manifest no longer
 * tracks — stale-but-edited files a previous generate spared from
 * pruning. They are the user's now; listed so they aren't forgotten.
 *
 * Never writes generated files. Rebuilds the project's `bundle.js`,
 * then resolves the schema and renders fresh content on demand (the
 * same build, schema resolution and worker invocation `generate` uses) to disambiguate a formatter-config change from a hand edit.
 * Degrades to lock-hash-only comparison when the schema can't be
 * reached: safe to run any time,
 * including CI (`--check` turns a dirty status into a non-zero exit),
 * offline, or before a project has ever been generated.
 */

import { join } from '@std/path/join'
import { resolve } from '@std/path/resolve'
import { existsSync } from '@std/fs/exists'
import type { ClientSettings } from '@skmtc/core/Settings'
import { Manifest } from '@/lib/manifest.ts'
import { toRootPath } from '@/lib/to-root-path.ts'
import { readGeneratedLock, toGeneratedLockPath } from '@/lib/generated-lock.ts'
import { classifyDiskFile, type EditDetectionContext } from '@/lib/edit-detection.ts'
import { resolveFreshArtifacts } from '@/lib/resolve-fresh-artifacts.ts'
import { createReadOnlyBundle, type ReadOnlyBundle } from '@/lib/create-bundle.ts'

export type FileStatus = 'clean' | 'modified' | 'missing' | 'unverified'

export type StatusFileEntry = {
  path: string
  status: FileStatus
}

export type StatusHeadlessResult = {
  projectName: string
  /** True when the project has no manifest — nothing to report. */
  noManifest: boolean
  files: StatusFileEntry[]
  /**
   * Lock-tracked paths absent from the manifest: stale-but-edited
   * files a previous generate spared from pruning.
   */
  orphaned: string[]
  counts: Record<FileStatus, number>
  /** True when nothing needs attention (no modified, no orphaned). */
  clean: boolean
}

type StatusHeadlessArgs = {
  projectName: string
  clientSettings: ClientSettings | undefined
  /** `skmtc.config.json#source` — resolved fresh each run to disambiguate a
   *  formatter-config change from a hand edit. Absent, or unreachable,
   *  degrades gracefully (see module doc comment). */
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

export const statusHeadless = async ({
  projectName,
  clientSettings,
  schemaSourceString,
  overlays,
  stackUrl,
  buildBundle,
  skmtcRootPath = toRootPath()
}: StatusHeadlessArgs): Promise<StatusHeadlessResult> => {
  const appRoot = resolve(join(skmtcRootPath, '..'))
  const projectPath = join(skmtcRootPath, projectName)
  const buildProjectBundle =
    buildBundle ?? (() => createReadOnlyBundle({ projectName, projectPath }))
  const manifestPath = join(projectPath, '.settings', 'manifest.json')

  const manifest = await Manifest.openFromPath(projectName, manifestPath)

  const emptyCounts: Record<FileStatus, number> = {
    clean: 0,
    modified: 0,
    missing: 0,
    unverified: 0
  }

  if (manifest.contents === null) {
    return {
      projectName,
      noManifest: true,
      files: [],
      orphaned: [],
      counts: emptyCounts,
      clean: true
    }
  }

  const lock = readGeneratedLock(toGeneratedLockPath(manifestPath))

  const detection: EditDetectionContext = {
    lock,
    formatterCommand: clientSettings?.formatter,
    appRoot
  }

  const freshArtifacts = await resolveFreshArtifacts({
    schemaSourceString,
    overlays,
    clientSettings,
    stackUrl,
    buildBundle: buildProjectBundle
  })

  const files: StatusFileEntry[] = []
  const counts = { ...emptyCounts }

  const manifestPaths = Object.keys(manifest.contents.files)
  const manifestPathSet = new Set(manifestPaths)

  for (const path of manifestPaths) {
    const absolutePath = join(skmtcRootPath, '..', path)
    const status = toFileStatus({ path, absolutePath, detection, freshArtifacts })

    files.push({ path, status })
    counts[status] += 1
  }

  const orphaned = Object.keys(lock?.files ?? {}).filter(path => {
    return !manifestPathSet.has(path) && existsSync(join(skmtcRootPath, '..', path))
  })

  return {
    projectName,
    noManifest: false,
    files,
    orphaned,
    counts,
    clean: counts.modified === 0 && orphaned.length === 0
  }
}

const toFileStatus = ({
  path,
  absolutePath,
  detection,
  freshArtifacts
}: {
  path: string
  absolutePath: string
  detection: EditDetectionContext
  freshArtifacts: Record<string, string> | null
}): FileStatus => {
  if (!existsSync(absolutePath)) {
    return 'missing'
  }

  const lockEntry = detection.lock?.files[path]

  if (!lockEntry) {
    return 'unverified'
  }

  const { edited } = classifyDiskFile({
    absolutePath,
    lockEntry,
    detection,
    freshCanonicalContent: freshArtifacts?.[path]
  })

  return edited ? 'modified' : 'clean'
}
