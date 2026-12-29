import { assert, assertEquals, assertExists } from "@std/assert";
import {
  emptyEnrichmentSchema,
  toModelEntry,
  toModelProjectionBase,
  toSchemaComponentRef,
} from "@skmtc/core";
import type {
  Enrichments,
  GeneratorsMapContainer,
  RefName,
  TransformModelArgs,
} from "@skmtc/core";
import type { Formatter } from "@skmtc/format/types";
import { PlainSnippet } from "./plainLang.test-support.ts";
import { createServer } from "./createServer.ts";
import { streamArtifacts } from "./streamArtifacts.ts";
import type { ArtifactLine, ArtifactSteps } from "./streamArtifacts.ts";

/** `POST /artifacts` with `Accept: application/x-ndjson`. */

const ShapeBase = toModelProjectionBase<Enrichments>(PlainSnippet, {
  id: "shapes",
  toIdentifierName: ({ ref }) => `${ref.refName}Shape`,
  toIdentifierType: () => ({ type: "entity" }),
  toExportPath: ({ ref, toWorkspacePath }) =>
    toWorkspacePath(`@/shapes/${ref.refName}.txt`),
});

class Shape extends ShapeBase {
  override toString(): string {
    return `shape of ${this.ref.refName}`;
  }
}

const shapes = toModelEntry<Enrichments>({
  id: "shapes",
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  projections: [Shape],
  transform({ context, ref }: TransformModelArgs): void {
    context.insert({ projection: Shape, ref });
  },
});

/** Lists no projection. For the last model, it inserts the shape of the first. */
const unlisted = toModelEntry<Enrichments>({
  id: "unlisted",
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  transform({ context, ref }: TransformModelArgs): void {
    if (ref.refName === "Zed") {
      context.insert({
        projection: Shape,
        ref: toSchemaComponentRef("Tag" as RefName),
      });
    }
  },
});

const schema = JSON.stringify({
  openapi: "3.0.0",
  info: { title: "Test", version: "1.0.0" },
  paths: {},
  components: {
    schemas: { Tag: { type: "string" }, Zed: { type: "string" } },
  },
});

const toApp = (
  generators: GeneratorsMapContainer<Enrichments>,
  formatter?: Formatter,
) =>
  createServer({
    toGeneratorConfigMap: (() => generators) as <
      EnrichmentType = undefined,
    >() => GeneratorsMapContainer<EnrichmentType>,
    formatter,
  });

const post = (
  app: ReturnType<typeof createServer>,
  accept: string,
  fields: Record<string, unknown> = {},
) =>
  app.request("/artifacts", {
    method: "POST",
    headers: { "content-type": "application/json", accept },
    body: JSON.stringify({ schema, ...fields }),
  });

const NDJSON = "application/x-ndjson";

// deno-lint-ignore no-explicit-any -- the lines of an answer, read by tests.
const toLines = (text: string): any[] =>
  text.trimEnd().split("\n").map((line) => JSON.parse(line));

const toFiles = (lines: { type: string; path: string; content: string }[]) =>
  Object.fromEntries(
    lines.filter(({ type }) => type === "file").map((
      { path, content },
    ) => [path, content]),
  );

Deno.test("a stream has the files of the JSON answer, then its other fields in the last line", async () => {
  const app = toApp({ shapes });
  const json = await (await post(app, "application/json")).json();
  const response = await post(app, NDJSON);

  assertEquals(response.status, 200);
  assertEquals(response.headers.get("content-type"), NDJSON);

  const lines = toLines(await response.text());
  const last = lines.at(-1);

  assertEquals(toFiles(lines), json.artifacts);
  assertEquals(lines.map(({ type }) => type), ["file", "file", "result"]);
  assertEquals(last.manifest.files, json.manifest.files);
  assertExists(last.logs);
  assertEquals("sidecars" in last, false);
});

Deno.test("a stream with attribution has the sidecars and the map in its last line", async () => {
  const response = await post(toApp({ shapes }), NDJSON, { attribution: true });
  const last = toLines(await response.text()).at(-1);

  assertEquals(Object.keys(last.sidecars).length, 2);
  assertEquals(last.generationMap.length, 2);
});

Deno.test("a stream has the files as the formatter gave them", async () => {
  const upper: Formatter = ({ files }) =>
    Promise.resolve({
      files: Object.fromEntries(
        Object.entries(files).map((
          [path, content],
        ) => [path, content.toUpperCase()]),
      ),
      warnings: [],
    });
  const app = toApp({ shapes }, upper);
  const json = await (await post(app, "application/json")).json();
  const lines = toLines(await (await post(app, NDJSON)).text());

  assertEquals(toFiles(lines), json.artifacts);
  assertEquals(lines.at(-1).formatWarnings, []);
});

Deno.test("the answer is JSON unless the request asks for a stream", async () => {
  const app = toApp({ shapes });

  for (const accept of ["*/*", "application/json", "text/html"]) {
    const response = await post(app, accept);
    const body = await response.json();
    assertEquals(Object.keys(body.artifacts).length, 2, accept);
  }
});

Deno.test("a run that fails after it gave a file says so in the last line", async () => {
  const response = await post(toApp({ shapes, unlisted }), NDJSON);
  const lines = toLines(await response.text());
  const last = lines.at(-1);

  assertEquals(lines[0].type, "file");
  assertEquals(last.type, "result");
  assert(
    last.manifest.parseIssues.some((
      { type }: { type: string },
    ) => type === "RUN_FAILED"),
  );
});

Deno.test("a request that cannot start is refused with a status, not in a stream", async () => {
  const response = await post(toApp({ shapes }), NDJSON, { schema: "{" });

  assertEquals(response.status, 422);
  assertEquals((await response.json()).error, "invalid_schema");
});

const file = (path: string, content = "text") => ({ path, content });

const read = async (stream: ReadableStream<Uint8Array>) =>
  toLines(await new Response(stream).text()) as ArtifactLine[];

// The point of the stream: a run that made every file first would hold them back.
Deno.test("the run stops after a chunk until the reader takes it", async () => {
  const made: number[] = [];
  function* steps(): ArtifactSteps {
    for (const index of [0, 1, 2, 3, 4]) {
      made.push(index);
      yield file(`${index}`, "x".repeat(70_000));
    }
    return {};
  }

  const reader = streamArtifacts(steps()).getReader();
  const first = await reader.read();

  assertExists(first.value);
  assertEquals(toLines(new TextDecoder().decode(first.value))[0].path, "0");
  assert(made.length < 5, `made ${made.length} files`);

  await reader.cancel();
});

Deno.test("a reader that cancels ends the run", async () => {
  const state = { ended: false };
  function* steps(): ArtifactSteps {
    try {
      while (true) yield file("a", "x".repeat(70_000));
    } finally {
      state.ended = true;
    }
  }

  const reader = streamArtifacts(steps()).getReader();
  await reader.read();
  await reader.cancel();

  assertEquals(state.ended, true);
});

Deno.test("a run that throws ends with an error line and no detail of the error", async () => {
  function* steps(): ArtifactSteps {
    yield file("a");
    throw new Error("/private/path");
  }

  assertEquals(await read(streamArtifacts(steps())), [
    { type: "file", path: "a", content: "text" },
    {
      type: "error",
      error: "internal_error",
      message: "The server failed to complete the request.",
    },
  ]);
});

Deno.test("streamArtifacts reaches a client over a socket during the run", async () => {
  const made: string[] = [];

  function* toSteps(): ArtifactSteps {
    for (const path of ["a", "b", "c", "d", "e", "f"]) {
      made.push(path);
      yield { path, content: "" };
      // Longer than the wait of one chunk, so that each file has its own.
      const end = Date.now() + 120;
      while (Date.now() < end) { /* a run does not wait for anything */ }
    }
    return {};
  }

  const server = Deno.serve(
    { port: 0, hostname: "127.0.0.1", onListen: () => {} },
    () => new Response(streamArtifacts(toSteps())),
  );

  const response = await fetch(`http://127.0.0.1:${server.addr.port}`);
  const reader = response.body?.getReader();
  assertExists(reader);
  await reader.read();

  assert(made.length < 6, `the run made ${made.length} files before the first`);

  await reader.cancel();
  await server.shutdown();

  assert(made.length < 6, "the run went on after the client left");
});
