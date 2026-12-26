/**
 * Runs `steps` to its end, and returns what it returns. `onStep` gets each
 * step. An error that it throws goes to `steps` where it is paused, so
 * `steps` handles it as an error of its own.
 */
export const runToEnd = <Step, Result>(
  steps: Generator<Step, Result, void>,
  onStep?: (step: Step) => void
): Result => {
  const toNext = (step: Step): IteratorResult<Step, Result> => {
    try {
      onStep?.(step)
    } catch (error) {
      return steps.throw(error)
    }

    return steps.next()
  }

  let current = steps.next()

  while (!current.done) {
    current = toNext(current.value)
  }

  return current.value
}
