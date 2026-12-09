export const crossProduct = <First, Second>(a: First[], b: Second[]): [First, Second][] => {
  return a.reduce<[First, Second][]>((acc, x) => [...acc, ...b.map((y): [First, Second] => [x, y])], [])
}
