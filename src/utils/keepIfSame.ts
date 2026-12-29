/** setState updater: keep the old object when polled data is unchanged, so React skips the re-render. */
export function keepIfSame<T>(next: T) {
  return (previous: T): T => (JSON.stringify(previous) === JSON.stringify(next) ? previous : next)
}
