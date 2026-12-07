// Older projects can predate the moderation field. Explicit pending and removed
// projects are not public on any read or contribution surface.
export const publicPostVisibilityFilter = () => ({
  moderationStatus: { $in: ["approved", null] },
});

export const isPublicPost = (post) =>
  Boolean(post && (post.moderationStatus == null || post.moderationStatus === "approved"));
