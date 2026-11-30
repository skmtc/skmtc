/** What the check reads of a projection class: its id, and its name for the message. */
type ProjectionClass = {
  id: string
  name: string
}

/**
 * A projection has the id of its generator. The base states that id, and the
 * engine reads the generator's enrichments, schema and key with it. A class
 * that extends the base and sets another id would have one id for its key
 * and another for its enrichments, so the base refuses it.
 *
 * @throws when `projection.id` is not `baseId`.
 */
export const assertProjectionId = (projection: ProjectionClass, baseId: string): void => {
  if (projection.id !== baseId) {
    throw new Error(
      `Projection class '${projection.name}' sets the id '${projection.id}', and its base ` +
        `states '${baseId}'. A projection has the id of its generator: do not set an id on ` +
        `the class. For a projection of another generator, call the base factory with that id.`
    )
  }
}
