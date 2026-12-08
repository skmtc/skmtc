import { dirname } from '@std/path/dirname'
import { join } from '@std/path/join'
import { parse } from '@std/path/parse'
import { resolve } from '@std/path/resolve'
import { isInsideRoot } from '@/lib/is-inside-root.ts'
import { ensureDirSync } from '@std/fs/ensure-dir'
import { ensureFileSync } from '@std/fs/ensure-file'
import { existsSync } from '@std/fs/exists'
import { type ManifestContent, manifestContent } from '@skmtc/core/Manifest'
import type { ClientSettings } from '@skmtc/core/Settings'
import * as v from 'valibot'
import { toAbsoluteRootPath, toRootPath } from '@/lib/to-root-path.ts'
import { pruneEmptyDirs, toAnchorDirs } from '@/lib/prune-empty-dirs.ts'

type DeletePreviousArtifactsArgs = {
  skmtcRootPath: string
  manifestPath: string
  incomingPaths: string[]
  /** Output anchors from the run's skmtc.config.json — used to bound the
   *  empty-dir prune that follows file deletion. When absent (no
   *  basePath, or called without settings), dirs aren't pruned. */
  clientSettings?: ClientSettings
}

export const deletePreviousArtifacts = ({
  skmtcRootPath,
  incomingPaths,
  manifestPath,
  clientSettings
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
   *  stale-artifact prune so it can clean up emptied directories. */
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
   * Artifact keys refused because they resolve outside the app root —
   * only possible from a bundle whose pinned core predates the export-path
   * rule. Not written, not in the manifest; a strict-JSON consumer reads
   * the refusal here rather than from stderr.
   */
  escaped: string[]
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
    return { manifest, artifacts, protectedPaths: [], escaped: [] }
  }

  const skmtcRootPath = toRootPath()
  const appRoot = resolve(skmtcRootPath, '..')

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

  ensureFileSync(manifestPath)

  Deno.writeTextFileSync(manifestPath, JSON.stringify(manifest, null, 2))

  for (const [artifactPath, artifactContent] of Object.entries(artifacts ?? {})) {
    if (escapedSet.has(artifactPath)) {
      continue
    }

    const content = String(artifactContent)
    const absolutePath = join(skmtcRootPath, '..', artifactPath)

    // Render output is deterministic, so skipping byte-identical
    // rewrites keeps mtimes stable for file-watch consumers (Vite
    // HMR, `skmtc generate --watch`). Any other disk state is
    // overwritten: generated files are engine-owned.
    if (existsSync(absolutePath) && Deno.readTextFileSync(absolutePath) === content) {
      continue
    }

    ensureDirSync(parse(absolutePath).dir)
    Deno.writeTextFileSync(absolutePath, content)
  }

  removeLegacyLock(manifestPath)

  if (escaped.length > 0) {
    console.error(
      `Warning: refused to write ${escaped.length} artifact(s) that resolve outside the ` +
        `workspace:\n${escaped.map(path => `  ${path}`).join('\n')}\n` +
        `An export path must be a forward path below basePath — move the project's ` +
        `@skmtc/core pin to a version that enforces this at generation time.`
    )
  }

  return {
    manifest,
    artifacts,
    protectedPaths: [],
    escaped
  }
}

/**
 * Deletes `.settings/generated.lock.json`, which CLI versions before
 * #669 wrote beside the manifest for edit detection. Nothing reads it
 * now, so it would otherwise stay in the project for good.
 */
const removeLegacyLock = (manifestPath: string): void => {
  try {
    Deno.removeSync(join(dirname(manifestPath), 'generated.lock.json'))
  } catch {
    // Not there: the usual case.
  }
}
