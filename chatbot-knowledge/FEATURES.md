# SNPL PORT features

**Verification:** Feature list checked against current frontend and backend implementation on 4 December 2026.

| Feature | Status | Visitor-facing summary |
| --- | --- | --- |
| Project feed | VERIFIED | Browse and search community project posts, with pagination. |
| Events | VERIFIED | Browse and publish events with a name, location, theme, and date/time. Expired events are cleaned up by the application. |
| Groups | VERIFIED | Discover groups, create one while signed in, request membership or accept an invitation, and view group information. Group contributions use Paystack TEST mode only. |
| Comments | VERIFIED | Read paginated comments; signed-in users can add, edit, or delete their own comments. |
| Accounts | VERIFIED | Register, verify email, sign in, sign out, and request a password reset. |
| Notifications | VERIFIED | Signed-in users can view and mark their in-app notifications as read. Current group workflows generate notifications. |
| Profile/account menu | PARTIALLY VERIFIED | The signed-in account menu displays username and email. Backend account-update capability exists, but a user-facing self-service edit form was not verified. A public profile page or directory was also not verified. |
| Admin dashboard | VERIFIED, restricted | An admin can access user/platform administration, moderation, and analytics views. This is not a public visitor feature. |

“Verified” means the behavior is present in the current code. It does not guarantee availability at every moment or that a third-party email/payment provider is configured and reachable.

## Access at a glance

Guests can browse the project feed, events, and groups, and read project comments. Registration and sign-in are needed for publishing, commenting, group membership actions, notifications, and account management. Some actions also require the account to be verified or to have a particular group role; see the relevant pages.
