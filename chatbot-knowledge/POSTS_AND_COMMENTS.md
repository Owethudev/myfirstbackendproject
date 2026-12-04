# Posts, events, and comments

**Verification:** VERIFIED against current feed screens, routes, and services on 4 December 2026.

## Project posts

Project posts appear in the **Feed** and describe a project with its name, description, and portfolio link. Guests can browse posts. A signed-in user can publish a project and manage their own post. Administrators have separate reported-content moderation tools. See [Projects](PROJECTS.md).

## Events

Events appear in the separate **Events** area. An event has a name, location, theme, and date/time. Signed-in users can publish events and delete events they own. The application cleans up events after their event date has passed; old events are not intended to remain indefinitely in the feed.

## Comments

- Anyone who can open a visible project post can read its paginated comments.
- A signed-in user can add a comment to a visible post.
- A user can edit or delete only their own comments.
- Comments are plain text. The comment count appears with the post, and the comment list is loaded when opened.

Comments are not verified as available on event cards. Do not imply that comments can be added to events.

## Status

Project posts, event publishing/listing, comment reading and signed-in comment creation, and comment-owner editing/deletion are implemented. Event expiration cleanup is implemented by the backend, though exact removal timing can depend on the cleanup process and feed refresh/cache behavior.
