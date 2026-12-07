import { Bookmark } from "../models/bookmark.model.js";
import { Post } from "../models/post.model.js";

import { publicPostVisibilityFilter } from "../utils/publicPostVisibility.js";
const cardFields = { _id: 1, name: 1, description: 1, portfolio: 1, author: 1 };

export const bookmarkRepository = {
  list: (owner, skip, limit) => Bookmark.aggregate([
    { $match: { owner } },
    { $sort: { createdAt: -1, _id: -1 } },
    {
      $lookup: {
        from: Post.collection.name,
        localField: "post",
        foreignField: "_id",
        pipeline: [{ $match: publicPostVisibilityFilter() }, { $project: cardFields }],
        as: "project",
      },
    },
    // A missing or moderated project is not part of the visitor's list or pagination.
    { $unwind: "$project" },
    { $skip: skip },
    { $limit: limit },
    { $replaceWith: "$project" },
  ]),

  statuses: (owner, postIds) => Bookmark.find({ owner, post: { $in: postIds } }).select("post -_id").lean(),

  isAvailable: async (post) => Boolean(await Post.exists({ _id: post, ...publicPostVisibilityFilter() })),

  save: async (owner, post) => {
    const key = `${owner}:${post}`;
    try {
      await Bookmark.updateOne(
        { _id: key, owner, post },
        { $setOnInsert: { owner, post } },
        { upsert: true },
      );
    } catch (error) {
      // The primary key also covers concurrent retries of the same mutation.
      if (error?.code !== 11000) throw error;
    }
  },

  remove: (owner, post) => Bookmark.deleteOne({ _id: `${owner}:${post}`, owner, post }),
};
