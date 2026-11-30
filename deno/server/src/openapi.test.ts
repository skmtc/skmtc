import { assertEquals, assertExists } from "@std/assert";
import { buildOpenApiDocument } from "./openapi.ts";
import { createServer } from "./createServer.ts";

/** Collect every `$ref` string anywhere in the document. */
const collectRefs = (node: unknown, acc: string[] = []): string[] => {
  if (Array.isArray(node)) {
    for (const item of node) collectRefs(item, acc);
  } else if (node !== null && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (key === "$ref" && typeof value === "string") acc.push(value);
      else collectRefs(value, acc);
    }
  }
  return acc;
};

/**
 * Every path the app actually routes, taken from Hono's own route table —
 * NOT a hand-maintained list, which would let a new route ship undocumented.
 * `method: 'ALL'` entries are middleware (the CORS handler), not routes.
 */
const servedPaths = (): string[] => {
  const app = createServer({ toGeneratorConfigMap: () => ({}) });
  return [
    ...new Set(
      app.routes.filter((route) => route.method !== "ALL").map((route) =>
        route.path
      ),
    ),
  ].sort();
};

Deno.test("buildOpenApiDocument - documents every route the server serves", () => {
  const doc = buildOpenApiDocument();
  assertEquals(doc.openapi, "3.1.0");
  assertEquals(Object.keys(doc.paths ?? {}).sort(), servedPaths());
});

Deno.test("buildOpenApiDocument - request bodies are derived from the valibot schemas", () => {
  const doc = buildOpenApiDocument();
  const artifactsRequest = doc.components?.schemas?.ArtifactsRequest;
  // `postArtifactsBody` converts to an object schema carrying both input
  // fields (`schema` inline / `source` URL) — proof the request schema came
  // from the runtime validator, not a hand-written stub.
  assertExists(artifactsRequest);
  const properties = "properties" in artifactsRequest
    ? artifactsRequest.properties ?? {}
    : {};
  assertEquals("schema" in properties, true);
  assertEquals("source" in properties, true);
  assertEquals("protocol" in properties, true);
});

Deno.test("buildOpenApiDocument - the schema-input requests carry the exactly-one rule", () => {
  // `@valibot/to-json-schema` cannot express the pipe's `v.check` and drops
  // it, so without the restore step the contract says an empty body — or one
  // carrying both fields — is valid, while the server answers 400.
  const doc = buildOpenApiDocument();
  for (
    const name of ["ArtifactsRequest", "SchemaInputRequest", "ToV3JsonRequest"]
  ) {
    const schema = doc.components?.schemas?.[name];
    assertExists(schema, name);
    assertEquals("oneOf" in schema ? schema.oneOf : undefined, [
      { required: ["schema"] },
      { required: ["source"] },
    ], name);
  }
});

Deno.test("buildOpenApiDocument - only the body of /artifacts has attribution", () => {
  const doc = buildOpenApiDocument();

  const bodies = Object.entries(doc.paths).flatMap(([path, item]) =>
    collectRefs(item?.post?.requestBody).map((bodyRef) => {
      const schema = doc.components?.schemas
        ?.[bodyRef.replace("#/components/schemas/", "")];
      assertExists(schema, bodyRef);

      return {
        path,
        hasAttribution: "properties" in schema &&
          "attribution" in (schema.properties ?? {}),
      };
    })
  );

  assertEquals(bodies.length > 1, true);
  assertEquals(
    bodies.filter(({ hasAttribution }) => hasAttribution).map(({ path }) =>
      path
    ),
    ["/artifacts"],
  );
});

Deno.test("buildOpenApiDocument - every $ref resolves to a component", () => {
  const doc = buildOpenApiDocument();
  const schemas = new Set(Object.keys(doc.components?.schemas ?? {}));
  const refs = collectRefs(doc);
  assertEquals(refs.length > 0, true);
  const dangling = refs.filter((r) =>
    !schemas.has(r.replace("#/components/schemas/", ""))
  );
  assertEquals(dangling, []);
});

Deno.test("GET /openapi.json - serves the committed contract", async () => {
  const app = createServer({ toGeneratorConfigMap: () => ({}) });
  const res = await app.request("/openapi.json");
  assertEquals(res.status, 200);
  const doc = await res.json();
  assertEquals(doc.openapi, "3.1.0");
  assertEquals(Object.keys(doc.paths).sort(), servedPaths());
});

Deno.test("buildOpenApiDocument - a log line lists the optional issue field", () => {
  const logLineSchema = buildOpenApiDocument().components?.schemas?.LogLine;
  assertExists(logLineSchema);
  assertEquals("properties" in logLineSchema, true);
  const required = "required" in logLineSchema ? logLineSchema.required : [];
  const properties = "properties" in logLineSchema
    ? logLineSchema.properties ?? {}
    : {};
  const issue = properties.issue;
  assertExists(issue);
  assertEquals(required?.includes("issue"), false);
  assertEquals("required" in issue ? issue.required : [], [
    "type",
    "level",
    "location",
  ]);
});

Deno.test("openapi.json - committed artifact is in sync with the source schemas", async () => {
  const committed = await Deno.readTextFile(
    new URL("../openapi.json", import.meta.url),
  );
  const rendered = `${JSON.stringify(buildOpenApiDocument(), null, 2)}\n`;
  // If this fails, run `deno task openapi` and commit the result.
  assertEquals(committed, rendered);
});
