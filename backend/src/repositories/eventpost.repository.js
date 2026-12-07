import { EventPost } from "../models/eventpost.model.js";
import { getLegacyEventTimeCutoff, LEGACY_EVENT_TIME_PATTERN } from "../utils/eventTime.js";

const createEventPost = async (payload) => EventPost.create(payload);

const findEventPosts = async ({ query = {}, skip = 0, limit = 12, bounded = false }) => {
  const find = EventPost.find(query).sort(bounded ? { createdAt: -1, _id: -1 } : { createdAt: -1 }).skip(skip).limit(limit).lean();
  const count = EventPost.countDocuments(query);
  const [items, totalItems] = await Promise.all(bounded
    ? [find.maxTimeMS(2000), count.maxTimeMS(2000)]
    : [find, count]);
  return { items, totalItems };
};

const findEventPostById = async (id) => EventPost.findById(id);

const deleteEventPostById = async (id, filter) => EventPost.findOneAndDelete({ _id: id, ...filter });

const deleteExpiredEventPosts = async (now = new Date()) => EventPost.deleteMany({
  $or: [
    { eventAt: { $lte: now } },
    {
      eventAt: { $exists: false },
      time: {
        $type: "string",
        $regex: LEGACY_EVENT_TIME_PATTERN,
        $lte: getLegacyEventTimeCutoff(now),
      },
    },
  ],
});

export { createEventPost, findEventPosts, findEventPostById, deleteEventPostById, deleteExpiredEventPosts };

export default { createEventPost, findEventPosts, findEventPostById, deleteEventPostById, deleteExpiredEventPosts };
