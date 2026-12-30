import * as v from "valibot";
import { clientSettings as settingsSchema } from "@skmtc/core";

/**
 * Request-body valibot schemas for the stack server's routes.
 *
 * These are the single source of truth for the server's request contract:
 * `createServer` validates against them at runtime, and `buildOpenApiDocument`
 * (`./openapi.ts`) derives the published OpenAPI request schemas from them — so
 * the documented contract cannot drift from what the server actually accepts.
 */

/** The request body itself was not JSON. Distinct from a `SyntaxError`
 *  thrown deeper in a run (a generator reading a malformed `x-` extension,
 *  say) — that is a server fault and must stay a 500, not become "your body
 *  is not valid JSON". Maps to a structured 400. */
export class InvalidBodyError extends Error {
  override name = "InvalidBodyError";
}

const protocolSchema = v.pipe(
  v.picklist(["oas"]),
  v.description(
    "Schema protocol. Optional — `oas` is the only protocol. When omitted, " +
      "the document must be JSON/YAML with an `openapi` or `swagger` key; " +
      "anything else is refused with a 422.",
  ),
);

const sourceSchema = v.pipe(
  v.string(),
  v.url("`source` must be an absolute http(s) URL to fetch the schema from."),
  v.check(
    (url) => url.startsWith("http://") || url.startsWith("https://"),
    "`source` must use http or https.",
  ),
  v.description(
    "URL of the schema document. The server fetches it (following redirects, " +
      "checking each hop) and echoes the final URL + content digest in the " +
      "response. Must be publicly reachable: a URL naming a loopback, " +
      "private, link-local or `.internal` host is refused.",
  ),
);

const EXACTLY_ONE_MESSAGE =
  "Provide exactly one of `schema` (inline document) or `source` (URL).";

const hasExactlyOneInput = (
  body: { schema?: string | undefined; source?: string | undefined },
): boolean => (body.schema === undefined) !== (body.source === undefined);

/**
 * Body schema for `POST /subjects`, `POST /config-schema` and
 * `POST /enrichment-defaults`, and the
 * base of {@link postArtifactsBody}.
 *
 * The schema input is EXACTLY ONE of:
 * - `schema` — the document itself, as a string (JSON/YAML OpenAPI)
 * - `source` — an http(s) URL the server fetches the document from
 *
 * `protocol` is optional either way: when omitted, the server infers it from
 * the document content. Passing it explicitly overrides inference.
 */
export const schemaInputBody = v.pipe(
  v.object({
    protocol: v.optional(protocolSchema),
    schema: v.optional(v.pipe(
      v.string(),
      v.description("The schema document itself, as a string."),
    )),
    source: v.optional(sourceSchema),
    clientSettings: v.optional(settingsSchema),
    schemaSrc: v.optional(v.pipe(
      v.string(),
      v.description(
        "The name of the schema source in the `src` field of each sidecar, " +
          "such as `openapi.json`. The default is the resolved `source` URL " +
          "when the server fetched one, else the protocol name. It has no " +
          "effect when the response has no sidecars.",
      ),
    )),
  }),
  v.check((body) => hasExactlyOneInput(body), EXACTLY_ONE_MESSAGE),
);

/** Body schema for `POST /artifacts`: {@link schemaInputBody} and `attribution`. */
export const postArtifactsBody = v.pipe(
  v.object({
    ...schemaInputBody.entries,
    attribution: v.optional(v.pipe(
      v.boolean(),
      v.description(
        "Whether the run makes the attribution sidecars and the generation " +
          "map. The default is `false`, from `@skmtc/server` 0.6.0. Without " +
          "attribution, the response has no `sidecars` and no " +
          "`generationMap`, and the run uses less memory: it lets go of " +
          "what it built for a file when the file is complete. The run " +
          "then fails when a generator writes to or reads from a file that " +
          "was already complete. For example, it inserts a projection that " +
          "its entry does not list in `projections`, or a model that the " +
          "subject does not reach through `$ref`s. The response then has a " +
          "`RUN_FAILED` issue in `manifest.parseIssues` and no files. With " +
          "`true`, the response has `sidecars` and `generationMap`, such a " +
          "stack does not fail, and a file that more than one generator " +
          "inserts into can have its definitions in another order than " +
          "without attribution.",
      ),
    )),
  }),
  v.check((body) => hasExactlyOneInput(body), EXACTLY_ONE_MESSAGE),
);

export type ArtifactsBody = v.InferOutput<typeof postArtifactsBody>;

/** Body for `POST /validate` — enrichment config to check, no schema needed. */
export const validateBody = v.object({
  clientSettings: v.optional(settingsSchema),
});

/** Body for `POST /to-v3-json` — a raw OpenAPI/Swagger document to normalize,
 *  inline (`schema`) or fetched from a URL (`source`). */
export const toV3JsonBody = v.pipe(
  v.object({
    schema: v.optional(v.string()),
    source: v.optional(sourceSchema),
  }),
  v.check((body) => hasExactlyOneInput(body), EXACTLY_ONE_MESSAGE),
);

export type ToV3JsonBody = v.InferOutput<typeof toV3JsonBody>;
