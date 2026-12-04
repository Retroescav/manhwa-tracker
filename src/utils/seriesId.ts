/** Accept exact decimal text or an integer that survived JSON parsing safely. */
export function seriesId(value: unknown): string {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
    return String(value)
  }
  if (typeof value === 'string' && /^[1-9][0-9]*$/.test(value)) {
    return value
  }
  throw new Error('Expected an exact positive decimal series ID')
}
