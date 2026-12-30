import { accepts } from "hono/accepts";
import { cors } from "hono/cors";
import { Hono } from "hono";
import {
  toArtifacts,
  toArtifactsSteps,
  toConfigJsonSchema,
  toEnrichmentDefaults,
  toEnrichmentDescriptor,
  toSupportedSubjects,
  validateConfig,
} from "@skmtc/core";
import type {
  ClientSettings,
  GeneratorsMapContainer,
  SkmtcDocumentInput,
} from "@skmtc/core";
import type { ManifestContent } from "@skmtc/core/Manifest";
import type { LogLine } from "@skmtc/core/LogLine";
import type { GenerationMapEntry, Sidecar } from "@skmtc/core/Anchors";
import { stringToSchema, toV3Document } from "@skmtc/convert";
import { formatRun } from "@skmtc/format/formatRun";
import type { FormatWarning, Formatter } from "@skmtc/format/types";
import * as v from "valibot";
import { StackTrail } from "@skmtc/core";
import openApiDocument from "../openapi.json" with { type: "json" };
import {
  InvalidBodyError,
  postArtifactsBody,
  schemaInputBody,
  toV3JsonBody,
  validateBody,
} from "./requestSchemas.ts";
import type { Context } from "hono";
import {
  fetchSource,
  resolveSchemaInput,
  SchemaReadError,
  SourceFetchError,
} from "./schemaInput.ts";
import type { ResolvedSchemaInput } from "./schemaInput.ts";
import { homePageHtml, homePageMd } from "./homePage.ts";
import { ARTIFACT_STREAM_TYPE, streamArtifacts } from "./streamArtifacts.ts";
import type { ArtifactSteps } from "./streamArtifacts.ts";
import type { HomePageContext, StackIdentity } from "./homePage.ts";

/** Read a request body as JSON, reporting a malformed body as the typed
 *  `InvalidBodyError` (→ 400). Only the body parse is caught, so a
 *  `SyntaxError` raised anywhere below a route keeps its own meaning. */
const readJsonBody = async (c: Context): Promise<unknown> => {
  try {
    return await c.req.json();
  } catch {
    throw new InvalidBodyError("Request body is not valid JSON.");
  }
};

/** The result of {@link runArtifacts}. */
export type GenerateResult = {
  /** The text of each file by its path. Empty when the run failed, or when
   *  `onArtifact` got the files. */
  artifacts: Record<string, string>;
  manifest: ManifestContent;
  /** The run's structured log lines at `INFO` and above. They include the
   *  parse phase's `error` and `warning` issues, each at its own level, but
   *  not its `debug` issues. Each line logged while a subject was generated
   *  carries the subject's `results` key. */
  logs: LogLine[];
  /** Per-file attribution sidecars (byte-range → producer). Present only
   *  with `attribution: true`, and absent when the run failed. */
  sidecars?: Record<string, Sidecar>;
  /** Per-Definition generation-map index (file → schema origin). Present
   *  and absent as `sidecars` is. */
  generationMap?: GenerationMapEntry[];
};

/**
 * Build the unified `SkmtcDocumentInput` from a resolved schema input. The
 * host-side OAS normalization (Swagger 2 → 3.0 via `@skmtc/convert`; 3.0,
 * 3.1 and 3.2 pass through) runs here. A document that cannot be
 * read at all surfaces as a `SchemaReadError` (→ structured 422), distinct
 * from a readable document with issues (→ 200 + `manifest.parseIssues`).
 */
const toDocumentInput = async (
  { protocol, schema }: ResolvedSchemaInput,
): Promise<SkmtcDocumentInput> => {
  switch (protocol) {
    case "oas": {
      try {
        return {
          type: "oas",
          value: await toV3Document(stringToSchema(schema)),
        };
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new SchemaReadError(`Could not read OAS document: ${reason}`);
      }
    }
    default: {
      const _exhaustive: never = protocol;
      throw new Error(`Unhandled protocol: ${JSON.stringify(_exhaustive)}`);
    }
  }
};

/** The arguments of {@link runArtifacts}. */
export type RunArtifactsArgs = {
  /** The generators of the run by id, as for {@link createServer}. */
  toGeneratorConfigMap: <EnrichmentType = undefined>() =>
    GeneratorsMapContainer<EnrichmentType>;
  /** An OpenAPI 3.0, 3.1 or 3.2 document as an object. It is read through
   *  property reads, so `paths` and each kind of `components` can build an
   *  entry when it is read. Text and Swagger 2.0 fail the run: use
   *  `POST /artifacts` for those. */
  document: unknown;
  /** The settings of the run, checked as the route's field. */
  clientSettings?: ClientSettings;
  /** The name of the document in the `src` field of each sidecar. The
   *  default is `oas`. It has no effect without `attribution`. */
  schemaSrc?: string;
  /** Whether the run makes the sidecars and the generation map. The default
   *  is `false`: such a run uses less memory. */
  attribution?: boolean;
  /** The folder for the run's log file, as for {@link createServer}. It must
   *  exist. */
  logsPath?: string;
  /** Called once with each file when the file is complete: its path, as a
   *  key of `manifest.files`, and its text. An error it throws fails the run.
   *  It cannot be used with `attribution: true`.
   *
   *  It returns `undefined`, not `void`, so that an `async` function does not
   *  type-check: the run does not wait for a promise or handle its error. */
  onArtifact?: (path: string, content: string) => undefined;
};

/** The route's `clientSettings` field, so that an issue has the same path. */
const settingsField = v.object({
  clientSettings: postArtifactsBody.entries.clientSettings,
});

type RunSettings =
  & Pick<
    RunArtifactsArgs,
    "toGeneratorConfigMap" | "document" | "clientSettings" | "logsPath"
  >
  & { attribution: boolean; schemaSrc: string | undefined };

/** The arguments of core's run. */
const toRunArgs = ({
  toGeneratorConfigMap,
  document,
  clientSettings,
  logsPath,
  attribution,
  schemaSrc,
}: RunSettings): Parameters<typeof toArtifactsSteps>[0] => {
  const startAt = Date.now();
  const traceId = `trace-${startAt}`;
  const spanId = `span-${startAt}`;

  const input: SkmtcDocumentInput = {
    type: "oas",
    // Core checks the value: one that it cannot read fails the run.
    value: document as SkmtcDocumentInput["value"],
  };

  return {
    traceId,
    spanId,
    startAt,
    document: input,
    settings: clientSettings,
    toGeneratorConfigMap,
    stackTrail: new StackTrail([traceId, spanId]),
    logsPath,
    // Parse logs its issues only when not silent, as the CLI's worker runs.
    silent: false,
    logLevel: "INFO",
    // The post-pass runs without a parser (native parsers don't bundle
    // cleanly via `deno bundle`), so AST paths are empty but byte ranges,
    // generators, schema pointers and variants are still captured — enough
    // for the hub's gen-map. The host can re-anchor with a parser later if
    // full AST data is needed.
    ...(attribution
      ? { attribution: { postPass: { schemaSrc: schemaSrc ?? input.type } } }
      : {}),
  };
};

/** The files of a run one at a time, then its answer without them. */
function* toRunSteps(
  args: RunSettings,
  source: ResolvedSchemaInput["source"],
): ArtifactSteps {
  const { manifest, logs, sidecars, generationMap } = yield* toArtifactsSteps(
    toRunArgs(args),
  );

  return { manifest, logs, sidecars, generationMap, source };
}

/** The files of a run that ended, which a formatter reads all at once. */
function* toResultSteps(
  { artifacts, ...result }: GenerateResult,
  source: ResolvedSchemaInput["source"],
): ArtifactSteps {
  for (const [path, content] of Object.entries(artifacts)) {
    yield { path, content };
  }

  return { ...result, source };
}

/**
 * Runs `POST /artifacts` without HTTP, for a host in the same process.
 *
 * A run that fails gives `artifacts: {}` and a `RUN_FAILED` issue in
 * `manifest.parseIssues`; it does not reject. The host must then drop each
 * file that `onArtifact` got.
 *
 * It rejects when the run cannot start: with a `TypeError` for `onArtifact`
 * with `attribution: true`, with a `ValiError` for a `clientSettings` of the
 * wrong shape, and with the file error when it cannot open the log file in
 * `logsPath`.
 */
// deno-lint-ignore require-await -- `async` makes each throw a rejection.
export const runArtifacts = async ({
  toGeneratorConfigMap,
  document,
  clientSettings,
  schemaSrc,
  attribution = false,
  logsPath,
  onArtifact,
}: RunArtifactsArgs): Promise<GenerateResult> => {
  if (attribution && onArtifact !== undefined) {
    throw new TypeError(
      "`onArtifact` and `attribution: true` cannot be used together: a run " +
        "with attribution gives every file at the end.",
    );
  }

  const { clientSettings: settings } = v.parse(settingsField, {
    clientSettings,
  });

  const runArgs = toRunArgs({
    toGeneratorConfigMap,
    document,
    clientSettings: settings,
    logsPath,
    attribution,
    schemaSrc,
  });

  // A run with a post-pass gives every file at the end. Only a run without
  // one lets each file's objects go when the file is complete.
  if (!attribution) {
    // Stays empty when the host takes the files itself.
    const collected: Record<string, string> = {};

    const { manifest, logs } = toArtifacts({
      ...runArgs,
      onArtifact: onArtifact ?? ((path, content) => {
        collected[path] = content;
      }),
    });

    const failed = manifest.parseIssues.some(({ type }) =>
      type === "RUN_FAILED"
    );

    // A failed run has no files: drop those it gave before it failed.
    return { artifacts: failed ? {} : collected, manifest, logs };
  }

  const { artifacts, manifest, logs, sidecars, generationMap } = toArtifacts(
    runArgs,
  );

  return { artifacts, manifest, logs, sidecars, generationMap };
};

/** The result of a run whose files went through a formatter. */
type FormattedResult = GenerateResult & {
  /** What was not formatted. Empty when the formatter took every file. */
  formatWarnings: FormatWarning[];
};

const formatResult = async (
  formatter: Formatter,
  result: GenerateResult,
  config: ClientSettings["format"],
): Promise<FormattedResult> => {
  const { artifacts, manifest, sidecars, warnings } = await formatRun({
    formatter,
    run: result,
    config,
  });

  return {
    ...result,
    artifacts,
    manifest,
    ...(sidecars ? { sidecars } : {}),
    formatWarnings: warnings,
  };
};

type CreateServerArgs = {
  toGeneratorConfigMap: <EnrichmentType = undefined>() =>
    GeneratorsMapContainer<EnrichmentType>;
  logsPath?: string;
  /** Deploy-time identity shown on the home page (`/`, `/index.md`,
   *  `/llms.txt`). Optional — without it the page falls back to a generic
   *  self-description. */
  identity?: StackIdentity;
  /** Formats the files of `POST /artifacts` after each run: `localFormatter`
   *  in this process, `remoteFormatter` on another server. A request picks the
   *  formatters and their options with `clientSettings.format`, and turns them
   *  off with an empty list. */
  formatter?: Formatter;
};

export const createServer = (
  { toGeneratorConfigMap, logsPath, identity, formatter }: CreateServerArgs,
): Hono => {
  const app = new Hono();

  const toHomeContext = (requestUrl: string): HomePageContext => ({
    identity: identity ?? {},
    generators: Object.keys(toGeneratorConfigMap()),
    origin: new URL(requestUrl).origin,
  });

  app.use(
    "*",
    cors({
      origin: "*",
      allowHeaders: ["api-version", "authorization", "content-type"],
      allowMethods: ["*"],
      credentials: true,
      exposeHeaders: ["api-version", "authorization", "content-type"],
    }),
  );

  // Structured errors, matching the published contract: a body that fails
  // validation is a 400 with field-level issues; an unfetchable source or an
  // unreadable document is a 422 with a reason; anything else is a JSON 500
  // carrying a fixed message. Never the bare-text default — a 4xx always
  // tells the caller what to fix.
  app.onError((error, c) => {
    if (error instanceof v.ValiError) {
      return c.json({
        error: "invalid_request",
        message: "Request body failed validation.",
        // `getDotPath` is null for a whole-body rule (the exactly-one check
        // is one), and the contract declares `path` an optional string. Omit
        // the key rather than sending a null the published schema forbids.
        issues: error.issues.map((issue) => {
          const path = v.getDotPath(issue);
          return {
            ...(path !== null ? { path } : {}),
            message: issue.message,
          };
        }),
      }, 400);
    }
    if (error instanceof InvalidBodyError) {
      return c.json({ error: "invalid_request", message: error.message }, 400);
    }
    if (error instanceof SourceFetchError) {
      return c.json(
        { error: "source_fetch_failed", message: error.message },
        422,
      );
    }
    if (error instanceof SchemaReadError) {
      return c.json({ error: "invalid_schema", message: error.message }, 422);
    }
    // The 4xx messages above are authored for the caller. An uncaught throw
    // is not: its message can carry host paths, internal hostnames and
    // whatever else a generator, core or the runtime put in it, and this
    // route surface is unauthenticated. The log gets the whole error, the
    // caller gets the shape.
    console.error(error);
    return c.json({
      error: "internal_error",
      message: "The server failed to complete the request.",
    }, 500);
  });

  // The home page: HTML for browsers, the flat markdown contract for
  // everything else (curl sends `Accept: */*` — no flags needed).
  app.get("/", (c) => {
    const wantsHtml = (c.req.header("accept") ?? "").includes("text/html");
    return wantsHtml
      ? c.html(homePageHtml(toHomeContext(c.req.url)))
      : c.text(homePageMd(toHomeContext(c.req.url)), 200, {
        "content-type": "text/markdown; charset=utf-8",
      });
  });

  app.get(
    "/index.md",
    (c) =>
      c.text(homePageMd(toHomeContext(c.req.url)), 200, {
        "content-type": "text/markdown; charset=utf-8",
      }),
  );

  app.get("/llms.txt", (c) => c.text(homePageMd(toHomeContext(c.req.url))));

  app.post("/artifacts", async (c) => {
    const body = v.parse(postArtifactsBody, await readJsonBody(c));
    const resolved = await resolveSchemaInput(body);

    const { value: document } = await toDocumentInput(resolved);

    const config = body.clientSettings?.format;
    const isFormatted = formatter !== undefined && config?.length !== 0;
    const isStream = accepts(c, {
      header: "Accept",
      supports: ["application/json", ARTIFACT_STREAM_TYPE],
      default: "application/json",
    }) === ARTIFACT_STREAM_TYPE;

    const toStream = (steps: ArtifactSteps) =>
      c.body(streamArtifacts(steps), 200, {
        "content-type": ARTIFACT_STREAM_TYPE,
        vary: "Accept",
      });

    const run = {
      toGeneratorConfigMap,
      document,
      clientSettings: body.clientSettings,
      schemaSrc: body.schemaSrc ?? resolved.source?.resolvedUrl,
      attribution: body.attribution ?? false,
      logsPath,
    };

    if (isStream && !isFormatted) {
      return toStream(toRunSteps(run, resolved.source));
    }

    const result = await runArtifacts(run);

    const formatted = formatter && isFormatted
      ? await formatResult(formatter, result, config)
      : result;

    if (isStream) return toStream(toResultSteps(formatted, resolved.source));

    return c.json({
      ...formatted,
      ...(resolved.source !== undefined ? { source: resolved.source } : {}),
    }, 200);
  });

  // Capability introspection: which subjects (operations / models) does each
  // configured generator support for this schema? Runs Parse + each generator's
  // `isSupported` only — no transform, no render. Same request body as
  // `/artifacts`, without `attribution` (the OAS branch converts Swagger 2 →
  // 3.0 first; 3.0, 3.1 and 3.2 pass through).
  app.post("/subjects", async (c) => {
    const body = v.parse(schemaInputBody, await readJsonBody(c));
    const resolved = await resolveSchemaInput(body);

    const startAt = Date.now();
    const traceId = `trace-${startAt}`;
    const spanId = `span-${startAt}`;
    const stackTrail = new StackTrail([traceId, spanId]);

    const document = await toDocumentInput(resolved);

    const { subjects, parseIssues } = toSupportedSubjects({
      traceId,
      spanId,
      document,
      settings: body.clientSettings,
      toGeneratorConfigMap,
      stackTrail,
      silent: true,
    });

    return c.json({ subjects, parseIssues }, 200);
  });

  // The JSON Schema of `skmtc.config.json` for this stack and this schema: the
  // settings of each generator, at the subjects that the generator supports.
  // Runs Parse + each generator's `isSupported`, as `/subjects` does, then
  // converts. Same request body as `/subjects`. A host keeps the result for
  // an editor to read through the config's `$schema` key.
  //
  // Only the parse settings of `clientSettings` are used, as in the CLI
  // (`syncConfigSchema`): the schema must not depend on the enrichments,
  // `include` or `skip` that it describes. A pass that failed has a
  // `RUN_FAILED` issue and a schema with no subjects: a host must not keep it.
  app.post("/config-schema", async (c) => {
    const body = v.parse(schemaInputBody, await readJsonBody(c));
    const resolved = await resolveSchemaInput(body);

    const startAt = Date.now();
    const traceId = `trace-${startAt}`;
    const spanId = `span-${startAt}`;
    const stackTrail = new StackTrail([traceId, spanId]);

    const document = await toDocumentInput(resolved);

    const { subjects, parseIssues } = toSupportedSubjects({
      traceId,
      spanId,
      document,
      settings: {
        parse: body.clientSettings?.parse,
        system: body.clientSettings?.system,
      },
      toGeneratorConfigMap,
      stackTrail,
      silent: true,
    });

    const configSchema = toConfigJsonSchema({
      generators: Object.values(toGeneratorConfigMap()),
      subjects,
    });

    return c.json({ configSchema, parseIssues }, 200);
  });

  // Seed-values introspection: the DEFAULT enrichment values each configured
  // generator derives from this schema — the "Generate fields from schema"
  // payload the CMS persists, then the user edits. Runs Parse + each generator's
  // `toEnrichmentDefaults` over its supported subjects — no transform, no render.
  // Same request body as `/subjects` (the OAS branch converts Swagger 2 → 3.0
  // first; 3.0, 3.1 and 3.2 pass through). The result mirrors the `client.json#settings.enrichments` subtree
  // (subject scope only), keyed `[id][path][method]['main']` for operations and
  // `[id][refName]['main']` for models.
  app.post("/enrichment-defaults", async (c) => {
    const body = v.parse(schemaInputBody, await readJsonBody(c));
    const resolved = await resolveSchemaInput(body);

    const startAt = Date.now();
    const traceId = `trace-${startAt}`;
    const spanId = `span-${startAt}`;
    const stackTrail = new StackTrail([traceId, spanId]);

    const document = await toDocumentInput(resolved);

    const { enrichmentDefaults, parseIssues } = toEnrichmentDefaults({
      traceId,
      spanId,
      document,
      settings: body.clientSettings,
      toGeneratorConfigMap,
      stackTrail,
      silent: true,
    });

    return c.json({ enrichmentDefaults, parseIssues }, 200);
  });

  app.get("/generators", (c) => {
    return c.json({ generators: Object.keys(toGeneratorConfigMap()) });
  });

  // Enrichment-schema introspection: the form-renderable descriptor for each
  // generator's enrichment schema. A pure function of the bundled generators —
  // no schema, no parse, no render — so descriptors are stable per bundle and
  // safe to cache by the host keyed on the (immutable) deployment. POST (no
  // body) to match the runner's single `postToBundle` helper.
  app.post("/descriptors", (c) => {
    const descriptors = Object.values(toGeneratorConfigMap()).map(
      toEnrichmentDescriptor,
    );
    return c.json({ descriptors });
  });

  // Enrichment validation: the authoritative verdict on whether the supplied
  // `clientSettings.enrichments` values satisfy each generator's Valibot
  // enrichment schema. Documentless — no schema, no parse, no render — so it
  // mirrors `/descriptors` (a pure function of the bundled generators + the
  // posted enrichments). The host calls this to gate persists, CLI pushes,
  // schema-drift migration, and Publish.
  app.post("/validate", async (c) => {
    const { clientSettings } = v.parse(validateBody, await readJsonBody(c));

    const issues = validateConfig(
      clientSettings?.enrichments,
      Object.values(toGeneratorConfigMap()),
    );

    return c.json({ issues });
  });

  app.post("/to-v3-json", async (c) => {
    const body = v.parse(toV3JsonBody, await readJsonBody(c));
    const schema = body.source !== undefined
      ? (await fetchSource(body.source)).schema
      : body.schema;
    if (schema === undefined) {
      // Unreachable behind the request schema's exactly-one check.
      throw new SchemaReadError("No schema input provided.");
    }

    // 3.0, 3.1 and 3.2 pass through unchanged; only Swagger 2.0 is converted to 3.0.
    try {
      const normalizedDocument = await toV3Document(stringToSchema(schema));
      return c.json({ schema: normalizedDocument });
    } catch (error) {
      if (error instanceof SchemaReadError) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      throw new SchemaReadError(`Could not read OAS document: ${reason}`);
    }
  });

  // Self-description: the server's own published OpenAPI 3.1 contract, covering
  // every route above. Generated from the request valibot schemas + `@skmtc/core`
  // response schemas at build time (`deno task openapi`) and served as the
  // committed static artifact — the converter is kept out of the deployed bundle.
  // A GET with no body, like `/generators`, so a deployed server self-documents.
  app.get("/openapi.json", (c) => c.json(openApiDocument));

  return app;
};
