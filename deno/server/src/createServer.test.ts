import { assertEquals, assertExists, assertStringIncludes } from "@std/assert";
import * as v from "valibot";
import type {
  Enrichments,
  GeneratorsMapContainer,
  LogLine,
  TransformModelArgs,
} from "@skmtc/core";
import { emptyEnrichmentSchema, toModelEntry } from "@skmtc/core";
import { createServer } from "./createServer.ts";

/**
 * Integration tests for `createServer`.
 *
 * Uses an empty generator map — the goal is to verify the request
 * routing and `protocol` handling, not the generator output. An OpenAPI
 * input returns a 200 with `artifacts` + `manifest` in the body.
 */

const minimalOas = {
  openapi: "3.0.0",
  info: { title: "Test", version: "1.0.0" },
  paths: {},
};

/** Schema definition language text: not OpenAPI, so it is refused. */
const minimalSdl = `
  type Query {
    ping: Boolean
  }
`;

const mkApp = () =>
  createServer({
    toGeneratorConfigMap: () => ({}),
  });

Deno.test("POST /artifacts - infers protocol=oas from an OpenAPI document", async () => {
  const app = mkApp();
  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ schema: JSON.stringify(minimalOas) }),
  });

  // No `protocol` field → inferred from the document content (the
  // `openapi` key marks it as OAS).
  assertEquals(res.status, 200);
  const body = await res.json();
  assertExists(body.artifacts);
  assertExists(body.manifest);
});

// GraphQL input was removed: SDL text is a 422 whose message names OpenAPI only.
Deno.test("POST /artifacts - SDL text with no protocol is a 422 that names OpenAPI only", async () => {
  const app = mkApp();
  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ schema: minimalSdl }),
  });

  assertEquals(res.status, 422);
  const body = await res.json();
  assertEquals(body.error, "invalid_schema");
  // The YAML parser's reason, then the one protocol the server reads.
  assertStringIncludes(body.message, "Could not read the document as JSON or YAML: ");
  assertEquals(body.message.endsWith(". Only OpenAPI is supported."), true, body.message);
});

Deno.test("POST /artifacts - rejects body with neither schema nor source", async () => {
  const app = mkApp();
  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ protocol: "oas" }),
  });

  assertEquals(res.status, 400);
  const body = await res.json();
  assertEquals(body.error, "invalid_request");
});

Deno.test("POST /artifacts - rejects body with both schema and source", async () => {
  const app = mkApp();
  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      schema: JSON.stringify(minimalOas),
      source: "https://example.com/openapi.json",
    }),
  });

  assertEquals(res.status, 400);
  const body = await res.json();
  assertEquals(body.error, "invalid_request");
});

Deno.test("POST /artifacts - rejects a non-http source URL", async () => {
  const app = mkApp();
  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ source: "ftp://example.com/openapi.json" }),
  });

  assertEquals(res.status, 400);
  const body = await res.json();
  assertEquals(body.error, "invalid_request");
});

Deno.test("POST /artifacts - non-JSON body returns a structured 400", async () => {
  const app = mkApp();
  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "not json",
  });

  assertEquals(res.status, 400);
  const body = await res.json();
  assertEquals(body.error, "invalid_request");
});

Deno.test("POST /artifacts - unreadable OAS document returns a structured 422", async () => {
  const app = mkApp();
  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ protocol: "oas", schema: '{"openapi": truncated' }),
  });

  assertEquals(res.status, 422);
  const body = await res.json();
  assertEquals(body.error, "invalid_schema");
  assertExists(body.message);
});

Deno.test("POST /artifacts - a truncated OpenAPI document is a 422", async () => {
  const app = mkApp();
  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    // No `protocol` — the home page and the agent prompt both tell callers
    // to omit it.
    body: JSON.stringify({ schema: '{"openapi": "3.0.0", "info": {' }),
  });

  assertEquals(res.status, 422);
  const body = await res.json();
  assertEquals(body.error, "invalid_schema");
});

Deno.test("POST /artifacts - a truncated YAML OpenAPI document is a 422", async () => {
  const app = mkApp();
  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      schema: "openapi: 3.0.0\ninfo:\n  title: x\n   bad indent: y",
    }),
  });

  assertEquals(res.status, 422);
  assertEquals((await res.json()).error, "invalid_schema");
});

Deno.test("POST /artifacts - an empty document is a 422", async () => {
  const app = mkApp();
  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ schema: "   " }),
  });

  assertEquals(res.status, 422);
  assertEquals((await res.json()).error, "invalid_schema");
});

Deno.test("POST /artifacts - accepts protocol=oas with OpenAPI body", async () => {
  const app = mkApp();
  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      protocol: "oas",
      schema: JSON.stringify(minimalOas),
    }),
  });

  assertEquals(res.status, 200);
  const body = await res.json();
  assertExists(body.artifacts);
  assertExists(body.manifest);
  // A request with no `attribution` field runs without the post-pass, so the
  // reply has neither field.
  assertEquals("generationMap" in body, false);
  assertEquals("sidecars" in body, false);
});

// GraphQL input was removed: its protocol value is not a valid request.
Deno.test("POST /artifacts - rejects protocol=gql in request validation", async () => {
  const app = mkApp();
  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      protocol: "gql",
      schema: minimalSdl,
    }),
  });

  assertEquals(res.status, 400);
  const body = await res.json();
  assertEquals(body.error, "invalid_request");
});

Deno.test("POST /artifacts - rejects body with invalid protocol", async () => {
  const app = mkApp();
  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ schema: "whatever", protocol: "soap" }),
  });

  // An unknown protocol is a validation failure → structured 400.
  assertEquals(res.status, 400);
  const body = await res.json();
  assertEquals(body.error, "invalid_request");
});

Deno.test("POST /artifacts - returns the run's log lines beside the manifest", async () => {
  const modelGen = toModelEntry<Enrichments>({
    id: "modelGen",
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    transform(_args: TransformModelArgs): void {
      throw new Error("modelGen failed");
    },
  });
  const app = createServer({
    toGeneratorConfigMap: (() => ({ modelGen })) as <
      EnrichmentType = undefined,
    >() => GeneratorsMapContainer<EnrichmentType>,
  });

  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      schema: JSON.stringify({
        ...minimalOas,
        components: { schemas: { User: { type: "string" } } },
      }),
    }),
  });

  assertEquals(res.status, 200);
  const body = await res.json();
  // The parse line comes first, at INFO.
  const line = body.logs.find((logLine: LogLine) => logLine.level === "ERROR");
  assertEquals(line.message, "modelGen failed");
  assertEquals(line.trail.endsWith(":generate:modelGen:User:variant:main"), true);
  assertEquals(line.error.stack.startsWith("Error: modelGen failed"), true);
  assertEquals("logs" in body.manifest, false);
});

Deno.test("POST /artifacts - returns a generator's INFO lines but not its DEBUG lines", async () => {
  const modelGen = toModelEntry<Enrichments>({
    id: "modelGen",
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    transform({ context, ref }: TransformModelArgs): void {
      context.logger.debug(`debug ${ref.refName}`);
      context.logger.info(`info ${ref.refName}`);
    },
  });
  const app = createServer({
    toGeneratorConfigMap: (() => ({ modelGen })) as <
      EnrichmentType = undefined,
    >() => GeneratorsMapContainer<EnrichmentType>,
  });

  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      schema: JSON.stringify({
        ...minimalOas,
        components: { schemas: { User: { type: "string" } } },
      }),
    }),
  });

  assertEquals(res.status, 200);
  const body = await res.json();
  const messages = body.logs.map((line: { message: string }) => line.message);
  assertEquals(messages.includes("debug User"), false);
  const infoLine = body.logs.find((line: { message: string }) =>
    line.message === "info User"
  );
  assertExists(infoLine);
  assertEquals(infoLine.level, "INFO");
  assertEquals(
    infoLine.trail.endsWith(":generate:modelGen:User:variant:main"),
    true,
  );
});

Deno.test("POST /artifacts - returns parse issues at their own level, without debug issues", async () => {
  const app = mkApp();
  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      schema: JSON.stringify({
        ...minimalOas,
        openapi: "3.1.0",
        components: {
          schemas: {
            // `minLength` must be a number: an `error` issue.
            A: { type: "string", minLength: "oops" },
            // An unknown keyword: a `warning` issue.
            B: { type: "string", bogus: true },
            // A number format outside core's vocabulary: a `debug` issue.
            Price: { type: "number", format: "decimal" },
          },
        },
      }),
    }),
  });

  assertEquals(res.status, 200);
  const body = await res.json();
  const issueTypes = body.manifest.parseIssues.map((
    issue: { level: string; type: string },
  ) => [issue.level, issue.type]);
  assertEquals(issueTypes, [
    ["error", "INVALID_SCHEMA"],
    ["warning", "UNEXPECTED_PROPERTY"],
    ["debug", "INVALID_FORMAT"],
  ]);

  const toLineFor = (issueType: string) =>
    body.logs.find((line: { message: string }) =>
      line.message.includes(issueType)
    );
  const errorLine = toLineFor("INVALID_SCHEMA");
  assertExists(errorLine);
  assertEquals(errorLine.level, "ERROR");
  assertEquals("trail" in errorLine, false);
  assertEquals(
    errorLine.message.startsWith("INVALID_SCHEMA at #/components/schemas/A"),
    true,
  );
  assertEquals(errorLine.issue, {
    type: "INVALID_SCHEMA",
    level: "error",
    location: body.manifest.parseIssues[0].location,
    parent: '{"type":"string","minLength":"oops"}',
  });
  const warningLine = toLineFor("UNEXPECTED_PROPERTY");
  assertExists(warningLine);
  assertEquals(warningLine.level, "WARN");
  assertEquals(toLineFor("INVALID_FORMAT"), undefined);
});

Deno.test("GET /generators - lists configured generator IDs", async () => {
  const modelGen = toModelEntry<Enrichments>({
    id: "modelGen",
    toEnrichmentSchema: () => emptyEnrichmentSchema,
    transform(_args: TransformModelArgs): void {},
  });
  const app = createServer({
    toGeneratorConfigMap: (() => ({ modelGen })) as <
      EnrichmentType = undefined,
    >() => GeneratorsMapContainer<EnrichmentType>,
  });

  const res = await app.request("/generators");
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.generators, ["modelGen"]);
});

Deno.test("POST /descriptors - returns one descriptor per generator", async () => {
  type Enrichment = { coerce?: boolean };
  const modelGen = toModelEntry<Enrichment>({
    id: "modelGen",
    toEnrichmentSchema: () => v.object({ coerce: v.optional(v.boolean()) }),
    transform(_args: TransformModelArgs): void {},
  });
  const app = createServer({
    toGeneratorConfigMap: (() => ({ modelGen })) as <
      EnrichmentType = undefined,
    >() => GeneratorsMapContainer<EnrichmentType>,
  });

  const res = await app.request("/descriptors", { method: "POST" });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.descriptors.length, 1);
  assertEquals(body.descriptors[0].generator, "modelGen");
  assertEquals(body.descriptors[0].subjectType, "model");
  // The `coerce` boolean maps to a `toggle` field.
  assertEquals(body.descriptors[0].fields[0].key, "coerce");
  assertEquals(body.descriptors[0].fields[0].type, "toggle");
});

Deno.test("POST /config-schema - the settings of each generator, at the subjects that it supports", async () => {
  type Enrichment = { subject?: { name?: string }; generator?: undefined; stack?: undefined };
  const modelGen = toModelEntry<Enrichment>({
    id: "modelGen",
    toEnrichmentSchema: () =>
      v.object({
        subject: v.optional(
          v.object({ name: v.optional(v.pipe(v.string(), v.description("The name of the model."))) }),
        ),
        generator: v.undefined(),
        stack: v.undefined(),
      }),
    transform(_args: TransformModelArgs): void {},
  });
  const app = createServer({
    toGeneratorConfigMap: (() => ({ modelGen })) as <
      EnrichmentType = undefined,
    >() => GeneratorsMapContainer<EnrichmentType>,
  });

  const res = await app.request("/config-schema", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      schema: JSON.stringify({
        ...minimalOas,
        components: { schemas: { Pet: { type: "object" } } },
      }),
    }),
  });

  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.parseIssues, []);

  const generator = body.configSchema.properties.settings.properties.enrichments.properties.modelGen;
  assertEquals(Object.keys(generator.properties), ["Pet"]);
  assertEquals(JSON.stringify(body.configSchema).includes("The name of the model."), true);
});

Deno.test("POST /config-schema - the enrichments of the request do not change the schema, and a failed pass says RUN_FAILED", async () => {
  type Enrichment = { subject?: { hidden?: boolean }; generator?: undefined; stack?: undefined };
  const schema = v.object({
    subject: v.optional(v.object({ hidden: v.optional(v.boolean()) })),
    generator: v.undefined(),
    stack: v.undefined(),
  });
  const toApp = (isSupported: () => boolean) =>
    createServer({
      toGeneratorConfigMap: (() => ({
        modelGen: toModelEntry<Enrichment>({
          id: "modelGen",
          toEnrichmentSchema: () => schema,
          isSupported,
          transform(_args: TransformModelArgs): void {},
        }),
      })) as <EnrichmentType = undefined>() => GeneratorsMapContainer<EnrichmentType>,
    });
  const post = (app: ReturnType<typeof createServer>, clientSettings: unknown) =>
    app.request("/config-schema", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        schema: JSON.stringify({ ...minimalOas, components: { schemas: { Pet: { type: "object" } } } }),
        clientSettings,
      }),
    });

  const plain = await (await post(toApp(() => true), { basePath: "./src" })).json();
  const withEnrichments = await (await post(toApp(() => true), {
    basePath: "./src",
    skip: ["modelGen"],
    enrichments: { modelGen: { Pet: { main: { hidden: "not a boolean" } } } },
  })).json();

  assertEquals(withEnrichments.parseIssues, []);
  assertEquals(withEnrichments.configSchema, plain.configSchema);

  const failed = await (await post(
    toApp(() => {
      throw new Error("isSupported failed");
    }),
    { basePath: "./src" },
  )).json();

  assertEquals(failed.parseIssues.map((issue: { type: string }) => issue.type), ["RUN_FAILED"]);
  assertEquals(
    Object.keys(failed.configSchema.properties.settings.properties.enrichments.properties.modelGen.properties ?? {}),
    [],
  );
});

Deno.test("POST /config-schema - a body with no schema is refused, as on /subjects", async () => {
  const res = await mkApp().request("/config-schema", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });

  assertEquals(res.status, 400);
});

Deno.test("POST /enrichment-defaults - empty generator map returns empty defaults", async () => {
  const app = mkApp();
  const res = await app.request("/enrichment-defaults", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      protocol: "oas",
      schema: JSON.stringify(minimalOas),
    }),
  });

  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.enrichmentDefaults, {});
  assertEquals(body.parseIssues, []);
});

Deno.test("POST /enrichment-defaults - returns seeded defaults per supported subject", async () => {
  type Enrichment = {
    subject?: { note?: string };
    generator?: undefined;
    stack?: undefined;
  };
  const modelGen = toModelEntry<Enrichment>({
    id: "modelGen",
    toEnrichmentSchema: () =>
      v.object({
        subject: v.optional(v.object({ note: v.optional(v.string()) })),
        generator: v.undefined(),
        stack: v.undefined(),
      }),
    transform(_args: TransformModelArgs): void {},
    toEnrichmentDefaults: ({ ref }) => ({
      subject: { note: `model ${ref.refName}` },
      generator: undefined,
      stack: undefined,
    }),
  });
  const app = createServer({
    toGeneratorConfigMap: (() => ({ modelGen })) as <
      EnrichmentType = undefined,
    >() => GeneratorsMapContainer<EnrichmentType>,
  });

  const oasWithModel = {
    openapi: "3.0.0",
    info: { title: "Test", version: "1.0.0" },
    paths: {},
    components: { schemas: { Widget: { type: "object" } } },
  };

  const res = await app.request("/enrichment-defaults", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      protocol: "oas",
      schema: JSON.stringify(oasWithModel),
    }),
  });

  assertEquals(res.status, 200);
  const body = await res.json();
  // Keyed by the `enrichments` config routing: `[id][refName]['main']`.
  assertEquals(body.enrichmentDefaults, {
    modelGen: { Widget: { main: { note: "model Widget" } } },
  });
});

/** Run `body` with `globalThis.fetch` replaced — the server fetches `source`
 *  URLs through it, so tests need no network access. */
const withStubbedFetch = async (
  stub: (input: URL | RequestInfo) => Response | Promise<Response>,
  body: () => Promise<void>,
) => {
  const original = globalThis.fetch;
  globalThis.fetch =
    ((input: URL | RequestInfo) =>
      Promise.resolve(stub(input))) as typeof fetch;
  try {
    await body();
  } finally {
    globalThis.fetch = original;
  }
};

Deno.test("POST /artifacts - fetches a source URL and echoes the resolved source", async () => {
  const requested: string[] = [];
  await withStubbedFetch(
    (input) => {
      requested.push(String(input));
      return new Response(JSON.stringify(minimalOas), { status: 200 });
    },
    async () => {
      const app = mkApp();
      const res = await app.request("/artifacts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "https://example.com/openapi.json" }),
      });

      assertEquals(res.status, 200);
      const body = await res.json();
      assertExists(body.artifacts);
      assertExists(body.manifest);
      assertEquals(requested, ["https://example.com/openapi.json"]);
      // The reproducibility receipt: requested URL, final URL (a constructed
      // Response has no url, so it falls back to the requested one), digest.
      assertEquals(body.source.url, "https://example.com/openapi.json");
      assertEquals(body.source.resolvedUrl, "https://example.com/openapi.json");
      assertEquals(body.source.digest.startsWith("sha256:"), true);
    },
  );
});

Deno.test("POST /artifacts - non-2xx source returns a structured 422", async () => {
  await withStubbedFetch(
    () => new Response("nope", { status: 404, statusText: "Not Found" }),
    async () => {
      const app = mkApp();
      const res = await app.request("/artifacts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "https://example.com/missing.json" }),
      });

      assertEquals(res.status, 422);
      const body = await res.json();
      assertEquals(body.error, "source_fetch_failed");
      assertEquals(body.message.includes("404"), true);
    },
  );
});

Deno.test("POST /artifacts - unreachable source returns a structured 422", async () => {
  await withStubbedFetch(
    () => {
      throw new TypeError("connection refused");
    },
    async () => {
      const app = mkApp();
      const res = await app.request("/artifacts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "https://example.com/openapi.json" }),
      });

      assertEquals(res.status, 422);
      const body = await res.json();
      assertEquals(body.error, "source_fetch_failed");
    },
  );
});

/** A body that streams past the 20MB cap without declaring a
 *  `content-length`, so the cap is enforced mid-stream. */
const oversizedBody = (): ReadableStream<Uint8Array> => {
  const megabyte = new Uint8Array(1024 * 1024);
  let sent = 0;
  return new ReadableStream({
    pull(controller) {
      controller.enqueue(megabyte);
      sent += 1;
      if (sent > 25) controller.close();
    },
  });
};

Deno.test("POST /artifacts - an oversized source returns a structured 422", async () => {
  await withStubbedFetch(
    () => new Response(oversizedBody(), { status: 200 }),
    async () => {
      const app = mkApp();
      const res = await app.request("/artifacts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "https://example.com/huge.yaml" }),
      });

      // The cap is hit while reading, where the stream is locked by the
      // reader — a plain `body.cancel()` there throws and would surface as
      // a 500 carrying "Cannot cancel a locked ReadableStream".
      assertEquals(res.status, 422);
      const body = await res.json();
      assertEquals(body.error, "source_fetch_failed");
      assertStringIncludes(body.message, "limit");
    },
  );
});

Deno.test("POST /artifacts - a mid-stream body failure returns a structured 422", async () => {
  await withStubbedFetch(
    () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode("{"));
            controller.error(new Error("connection reset"));
          },
        }),
        { status: 200 },
      ),
    async () => {
      const app = mkApp();
      const res = await app.request("/artifacts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "https://example.com/slow.json" }),
      });

      // `fetch` resolves on headers, so a body that fails afterwards (read
      // timeout, reset connection) is still a source-fetch failure.
      assertEquals(res.status, 422);
      assertEquals((await res.json()).error, "source_fetch_failed");
    },
  );
});

Deno.test("POST /artifacts - an HTML page from a source is a 422", async () => {
  await withStubbedFetch(
    () =>
      new Response("<!doctype html><html><body>Sign in</body></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    async () => {
      const app = mkApp();
      const res = await app.request("/artifacts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "https://example.com/openapi.json" }),
      });

      // A source behind an SSO/CDN wall answers 200 text/html. YAML reads
      // that as a plain scalar, so nothing throws — it must still be a 422.
      assertEquals(res.status, 422);
      assertEquals((await res.json()).error, "invalid_schema");
    },
  );
});

Deno.test("POST /artifacts - an HTML page with explicit protocol=oas is a 422", async () => {
  await withStubbedFetch(
    () =>
      new Response("<!doctype html><html><body>Sign in</body></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    async () => {
      const app = mkApp();
      const res = await app.request("/artifacts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          source: "https://example.com/openapi.json",
          protocol: "oas",
        }),
      });

      // The same page is a 422 with `protocol` omitted; passing `protocol`
      // holds the same contract.
      assertEquals(res.status, 422);
      assertEquals((await res.json()).error, "invalid_schema");
    },
  );
});

Deno.test("POST /artifacts - a whole-body validation issue omits `path`", async () => {
  const app = mkApp();
  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ protocol: "oas" }),
  });

  assertEquals(res.status, 400);
  const body = await res.json();
  // The exactly-one rule is a whole-body check, so valibot has no dot path
  // for it. The published contract declares `path` an optional string, so the
  // key is omitted — emitting `null` made a legitimate 400 fail validation in
  // a client generated from that contract.
  assertEquals(body.issues.length > 0, true);
  assertEquals("path" in body.issues[0], false);
  assertEquals(typeof body.issues[0].message, "string");
});

Deno.test("POST /artifacts - a field-level validation issue keeps `path`", async () => {
  const app = mkApp();
  const res = await app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ schema: JSON.stringify(minimalOas), protocol: "nope" }),
  });

  assertEquals(res.status, 400);
  const body = await res.json();
  assertEquals(body.issues[0].path, "protocol");
});

Deno.test("POST /artifacts - rejects a source pointing at a private address", async () => {
  await withStubbedFetch(
    () => {
      throw new Error("fetch must not be attempted");
    },
    async () => {
      const app = mkApp();
      const res = await app.request("/artifacts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          source: "http://169.254.169.254/latest/meta-data/",
        }),
      });

      assertEquals(res.status, 422);
      const body = await res.json();
      assertEquals(body.error, "source_fetch_failed");
      assertStringIncludes(body.message, "private address");
    },
  );
});

Deno.test("POST /artifacts - rejects a redirect into a private address", async () => {
  const requested: string[] = [];
  await withStubbedFetch(
    (input) => {
      requested.push(String(input));
      return new Response(null, {
        status: 302,
        headers: { location: "http://localhost:8080/internal/config" },
      });
    },
    async () => {
      const app = mkApp();
      const res = await app.request("/artifacts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "https://example.com/openapi.json" }),
      });

      // Every hop is checked, so a public-looking URL cannot redirect its
      // way onto the deployment's own network.
      assertEquals(res.status, 422);
      assertStringIncludes((await res.json()).message, "private address");
      assertEquals(requested, ["https://example.com/openapi.json"]);
    },
  );
});

Deno.test("POST /artifacts - follows a redirect and reports the final URL", async () => {
  await withStubbedFetch(
    (input) =>
      String(input) === "https://example.com/openapi.json"
        ? new Response(null, {
          status: 302,
          headers: { location: "/v1/openapi.json" },
        })
        : new Response(JSON.stringify(minimalOas), { status: 200 }),
    async () => {
      const app = mkApp();
      const res = await app.request("/artifacts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "https://example.com/openapi.json" }),
      });

      assertEquals(res.status, 200);
      const body = await res.json();
      assertEquals(body.source.url, "https://example.com/openapi.json");
      assertEquals(body.source.resolvedUrl, "https://example.com/v1/openapi.json");
    },
  );
});

Deno.test("POST /subjects - accepts a source URL", async () => {
  await withStubbedFetch(
    () => new Response(JSON.stringify(minimalOas), { status: 200 }),
    async () => {
      const app = mkApp();
      const res = await app.request("/subjects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "https://example.com/openapi.json" }),
      });

      assertEquals(res.status, 200);
      const body = await res.json();
      assertExists(body.subjects);
      assertEquals(body.parseIssues, []);
    },
  );
});

Deno.test("POST /to-v3-json - accepts a source URL", async () => {
  await withStubbedFetch(
    () => new Response(JSON.stringify(minimalOas), { status: 200 }),
    async () => {
      const app = mkApp();
      const res = await app.request("/to-v3-json", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "https://example.com/openapi.json" }),
      });

      assertEquals(res.status, 200);
      const body = await res.json();
      assertEquals(body.schema.openapi, "3.0.0");
    },
  );
});

Deno.test("POST /to-v3-json - converts OpenAPI source to v3 JSON", async () => {
  const app = mkApp();
  const res = await app.request("/to-v3-json", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ schema: JSON.stringify(minimalOas) }),
  });

  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals(body.schema.openapi, "3.0.0");
});

Deno.test("a SyntaxError raised below a route stays a 500", async () => {
  const app = createServer({
    toGeneratorConfigMap: () => {
      // Stands in for a generator that `JSON.parse`s a malformed `x-`
      // extension value: the request body was fine, so reporting this as
      // "Request body is not valid JSON" would send the caller to debug the
      // wrong thing — and a 4xx tells them it is theirs to fix.
      throw new SyntaxError("Unexpected end of JSON input");
    },
  });

  const res = await app.request("/generators");
  assertEquals(res.status, 500);
  assertEquals((await res.json()).error, "internal_error");
});

Deno.test("a 500 does not echo the error to an anonymous caller", async () => {
  const app = createServer({
    toGeneratorConfigMap: () => {
      throw new Error(
        "No such file or directory (os error 2), open '/Users/someone/work/stack/.skmtc/foo/config.json'",
      );
    },
  });

  const res = await app.request("/generators");
  assertEquals(res.status, 500);
  const body = await res.json();
  // The routes are unauthenticated, and an uncaught message can carry host
  // paths and internal hostnames. `console.error` above puts the whole error
  // in the deployment logs; the response carries only the shape.
  assertEquals(body, {
    error: "internal_error",
    message: "The server failed to complete the request.",
  });
});

Deno.test("GET / - markdown for curl, HTML for a browser", async () => {
  const app = mkApp();

  const markdown = await app.request("/");
  assertEquals(markdown.status, 200);
  assertStringIncludes(
    markdown.headers.get("content-type") ?? "",
    "text/markdown",
  );
  assertStringIncludes(await markdown.text(), "# skmtc stack server");

  const html = await app.request("/", { headers: { accept: "text/html" } });
  assertEquals(html.status, 200);
  assertStringIncludes(await html.text(), "<!doctype html>");
});

Deno.test("GET /index.md and /llms.txt - serve the markdown contract", async () => {
  const app = mkApp();
  for (const path of ["/index.md", "/llms.txt"]) {
    const res = await app.request(path, { headers: { accept: "text/html" } });
    assertEquals(res.status, 200);
    // Unconditional markdown — the Accept header does not apply here.
    assertStringIncludes(await res.text(), "## Endpoints");
  }
});
