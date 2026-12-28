// Stand-in for "@/api-client" in unit tests (scripts/run-tests.mjs). A test sets
// `stub.fetch` to answer the request it expects; anything else fails loudly.
type Fetcher = (url: string, init?: unknown) => unknown;

export const stub: { fetch: Fetcher; calls: string[] } = {
  calls: [],
  fetch: (url) => {
    throw new Error(`unexpected API call in a test: ${url}`);
  },
};

export async function customFetch<T>(url: string, init?: unknown): Promise<T> {
  stub.calls.push(url);
  return (await stub.fetch(url, init)) as T;
}

export const apiUrl = (p: string) => p;
