import { Worker } from 'node:worker_threads'
import { match } from 'ts-pattern'
import { responseSchema, type LintOutcome, type LintRequest, type LoadedFile, type SourceFile } from '@/protocol'

/** Where the linter's files are, and how long one document may take. */
export type LinterOptions = {
  workerPath: string
  wasmPath: string
  timeLimitMs: number
}

/** A document to lint. */
export type LintArgs = {
  document: SourceFile
  ruleset?: SourceFile
  /** Reads the files that the document and the ruleset refer to. */
  load: (paths: string[]) => Promise<LoadedFile[]>
}

/** A document waiting for the worker, or in it. */
type Job = {
  args: LintArgs
  finish: (outcome: LintOutcome) => void
}

/** The job in the worker, and the timer that stops it. */
type RunningJob = {
  id: number
  job: Job
  timer: NodeJS.Timeout
}

/** A finished job's id and outcome. */
type FinishArgs = {
  id: number
  outcome: LintOutcome
}

/** The files a job asks for. */
type LoadArgs = {
  id: number
  paths: string[]
}

/**
 * Lints documents in a worker thread, in the order they come.
 *
 * The worker is stopped when a document takes too long: a `pattern` in it
 * can take exponential time. The next document gets a new worker.
 */
export class Linter {
  private readonly queue: Job[] = []
  private worker: Worker | undefined
  private running: RunningJob | undefined
  private nextId = 0
  private disposed = false

  constructor(private readonly options: LinterOptions) {}

  lint(args: LintArgs): Promise<LintOutcome> {
    return new Promise((resolve) => {
      this.queue.push({ args, finish: resolve })
      this.runNext()
    })
  }

  dispose(): void {
    this.disposed = true
    this.queue.length = 0
    this.stopWorker()
    if (this.running) clearTimeout(this.running.timer)
    this.running = undefined
  }

  private runNext(): void {
    if (this.running || this.disposed) return
    const job = this.queue.shift()
    if (!job) return

    const id = this.nextId++
    const { timeLimitMs } = this.options
    const timer = setTimeout(() => {
      this.stopWorker()
      this.finish({ id, outcome: { kind: 'stopped', seconds: timeLimitMs / 1000 } })
    }, timeLimitMs)
    this.running = { id, job, timer }

    const { document, ruleset } = job.args
    this.send({ kind: 'lint', id, document, ruleset })
  }

  private send(request: LintRequest): void {
    this.getWorker().postMessage(request)
  }

  private receive(message: unknown): void {
    match(responseSchema.parse(message))
      .with({ kind: 'wanted' }, (wanted) => void this.load(wanted))
      .with({ kind: 'done' }, (done) => this.finish(done))
      .exhaustive()
  }

  private async load({ id, paths }: LoadArgs): Promise<void> {
    if (this.running?.id !== id) return
    const files = await this.running.job.args.load(paths)
    // It may have been stopped meanwhile.
    if (this.running?.id === id) this.send({ kind: 'files', id, files })
  }

  /** Ends the running job. Late answers from a stopped worker have old ids. */
  private finish({ id, outcome }: FinishArgs): void {
    if (this.running?.id !== id) return
    const { job, timer } = this.running
    clearTimeout(timer)
    this.running = undefined
    job.finish(outcome)
    this.runNext()
  }

  private getWorker(): Worker {
    if (this.worker) return this.worker
    const { workerPath, wasmPath } = this.options
    const worker = new Worker(workerPath, { workerData: { wasmPath } })
    worker.on('message', (message: unknown) => this.receive(message))
    // The worker is gone after an error, for example when it has no memory left.
    worker.on('error', (error) => {
      if (this.worker !== worker) return
      this.worker = undefined
      if (this.running) this.finish({ id: this.running.id, outcome: { kind: 'crashed', reason: String(error) } })
    })
    worker.unref()
    this.worker = worker
    return worker
  }

  private stopWorker(): void {
    const worker = this.worker
    this.worker = undefined
    void worker?.terminate()
  }
}
