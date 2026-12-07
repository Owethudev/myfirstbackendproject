# Project and event ownership rollout

New projects and events are bound to the account ID that created them. The visible author name is not used to authorize changes to bound records. Public feeds and project pages do not expose the owner ID. Authenticated feeds return a per-viewer management flag, which is not stored with the browser's public feed cache.

## Historical records

Historical projects and events have no reliable ownership ID. The general creation audit logs do not record the specific project/event ID at creation. Do not associate an old record with an account just because its current username matches the display label.

Unmapped projects and events remain visible but only administrators can modify or remove them until ownership is verified and assigned. Comments, search, and existing bookmarks are unaffected. This intentionally pauses self-service for historical records with no verified owner instead of trusting their display names.

## Verified assignment

1. Verify individual mappings against trustworthy records with the app owner. Keep the mapping private; never commit it to Git. Take a backup and validate in staging first.
2. Use a JSON array, at most 250 entries per file. Each row needs `kind` (`post` or `event`), `contentId`, verified `ownerId`, and `expectedAuthor` (the displayed author currently stored on the record; it is a consistency check, not proof of ownership).
3. On a trusted machine with the intended MongoDB connection set in `MONGODB_URI`, from `backend/`, run `node src/scripts/assign-legacy-content-owners.js <mapping.json>`. The default is a no-write validation. Review all exceptions instead of forcing them.
4. Repeat with `--apply` only for explicit, verified mappings. The batch uses a transaction and refuses to overwrite assigned owners. Unverified records are never assigned automatically. The feed's public cache may need its normal expiration before displaying new permissions; write authorization uses the current database record.
5. Use staging accounts to check original-owner access, username changes, and the unchanged public feed before authorizing any production assignment.
