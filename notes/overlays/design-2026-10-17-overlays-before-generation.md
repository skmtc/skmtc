# Overlays before generation

Design agreed 2026-10-17. Not yet ticketed.

## Problem

Many API definitions have errors, or say their intent only in prose (a
description that says "one of A, B, C" over a plain string, an enum that is
stricter than the wire). An [OpenAPI Overlay](https://spec.openapis.org/overlay/v1.0.0.html)
can patch these, and `@skmtc/openapi-overlays` already applies overlays. But
`skmtc generate` applies none, so today the user runs a pre-step: fetch the
document, apply the overlay, write the result to a file and point `source` at
that file (friction log `deno/docs/friction-log/2026-09-13-effect-http-client-overlays.md`, K1).

Goal: a project lists its overlays next to its source, and Skmtc applies them
before generation, from local paths or URLs (on skmtc.dev or anywhere else).

## How the schema source works today

- `client.json#source` is one string. `toSchemaSource` (`cli/lib/schema-file.ts`)
  reads `http(s)://…` as a URL and anything else as a path relative to the
  Skmtc root. YAML/JSON/GraphQL comes from the extension, or the Content-Type
  for a URL.
- A positional `<source>` on `skmtc generate` overrides `client.json#source`.
- The CLI reads the document on the host, `toV3Document` normalizes it
  (`cli/lib/document-input.ts`), and the result goes to the worker.
- When the CLI generates through a server (`cli/lib/generate-server.ts`), it
  posts the schema text inline as `schema`, never a URL.
- The server's `POST /artifacts` and `/subjects` take exactly one of `schema`
  (inline) or `source` (URL). For a URL it fetches with a 10 s timeout, a 20 MB
  limit and at most 5 redirects, and echoes `{ url, resolvedUrl, digest }`
  (`server/src/schemaInput.ts`).
- `@skmtc/openapi-overlays` 0.2.0 is on jsr.io. `applyOverlay(doc, overlay,
  { strict })` logs and skips a failed action by default; a target that
  matches nothing is never an error.

## Decisions

### Config

1. `overlays: string[]` sits at the top level of `client.json`, next to
   `source`, not inside `settings`. It describes the input document, as
   `source` does; it is not a generator setting.
2. Each entry is a plain string read by the same rules as `source`: an
   http(s) URL, or a path relative to the Skmtc root. YAML or JSON by
   extension, or by Content-Type for a URL, using the code `source` uses. No
   `@account/slug` shorthand.
3. `skmtc generate <project> [source] --overlay a.yaml --overlay b.yaml`:
   the flag repeats, and when given it **replaces** `client.json#overlays` for
   that run, the same way a positional source replaces `client.json#source`.
4. Explicit only. Skmtc never looks for overlay files on its own. The docs
   suggest `.skmtc/<project>/overlays/*.yaml` as a habit, not a rule.

### Behavior

5. Overlays apply in array order, each to the output of the one before it.
6. They apply to the document as its author wrote it, **before**
   `toV3Document`. Overlay targets are JSONPaths into the vendor's document;
   after normalization a Swagger 2 source would need targets written against
   Skmtc's converted output, which no one sees.
7. Strict: an overlay that cannot be fetched or parsed, or an action that
   throws, fails the run.
8. A target that matches nothing is a warning, not a failure. This is the
   usual way an overlay goes stale (the vendor renames a schema).
9. A GraphQL source with overlays is an error that names the clash. Overlays
   are OpenAPI-only.
10. The overlay's `extends` field is ignored for now: no check, no fetch. A URL
    comparison would fail whenever a pinned revision URL differs from the
    moving one.
11. Watch mode (`--watch`, `dev`) also watches local overlay files and runs
    again when one changes. Remote overlays are not watched, the same as a
    remote `source`.

### Where overlays are applied

12. **The CLI always applies overlays on the host**, in the same place it reads
    the schema, before it chooses where to run. It then hands the patched
    document to the local worker, or posts the patched text to a server as
    `schema`. The server never sees the CLI's overlays, so a local path works
    on both paths with no extra work.
13. The server's `POST /artifacts` and `/subjects` accept an optional
    `overlays: string[]` of http(s) URLs, for callers that do not use the CLI
    (scripts, the hub). Fetched with the same limits as `source`, applied in
    order. URLs only; no inline overlay text in the first version. Overlays
    with a GraphQL schema → 422.
14. Hosting overlays on the skmtc.dev hub (storing, versioning, linking them
    to an API) is later work. Plain URLs already cover an overlay skmtc.dev
    serves as raw text.

### Recording what was applied

15. The manifest gets an `overlays` list. Each entry: the source as written
    (path or URL), the final URL after redirects for a remote one, a
    `sha256:<hex>` digest of the bytes, and the targets that matched nothing.
    The zero-match warnings live there and the CLI prints them.
16. The host (CLI or server) adds this list after the worker returns, because
    overlays are applied before the worker runs.
17. The server's response carries the same list, beside its `source` echo.

### Library

18. `@skmtc/openapi-overlays` 0.3.0 adds `applyOverlays(document, overlays,
    { strict })`, returning `{ document, report }`, where the report gives each
    action's target and match count. `applyOverlay` keeps its signature. The
    CLI and the server both call `applyOverlays`, so neither repeats the
    ordering. Fetching stays with each host, since the server has its own
    limits.

## Proposed tickets (skmtc)

1. **Library**: `applyOverlays` and the match report; minor bump.
2. **Core**: the manifest `overlays` field. Can run in parallel with 1.
3. **CLI**: `client.json#overlays`, `--overlay`, applying on the host, watch
   mode, the GraphQL error, printing warnings, the docs page. Depends on 1 and 2.
4. **Server**: the `overlays` request field, fetching, the 422, the response
   echo. Depends on 1 and 2; parallel with 3.

## Glossary

An **Overlay** entry is drafted in `deno/docs/reference/glossary.md`
(uncommitted on main). It goes in with the CLI ticket, so the docs do not
describe a feature before it ships.

## Out of scope for now

- Overlays hosted and versioned on the skmtc.dev hub.
- Inline overlay text on the server.
- Honoring `extends`.
- `Settings.schemaSource` in core, which is declared but unused.
