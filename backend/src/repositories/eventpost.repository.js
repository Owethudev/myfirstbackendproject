import { EventPost } from "../models/eventpost.model.js";
import { getLegacyEventTimeCutoff, LEGACY_EVENT_TIME_PATTERN } from "../utils/eventTime.js";

const createEventPost = async (payload) => EventPost.create(payload);

const findEventPosts = async ({ query = {}, skip = 0, limit = 12 }) => {
  const [items, totalItems] = await Promise.all([
    EventPost.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    EventPost.countDocuments(query),
  ]);

  return { items, totalItems };
};

const findEventPostById = async (id) => EventPost.findById(id);

const deleteEventPostById = async (id) => EventPost.findByIdAndDelete(id);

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
