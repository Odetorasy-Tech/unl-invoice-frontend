import { apiUrl } from "@/api-client";

const MARKER = "/api/storage/public-objects/";

/**
 * Signatures and profile pictures are stored with the API's own address. Loaded through the
 * app's address instead (Netlify passes /api to the API), so the login cookie goes with the
 * request: signatures are only given to logged-in users.
 */
export function assetUrl(url: string | null | undefined): string {
  if (!url) return "";
  const i = url.indexOf(MARKER);
  return i >= 0 ? apiUrl(url.slice(i)) : url;
}
