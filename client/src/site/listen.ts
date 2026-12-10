// Listener bookkeeping for the site's behaviors: bind a list, get back the one
// function that unbinds all of it, so nothing a behavior added outlives it.

export type Binding = readonly [EventTarget, string, EventListener];

/** Add every listener; return the function that removes them all. */
export function listen(bindings: readonly Binding[]): () => void {
  for (const [t, type, fn] of bindings) t.addEventListener(type, fn);
  return () => {
    for (const [t, type, fn] of bindings) t.removeEventListener(type, fn);
  };
}
