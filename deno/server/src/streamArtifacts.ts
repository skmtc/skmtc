/** The media type that asks `POST /artifacts` for a stream, and its answer's. */
export const ARTIFACT_STREAM_TYPE = "application/x-ndjson";

/** One pull sends the lines it has at this size, or after {@link MAX_WAIT_MS}. */
const MIN_CHUNK_CHARS = 64 * 1024;
const MAX_WAIT_MS = 100;

/** One line of the stream. */
export type ArtifactLine =
  | { type: "file"; path: string; content: string }
  /** The last line of a run that ended: the JSON answer without `artifacts`. */
  | ({ type: "result" } & Record<string, unknown>)
  /** The last line of a run that threw. */
  | { type: "error"; error: "internal_error"; message: string };

/** Gives each file of a run, then the fields of the `result` line. */
export type ArtifactSteps = Generator<
  { path: string; content: string },
  Record<string, unknown>,
  void
>;

const toLine = (line: ArtifactLine): string => `${JSON.stringify(line)}\n`;

type Batch = { text: string; isLast: boolean };

const nextBatch = (steps: ArtifactSteps): Batch => {
  const startedAt = Date.now();
  const lines: string[] = [];
  const size = { chars: 0 };

  try {
    do {
      const step = steps.next();

      if (step.done) {
        lines.push(toLine({ ...step.value, type: "result" }));
        return { text: lines.join(""), isLast: true };
      }

      const { path, content } = step.value;
      const line = toLine({ type: "file", path, content });
      lines.push(line);
      size.chars += line.length;
    } while (
      size.chars < MIN_CHUNK_CHARS && Date.now() - startedAt < MAX_WAIT_MS
    );
  } catch (error) {
    // The status is sent already, so the last line says that the run failed.
    // As in `onError`: the log gets the error, the caller a fixed message.
    console.error(error);
    lines.push(toLine({
      type: "error",
      error: "internal_error",
      message: "The server failed to complete the request.",
    }));
    return { text: lines.join(""), isLast: true };
  }

  return { text: lines.join(""), isLast: false };
};

/** A run does not wait for anything. Without a turn of the event loop between
 *  two chunks, the server writes none of them, and sees no client leave, until
 *  the run ends. */
const nextTurn = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

/**
 * A run as lines of JSON: a `file` line for each file, sent before the run
 * makes the files after it, and one last line. A stream with no `result` line
 * is not a complete run, and its reader must drop the files.
 *
 * The run waits while the reader does not read, and stops when it cancels.
 */
export const streamArtifacts = (
  steps: ArtifactSteps,
): ReadableStream<Uint8Array> => {
  const encoder = new TextEncoder();
  const reader = { hasLeft: false };

  return new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      await nextTurn();
      if (reader.hasLeft) return;

      const { text, isLast } = nextBatch(steps);
      controller.enqueue(encoder.encode(text));
      if (isLast) controller.close();
    },
    cancel: () => {
      reader.hasLeft = true;
      steps.return({});
    },
  });
};
