import { readApiBaseUrl } from "../lib/api";

/** An absolute URL on this app's API, as the video model and media elements need. */
export function apiUrl(path: string): string {
  return new URL(`${readApiBaseUrl()}${path}`, window.location.origin).href;
}
