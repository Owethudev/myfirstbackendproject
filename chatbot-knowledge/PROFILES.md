# Profiles and account details

**Verification:** PARTIALLY VERIFIED against the current account menu and backend account-update capability on 4 December 2026.

The signed-in account menu shows the user's username and email address. The backend has an account-update operation for username, email, and password, but the current profile drawer does not expose those update controls. A public self-service update flow could not be verified in the current interface. Do not direct users to a form that is not visible to them.

Project and event posts display their creator's public username. Group discovery shows the group owner's username. Public post and group responses are designed not to expose email addresses.

## What is not verified

A dedicated public profile page, profile photo/avatar editing, profile privacy controls, a directory of users, and a working self-service profile edit form were not verified in the current frontend. Do not tell visitors these features are available unless the app visibly provides them.

Account access and password reset are covered in [Authentication](AUTHENTICATION.md). Only the signed-in user should manage their own account; public visitors cannot change account details.
