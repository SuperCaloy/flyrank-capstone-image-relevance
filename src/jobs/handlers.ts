import type { JobItem } from "./queue.js";
import type { ItemHandler } from "./worker-loop.js";

export function createJobHandlers(deps: {
  processTagImageItem: ItemHandler;
  processEmbedImageItem: ItemHandler;
  processEmbedPostItem: ItemHandler;
}): Record<JobItem["stage"], ItemHandler> {
  return {
    tag_image: deps.processTagImageItem,
    embed_image: deps.processEmbedImageItem,
    embed_post: deps.processEmbedPostItem
  };
}
