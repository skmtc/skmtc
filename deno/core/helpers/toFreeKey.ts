/**
 * The first of `wanted`, `wanted2`, `wanted3`, … that `isTaken` does not
 * take: the counter that a second component schema with one name gets.
 */
export const toFreeKey = (wanted: string, isTaken: (key: string) => boolean, count = 1): string => {
  const key = count === 1 ? wanted : `${wanted}${count}`

  return isTaken(key) ? toFreeKey(wanted, isTaken, count + 1) : key
}
