/**
 * `fetch` that gives up after `ms` (rejecting with the TimeoutError of AbortSignal.timeout), for the Supabase clients:
 * an outage must fail a request quickly instead of holding the function until the platform kills it.
 */
export function timedFetch(ms: number): (input: RequestInfo | URL, init?: RequestInit) => Promise<Response> {
  return (input, init) => {
    const timeout = AbortSignal.timeout(ms);
    const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
    return fetch(input, { ...init, signal });
  };
}
