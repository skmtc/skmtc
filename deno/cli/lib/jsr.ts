import type { Generator } from '@/lib/generator.ts'
import { format } from '@std/semver/format'
import { maxSatisfying } from '@std/semver/max-satisfying'
import { parse } from '@std/semver/parse'
import { parseRange } from '@std/semver/parse-range'
import { toJsrUrl } from '@/lib/jsr-registry.ts'
import * as v from 'valibot'

export type Pkg = {
  name: string
  version: string
}

export type JsrPkgVersionInfo = {
  pkg: Pkg
  manifest?: JsrPkgManifest
  exports?: { [key: string]: string }
  moduleGraph1?: unknown
  moduleGraph2?: unknown
}

export type JsrPkgManifest = {
  [path: string]: JsrPkgManifestFile
}

export type JsrPkgManifestFile = {
  readonly size: number
  readonly checksum: string
}

export type JsrPkgMetaVersion = {
  yanked?: boolean
  /** Publish time, as JSR reports it. Optional — a registry mirror need
   *  not carry it, and callers must degrade without it. */
  createdAt?: string
}

export type JsrPkgMetaVersions = {
  scope: string
  name: string
  latest: string
  versions: {
    [version: string]: JsrPkgMetaVersion
  }
}

/** What {@link Jsr.readMeta} read. */
export type MetaRead =
  | { type: 'found'; meta: JsrPkgMetaVersions }
  /** The registry has no such package, or every version of it is yanked. */
  | { type: 'unpublished' }
  | { type: 'failed'; reason: string }

/** Runtime shape for {@link Jsr.readMeta} — `latest` is a string
 *  and `versions` a map, or the answer is not a package meta document.
 *  (A package whose versions are all yanked reports `latest: null`; that
 *  fails here, which is the right answer for a version comparison.) */
const jsrPkgMetaVersionsSchema = v.object({
  scope: v.string(),
  name: v.string(),
  latest: v.string(),
  versions: v.record(
    v.string(),
    v.object({
      yanked: v.optional(v.boolean()),
      createdAt: v.optional(v.string())
    })
  )
})

type GetLatestMetaArgs = {
  scopeName: string
  packageName: string
}

type GetLatestVersionArgs = {
  scopeName: string
  packageName: string
  semver: string
}

type GetVersionFileArgs = {
  scopeName: string
  packageName: string
  /** An exact version: the registry serves files only under one. */
  version: string
  path: string
  timeoutMs?: number
}

export class Jsr {
  static async getLatestMeta({
    scopeName,
    packageName
  }: GetLatestMetaArgs): Promise<JsrPkgMetaVersions> {
    const url = toJsrUrl(`${scopeName}/${packageName}/meta.json`)

    const res = await fetch(url)

    if (!res.ok) {
      const resText = await res.text()

      console.error(resText)

      throw new Error(`Failed to get latest meta for jsr:${scopeName}/${packageName}`)
    }

    const meta: JsrPkgMetaVersions = await res.json()

    return meta
  }

  /**
   * {@link getLatestMeta} for a caller that must not fail or print when
   * the registry is unreachable — a diagnostic, not a step in a workflow.
   * Returns `undefined` on any network, status, parse OR SHAPE failure,
   * and bounds the wait so an offline machine does not stall the command.
   *
   * The shape check is the point of the separate method: `JSR_URL` can
   * name a mirror or proxy, and one answering 200 with a JSON error
   * object would otherwise hand the caller a `JsrPkgMetaVersions` whose
   * `versions` is undefined — a crash at the use site, in a diagnostic
   * that exists for when everything else is already broken.
   */
  static async tryGetLatestMeta({
    scopeName,
    packageName,
    timeoutMs = 2_000
  }: GetLatestMetaArgs & { timeoutMs?: number }): Promise<
    JsrPkgMetaVersions | undefined
  > {
    const read = await Jsr.readMeta({ scopeName, packageName, timeoutMs })
    return read.type === 'found' ? read.meta : undefined
  }

  /**
   * The package's meta, or why there is none, for a caller that tells the
   * user. A package that is not published is not the same as a registry
   * that did not answer. Never throws or prints.
   */
  static async readMeta({
    scopeName,
    packageName,
    timeoutMs
  }: GetLatestMetaArgs & { timeoutMs: number }): Promise<MetaRead> {
    try {
      const url = toJsrUrl(`${scopeName}/${packageName}/meta.json`)
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
      if (!res.ok) {
        // Drain the body so the connection is released — a mirror that
        // 404s the package, or an incident at jsr.io, would otherwise
        // leak one per `skmtc doctor` run.
        await res.body?.cancel()
        return res.status === 404
          ? { type: 'unpublished' }
          : { type: 'failed', reason: `${url} returned ${res.status}.` }
      }

      const meta: unknown = await res.json()
      if (v.is(jsrPkgMetaVersionsSchema, meta)) return { type: 'found', meta }

      return v.is(v.object({ latest: v.null() }), meta)
        ? { type: 'unpublished' }
        : { type: 'failed', reason: `${url} did not return the versions of a package.` }
    } catch (error) {
      return { type: 'failed', reason: error instanceof Error ? error.message : String(error) }
    }
  }

  /**
   * One file of a published version, such as its `deno.json`. `null` when
   * the registry has no such file (a package published with `jsr.json`
   * has no `deno.json`). Any other failure throws, naming the URL.
   */
  static async tryGetVersionFile({
    scopeName,
    packageName,
    version,
    path,
    timeoutMs = 10_000
  }: GetVersionFileArgs): Promise<string | null> {
    const url = toJsrUrl(`${scopeName}/${packageName}/${version}/${path}`)
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })

    if (res.status === 404) {
      await res.body?.cancel()
      return null
    }

    if (!res.ok) {
      await res.body?.cancel()
      throw new Error(`Could not read ${url}: ${res.status} ${res.statusText}.`)
    }

    return await res.text()
  }

  static async getLatestVersion({
    scopeName,
    packageName,
    semver
  }: GetLatestVersionArgs): Promise<string> {
    const meta = await Jsr.getLatestMeta({ scopeName, packageName })

    const versions = Object.keys(meta.versions).map(version => parse(version))

    const parsedVersion = maxSatisfying(versions, parseRange(semver))

    if (!parsedVersion) {
      throw new Error(
        `Failed to find package for jsr:${scopeName}/${packageName} with version matching ${semver}`
      )
    }

    return format(parsedVersion)
  }

  /**
   * Downloads every file of the JSR package at the version satisfying
   * `generator.version` (treated as a semver constraint via
   * `getLatestVersion`'s `maxSatisfying`). Returns both the file map
   * (path → contents, paths relative to the package root and starting
   * with `/`) and the concrete resolved version — callers need the
   * version to surface it to the user (e.g. `clone` output) and to
   * write a stable record into the project's workspace.
   */
  static async download(
    generator: Generator,
    /** The exact version, when the caller has resolved it already. */
    resolved?: string
  ): Promise<{ files: Record<string, string>; version: string }> {
    const [scopeName, packageName] = generator.toModuleName().split('/')

    const version =
      resolved ??
      (await Jsr.getLatestVersion({
        scopeName,
        packageName,
        semver: generator.version
      }))

    const versionMetaUrl = toJsrUrl(`${scopeName}/${packageName}/${version}_meta.json`)

    const versionMetaRes = await fetch(versionMetaUrl)

    if (!versionMetaRes.ok) {
      const resText = await versionMetaRes.text()

      throw new Error(`Failed to get latest meta for jsr:${scopeName}/${packageName}. ${resText}`)
    }

    const versionMeta: JsrPkgVersionInfo = await versionMetaRes.json()

    const fileEntries = Object.keys(versionMeta.manifest ?? {}).map(async key => {
      const fileRes = await fetch(toJsrUrl(`${scopeName}/${packageName}/${version}/${key}`))

      if (!fileRes.ok) {
        throw new Error(`Failed to get file for jsr:${scopeName}/${packageName}`)
      }

      const file = await fileRes.text()

      return [key, file] as [string, string]
    })

    const files = Object.fromEntries(await Promise.all(fileEntries))

    return { files, version }
  }
}
