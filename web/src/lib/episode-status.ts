import { queryOptions } from "@tanstack/react-query";
import { api, client } from "./api";
import type { Episode, Library } from "./types";

export function isVideo(e: Episode, download?: Library["offline"][string]) {
  // Matched YouTube episodes store the original podcast audio offline.
  if (download?.video !== undefined) return download.video;
  if (download && e.YouTubeURL) return false;
  return !!(e.Video || e.YouTube || e.YouTubeURL || e.VideoURL);
}

// Rows mount together. Share one local request while caching by episode URL
// so switching lists or reordering a page doesn't re-read the same files.
type Batch = { keys: string[]; result: Promise<Record<string, boolean>> };
let pending: Batch | undefined;
function readStatus(key: string) {
  if (!pending || pending.keys.length >= 64) {
    const keys: string[] = [];
    const result = Promise.resolve().then(() => {
      if (pending?.keys === keys) pending = undefined;
      return api("captionStatus", { keys });
    });
    pending = { keys, result };
  }
  pending.keys.push(key);
  return pending.result.then((flags) => flags?.[key] ?? null);
}
export const captionOptions = (key: string) =>
  queryOptions({
    queryKey: ["captionStatus", key],
    queryFn: () => readStatus(key),
    staleTime: Infinity,
  });

export function rememberCaptions(key: string, available: boolean) {
  const { queryKey } = captionOptions(key);
  // A read started before import or transcription must not replace newer data.
  void client.cancelQueries({ queryKey, exact: true });
  client.setQueryData(queryKey, available);
}
