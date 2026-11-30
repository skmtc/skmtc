import { join } from '@std/path/join'
import { parse } from '@std/path/parse'
import { resolve } from '@std/path/resolve'
import { isInsideRoot } from '@/lib/is-inside-root.ts'
import { ensureDirSync } from '@std/fs/ensure-dir'
import { ensureFileSync } from '@std/fs/ensure-file'
import { existsSync } from '@std/fs/exists'
import { type ManifestContent, manifestContent } from '@skmtc/core/Manifest'
import type { ClientSettings } from '@skmtc/core/Settings'
import { applyGeneratedSuffix, DEFAULT_GENERATED_SUFFIX } from '@skmtc/core/applyGeneratedSuffix'
import { toResolvedArtifactPath } from '@skmtc/core/toResolvedArtifactPath'
import * as v from 'valibot'
import { toAbsoluteRootPath, toRootPath } from '@/lib/to-root-path.ts'
import { pruneEmptyDirs, toAnchorDirs } from '@/lib/prune-empty-dirs.ts'
import {
  type GeneratedLockEntry,
  readGeneratedLock,
  toContentHash,
  toGeneratedLockPath,
  writeGeneratedLock
} from '@/lib/generated-lock.ts'
import { runFormatter } from '@/lib/formatter.ts'
import { classifyEjectedFile } from '@/lib/ejection-state.ts'

/**
 * Artifact-space keys of the project's ejected files: each
 * `settings.ejected` entry (a suffix-less export path like
 * `@/types/user.tsx`) resolved the same way the engine resolves
 * artifact keys, so membership can be tested directly against the
 * incoming `artifacts` map and manifest keys.
 */
export const toEjectedArtifactPaths = (clientSettings?: ClientSettings): Set<string> => {
  return new Set(
    (clientSettings?.ejected ?? []).map(destinationPath =>
      toResolvedArtifactPath({
        basePath: clientSettings?.basePath,
        destinationPath
      })
    )
  )
}

type DeletePreviousArtifactsArgs = {
  skmtcRootPath: string
  manifestPath: string
  incomingPaths: string[]
  /** Output anchors from the run's skmtc.config.json — used to bound the
   *  empty-dir prune that follows file deletion. When absent (no
   *  basePath, or called without settings), dirs aren't pruned. */
  clientSettings?: ClientSettings
  /**
   * Artifact-space paths of ejected (user-owned) files — never
   * deleted, regardless of manifest state. Defaults to the set derived
   * from `clientSettings.ejected`.
   */
  ejectedArtifactPaths?: Set<string>
}

export const deletePreviousArtifacts = ({
  skmtcRootPath,
  incomingPaths,
  manifestPath,
  clientSettings,
  ejectedArtifactPaths = toEjectedArtifactPaths(clientSettings)
}: DeletePreviousArtifactsArgs): void => {
  if (!existsSync(manifestPath)) {
    return
  }

  // Tolerant read: stale/malformed manifests degrade to a no-op
  // instead of aborting the generate run. The next `skmtc generate`
  // pass rewrites the manifest, so a stale one is self-healing —
  // it just means we can't prune the previous run's artifacts on
  // this single pass. The warning lands on stderr so `--json`
  // consumers reading stdout stay clean.
  const raw = Deno.readTextFileSync(manifestPath)
  const manifestFile = readManifestForCleanup(raw, manifestPath)
  if (manifestFile === null) {
    return
  }

  const paths = Object.keys(manifestFile.files)
  const incomingPathSet = new Set(incomingPaths)
  const appRoot = resolve(skmtcRootPath, '..')

  const deletedAbsPaths: string[] = []

  for (const path of paths) {
    try {
      if (incomingPathSet.has(path)) {
        continue
      }

      // Ejected files are the user's — never deleted, even when no
      // generator produces them anymore.
      if (ejectedArtifactPaths.has(path)) {
        continue
      }

      const absolutePath = join(skmtcRootPath, '..', path)

      // Containment guard: generated files always live under the app
      // root. A manifest key that escapes it (a stray `..` segment) is
      // refused rather than deleted — same stance as `clean`.
      if (!isInsideRoot(appRoot, absolutePath)) {
        continue
      }

      Deno.removeSync(absolutePath)
      deletedAbsPaths.push(absolutePath)
    } catch (_error) {
      // Ignore
      // console.error(`Failed to delete artifact: "${error}"`)
    }
  }

  // Prune any directories the stale-artifact deletion emptied, bounded
  // by the output anchors so the walk can never remove basePath or a
  // package root. Same self-limiting prune `clean` uses.
  const anchors = toAnchorDirs(resolve(toAbsoluteRootPath()), clientSettings)
  if (anchors && deletedAbsPaths.length > 0) {
    pruneEmptyDirs({ deletedAbsPaths, anchors, dryRun: false })
  }
}

/**
 * Parses a manifest payload, returning `null` for any failure that
 * would otherwise abort cleanup. Mirrors the tolerant behavior of
 * `Manifest.open` — see {@link lib/manifest.ts}.
 */
const readManifestForCleanup = (raw: string, manifestPath: string): ManifestContent | null => {
  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(raw)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(
      `Warning: manifest at ${manifestPath} contains invalid JSON (${message}); ` +
        `skipping previous-artifact cleanup. The next \`skmtc generate\` run will rewrite it.`
    )
    return null
  }
  const result = v.safeParse(manifestContent, parsedJson)
  if (!result.success) {
    const summary = result.issues[0]?.message ?? 'schema mismatch'
    console.error(
      `Warning: manifest at ${manifestPath} doesn't match the current schema (${summary}); ` +
        `skipping previous-artifact cleanup. The next \`skmtc generate\` run will rewrite it.`
    )
    return null
  }
  return result.output
}

type WriteGeneratedFilesArgs = {
  manifestPath: string
  artifacts: Record<string, string>
  manifest: ManifestContent
  /** Output anchors from the run's skmtc.config.json — forwarded to the
   *  stale-artifact prune so it can clean up emptied directories.
   *  Also supplies the `formatter` command for post-write formatting
   *  and formatter-aware edit detection. */
  clientSettings?: ClientSettings
}

export type WriteGeneratedFilesResult = {
  manifest: ManifestContent
  artifacts: Record<string, string>
  /**
   * Always empty. Edit protection was removed — generated files are
   * engine-owned and overwritten on every run. The field is retained
   * so the `--json` result shape stays stable for consumers.
   */
  protectedPaths: string[]
  /**
   * On-disk content per artifact whose file no longer matches the raw
   * engine render at the end of the run — formatted by
   * `settings.formatter` this run, or left formatted by a previous run
   * when this run's render was unchanged. The sidecar/manifest
   * realignment in `generate-local.ts` consumes this so attribution
   * describes the file as it actually exists on disk.
   */
  onDiskDrift: Record<string, string>
  /**
   * Artifact keys refused because they resolve outside the app root —
   * only possible from a bundle whose pinned core predates the export-path
   * rule. Not written, not in the manifest; a strict-JSON consumer reads
   * the refusal here rather than from stderr.
   */
  escaped: string[]
  /** Live report for ejected files, present when the project has any. All lists carry owned artifact paths. */
  ejections?: {
    reAdoptable: string[]
    stale: string[]
    /** Suffixed twins of ejected files that a (version-skewed) engine emitted — blocked from writing. */
    twinBlocked: string[]
  }
}

/**
 * Whether the engine failed the run (a `RUN_FAILED` issue). A failed run
 * returns no artifacts: that does not mean every generated file is stale.
 */
export const isFailedRun = (manifest: ManifestContent): boolean =>
  manifest.parseIssues.some(({ type }) => type === 'RUN_FAILED')

export const writeGeneratedFiles = ({
  manifestPath,
  artifacts,
  manifest,
  clientSettings
}: WriteGeneratedFilesArgs): WriteGeneratedFilesResult => {
  // Keep the last good files and the manifest that lists them: the next
  // run's prune reads that manifest.
  if (isFailedRun(manifest)) {
    return { manifest, artifacts, protectedPaths: [], onDiskDrift: {}, escaped: [] }
  }

  const skmtcRootPath = toRootPath()
  const appRoot = resolve(skmtcRootPath, '..')

  const lockPath = toGeneratedLockPath(manifestPath)
  const lock = readGeneratedLock(lockPath)

  const ejectedArtifactPaths = toEjectedArtifactPaths(clientSettings)

  // Suffixed twins of ejected files. A correctly-versioned engine maps
  // an ejected item to its owned path, so its suffixed form should
  // never appear in the artifacts — when it does (a project
  // pinning a pre-ejection core), writing it would plant a duplicate
  // next to the user's file. Blocked, loudly.
  const generatedSuffix = clientSettings?.generatedSuffix ?? DEFAULT_GENERATED_SUFFIX
  const twinArtifactPaths = new Set<string>()
  for (const ejectedPath of clientSettings?.ejected ?? []) {
    const ownedArtifact = toResolvedArtifactPath({
      basePath: clientSettings?.basePath,
      destinationPath: ejectedPath
    })
    const twinArtifact = toResolvedArtifactPath({
      basePath: clientSettings?.basePath,
      destinationPath: applyGeneratedSuffix(ejectedPath, generatedSuffix)
    })
    if (twinArtifact !== ownedArtifact) {
      twinArtifactPaths.add(twinArtifact)
    }
  }
  const twinBlocked: string[] = []

  // Containment guard: core guarantees every artifact key sits below
  // basePath, so a key that resolves outside the app root can only come
  // from a bundle whose pinned core predates that rule. Refused rather
  // than written — the same stance as the delete loop and `clean` — and
  // dropped from the manifest, so no consumer lists it as generated.
  const escaped = Object.keys(artifacts ?? {}).filter(
    artifactPath => !isInsideRoot(appRoot, join(skmtcRootPath, '..', artifactPath))
  )
  const escapedSet = new Set(escaped)
  for (const path of escaped) {
    delete manifest.files[path]
  }

  deletePreviousArtifacts({
    incomingPaths: Object.keys(artifacts ?? {}),
    manifestPath,
    skmtcRootPath,
    clientSettings
  })

  // Mark ejected entries before the manifest lands on disk, so every
  // manifest consumer (clean, status, agents reading --json) can tell
  // user-owned files apart without re-deriving the ejected set.
  for (const path of Object.keys(manifest.files)) {
    if (ejectedArtifactPaths.has(path)) {
      manifest.files[path].ejected = true
    }
  }

  ensureFileSync(manifestPath)

  Deno.writeTextFileSync(manifestPath, JSON.stringify(manifest, null, 2))

  const nextLockFiles: Record<string, GeneratedLockEntry> = {}
  const pendingWrites: Array<{
    artifactPath: string
    absolutePath: string
    canonicalHash: string
    content: string
  }> = []

  for (const [artifactPath, artifactContent] of Object.entries(artifacts ?? {})) {
    const content = String(artifactContent)
    const absolutePath = join(skmtcRootPath, '..', artifactPath)
    const canonicalHash = toContentHash(content)

    if (escapedSet.has(artifactPath)) {
      continue
    }

    if (twinArtifactPaths.has(artifactPath)) {
      twinBlocked.push(artifactPath)
      continue
    }

    if (ejectedArtifactPaths.has(artifactPath)) {
      // Ejected: the user owns this file. The engine still rendered it
      // (that content is drift detection's input) but the host never
      // writes it. The lock entry carries forward untouched — it is
      // the base a future adopt resolves from.
      const previousEntry = lock?.files[artifactPath]
      if (previousEntry) {
        nextLockFiles[artifactPath] = previousEntry
      }
      continue
    }

    if (!existsSync(absolutePath)) {
      const { dir } = parse(absolutePath)
      ensureDirSync(dir)
      Deno.writeTextFileSync(absolutePath, content)
      pendingWrites.push({
        artifactPath,
        absolutePath,
        canonicalHash,
        content
      })
      continue
    }

    // Render output is deterministic, so skipping byte-identical
    // rewrites keeps mtimes stable for file-watch consumers (Vite
    // HMR, `skmtc dev`).
    const diskContent = Deno.readTextFileSync(absolutePath)

    if (diskContent === content) {
      nextLockFiles[artifactPath] = {
        canonicalHash,
        formattedHash: canonicalHash
      }
      continue
    }

    // Unchanged render whose on-disk bytes are exactly what the
    // post-write formatter left last time → no write. This is a pure
    // cache-validity check (same render in, same formatted bytes on
    // disk); any other disk state — hand edits included — is
    // overwritten below. Generated files are engine-owned.
    const lockEntry = lock?.files[artifactPath]

    if (
      lockEntry &&
      lockEntry.canonicalHash === canonicalHash &&
      toContentHash(diskContent) === lockEntry.formattedHash
    ) {
      nextLockFiles[artifactPath] = lockEntry
      continue
    }

    Deno.writeTextFileSync(absolutePath, content)
    pendingWrites.push({ artifactPath, absolutePath, canonicalHash, content })
  }

  if (escaped.length > 0) {
    console.error(
      `Warning: refused to write ${escaped.length} artifact(s) that resolve outside the ` +
        `workspace:\n${escaped.map(path => `  ${path}`).join('\n')}\n` +
        `An export path must be a forward path below basePath — move the project's ` +
        `@skmtc/core pin to a version that enforces this at generation time.`
    )
  }

  // Post-write formatting: run the consumer's formatter over exactly
  // the files this run wrote, then record the formatted content's hash
  // so edit detection compares against what is actually on disk.
  const formatterCommand = clientSettings?.formatter

  if (formatterCommand && pendingWrites.length > 0) {
    const result = runFormatter({
      command: formatterCommand,
      filePaths: pendingWrites.map(({ absolutePath }) => absolutePath),
      cwd: appRoot
    })

    if (!result.ok) {
      console.error(
        `Warning: formatter command failed (${result.error}); ` +
          `generated files were written unformatted.`
      )
    }
  }

  for (const { artifactPath, absolutePath, canonicalHash } of pendingWrites) {
    const onDisk = Deno.readTextFileSync(absolutePath)
    nextLockFiles[artifactPath] = {
      canonicalHash,
      formattedHash: toContentHash(onDisk)
    }
  }

  // Ejected files keep their lock entry even when no generator produced
  // them this run (a stale ejection): the in-loop carry-forward only
  // sees incoming artifact paths. Without this, a stale run drops the
  // entry, a later adopt has nothing to re-key, and the post-adopt
  // generate treats the user's file as untracked — overwriting it.
  for (const path of ejectedArtifactPaths) {
    const previousEntry = lock?.files[path]
    if (previousEntry && !nextLockFiles[path]) {
      nextLockFiles[path] = previousEntry
    }
  }

  writeGeneratedLock(lockPath, { version: 1, files: nextLockFiles })

  const ejections = toEjectionReport({
    artifacts: artifacts ?? {},
    clientSettings,
    skmtcRootPath,
    appRoot,
    twinBlocked
  })

  if (ejections) {
    if (ejections.twinBlocked.length > 0) {
      console.error(
        `Warning: refused to write ${ejections.twinBlocked.length} generated twin(s) of ` +
          `ejected file(s):\n${ejections.twinBlocked.map(path => `  ${path}`).join('\n')}\n` +
          `The engine that produced this run does not honor settings.ejected — move the ` +
          `project's @skmtc/core pin to a version that supports ejection.`
      )
    }
    if (ejections.reAdoptable.length > 0) {
      console.error(
        `Note: ${ejections.reAdoptable.length} ejected file(s) now match generated output — ` +
          `return them to generation with \`skmtc adopt\`:\n` +
          ejections.reAdoptable.map(path => `  ${path}`).join('\n')
      )
    }
    if (ejections.stale.length > 0) {
      console.error(
        `Note: ${ejections.stale.length} ejected file(s) are no longer produced by any ` +
          `generator:\n${ejections.stale.map(path => `  ${path}`).join('\n')}\n` +
          `The schema item was removed or renamed; the file stays yours.`
      )
    }
  }

  // On-disk drift vs the raw render, for the sidecar/manifest realignment
  // in generate-local. Only FORMATTER-attributable drift qualifies:
  // collected only when `settings.formatter` is configured (no formatter
  // → nothing legitimate can have drifted, and skipping the scan avoids
  // re-reading the whole corpus per generate).
  // Read AFTER the formatter step so a just-formatted file is captured;
  // covers unwritten (unchanged-render) files too — their on-disk copy
  // stays formatted from a previous run.
  const onDiskDrift: Record<string, string> = {}
  if (formatterCommand) {
    for (const [artifactPath, artifactContent] of Object.entries(artifacts ?? {})) {
      if (twinArtifactPaths.has(artifactPath) || ejectedArtifactPaths.has(artifactPath)) {
        continue
      }
      try {
        const onDisk = Deno.readTextFileSync(join(skmtcRootPath, '..', artifactPath))
        if (onDisk !== String(artifactContent)) {
          onDiskDrift[artifactPath] = onDisk
        }
      } catch {
        // unreadable → nothing to realign against; raw coordinates stand
      }
    }
  }

  return {
    manifest,
    artifacts,
    protectedPaths: [],
    escaped,
    onDiskDrift,
    ...(ejections ? { ejections } : {})
  }
}

/**
 * Computes the live state of every ejected file against this run's
 * fresh render — the only moment both exist together: P (this run's
 * pristine render, present in `artifacts` because ejected items still
 * generate in memory) and D (the user's file on disk). No history is
 * consulted or persisted; ejected is binary, so "does it currently
 * match" is the whole question.
 */
const toEjectionReport = ({
  artifacts,
  clientSettings,
  skmtcRootPath,
  appRoot,
  twinBlocked
}: {
  artifacts: Record<string, string>
  clientSettings: ClientSettings | undefined
  skmtcRootPath: string
  appRoot: string
  twinBlocked: string[]
}): WriteGeneratedFilesResult['ejections'] => {
  const ejectedExportPaths = clientSettings?.ejected ?? []

  if (ejectedExportPaths.length === 0 && twinBlocked.length === 0) {
    return undefined
  }

  const formatterCommand = clientSettings?.formatter

  const reAdoptable: string[] = []
  const stale: string[] = []

  for (const ejectedExportPath of ejectedExportPaths) {
    const ownedArtifactPath = toResolvedArtifactPath({
      basePath: clientSettings?.basePath,
      destinationPath: ejectedExportPath
    })
    const absoluteOwned = join(skmtcRootPath, '..', ownedArtifactPath)

    const pristine = artifacts[ownedArtifactPath]
    const diskContent = existsSync(absoluteOwned) ? Deno.readTextFileSync(absoluteOwned) : undefined

    const { state } = classifyEjectedFile({
      pristine,
      diskContent,
      formatterCommand,
      absolutePath: absoluteOwned,
      appRoot
    })

    if (state === 'stale') {
      stale.push(ownedArtifactPath)
    } else if (state === 're-adoptable') {
      reAdoptable.push(ownedArtifactPath)
    }
  }

  return { reAdoptable, stale, twinBlocked }
}
