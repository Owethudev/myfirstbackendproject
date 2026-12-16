# SNPLPORT

**Live app:** [snplport.vercel.app](https://snplport.vercel.app/)

SNPLPORT is a full-stack community platform built with React, TypeScript, Node.js, Express, and MongoDB. It allows users to register, verify their email, sign in, create and discover community projects, share upcoming events, manage profiles, and interact with an admin moderation dashboard.

This project was built by Owethu Jezile as a full-stack learning and portfolio application that combines authentication, real-world API design, email workflows, and a polished frontend experience.

## Try it without an account

1. Open the [live app](https://snplport.vercel.app/) and select **Browse as a guest** on the sign-in screen. You can skip the welcome tour.
2. Browse Projects and Events in the feed, explore [Groups](https://snplport.vercel.app/groups), or open [Tech Jobs](https://snplport.vercel.app/tech-jobs). Shared project links also open for guests. Posting, commenting, and saving projects require signing in; saved projects are private to your account.
3. Visit [Support](https://snplport.vercel.app/support) or [FAQs](https://snplport.vercel.app/faq) for help.

The public Tech Jobs feed uses Jobicy and links back to its listings. It does not scrape LinkedIn or collect applications. See [feed coverage and refresh behavior](docs/operations/tech-jobs.md).

## Overview

SNPLPORT brings together three core experiences:

- A secure authentication system for users
- A community feed for projects and portfolio-style posts
- An event-sharing experience for community updates and happenings

The app is designed to feel modern and responsive while keeping the backend organized and scalable.

## Key Features

### Authentication and Account Security

- User registration with validation
- Email verification flow
- Login with JWT-backed, HttpOnly session cookies
- Password reset via email
- Protected routes for authenticated and admin users
- Rate limiting for login, signup, forgot-password, and general API traffic

### Community Feed

- Create project posts with name, description, and portfolio link
- View all project posts in a dynamic feed
- Search posts by name, description, portfolio, or author
- Paginated loading for better performance
- Paginated comments on projects, with owner-only editing and deletion
- Responsive UI with feed layout switching

### Events Feed

- Create and view community events
- Display event name, location, theme, and time
- Browse events in a dedicated section

### User Profile Management

- Update profile information such as username and email
- Persist the user profile locally while keeping session credentials in an HttpOnly cookie
- View profile details through a drawer-style interface

### Admin Dashboard

- View platform statistics
- Manage users and account status
- Promote or suspend users
- Review reported posts
- Delete inappropriate content
- Access audit logs for admin oversight

### Audit and Monitoring

- Audit trail logging for key actions
- Structured backend logging for maintainability
- Error-aware responses for clearer API behavior

## Tech Stack

### Frontend

- React 19
- TypeScript
- Vite
- React Router DOM
- Framer Motion
- Lucide React
- Tailwind CSS

### Backend

- Node.js
- Express.js
- MongoDB
- Mongoose
- JWT for authentication
- bcrypt for password hashing
- Brevo transactional email delivery over HTTPS
- express-rate-limit for request protection

## Project Structure

```text
myfirstbackendproject/
├── backend/
│   ├── src/
│   │   ├── app.js
│   │   ├── index.js
│   │   ├── config/
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── models/
│   │   ├── routes/
│   │   ├── services/
│   │   └── utils/
│   └── package.json
├── frontend/
│   └── myfullstack/
│       ├── src/
│       │   ├── components/
│       │   ├── api.ts
│       │   ├── App.tsx
│       │   └── types.ts
│       └── package.json
└── README.md
```

## Environment Variables

Create a `.env` file in the backend directory with values for local development:

```env
MONGODB_URI=your_mongodb_connection_string
JWT_SECRET=your_jwt_secret
BACKEND_URL=http://localhost:8000
FRONTEND_URL=http://localhost:5173
BREVO_API_KEY=your_brevo_api_key
BREVO_API_URL=https://api.brevo.com/v3/smtp/email
EMAIL_FROM="SNPL PORT <verified-sender@example.com>"
EMAIL_API_TIMEOUT_MS=60000
EMAIL_LOGO_URL=https://example.com/snpl-logo.png
# REDIS_URL=redis://localhost:6379
PUBLIC_FEED_CACHE_TTL_SECONDS=60
CORS_ORIGINS=http://localhost:5173
```

Vite forwards local `/api` requests to `http://localhost:8000`. On Render, set `FRONTEND_URL=https://snplport.vercel.app` and `CORS_ORIGINS=https://snplport.vercel.app` for the production frontend. Do not copy the localhost allowlist into production. The Vercel deployment forwards `/api` to the Render API using its rewrite.

> If your mail provider is not configured, the app will still run, but email delivery features may be limited.

Transactional email uses Brevo's HTTPS SMTP API. `BREVO_API_KEY` and a verified `EMAIL_FROM` sender are required when sending. `BREVO_API_URL` defaults to `https://api.brevo.com/v3/smtp/email` and must use HTTPS. `EMAIL_API_TIMEOUT_MS` defaults to 60000 and accepts integers from 1000 to 120000. `EMAIL_LOGO_URL` is optional and included only when it is a valid HTTPS URL. The app sends account verification and password reset messages through this provider; this project has no booking flow, so no business booking recipient is configured. Provider error logs include only a provider tag, error category/code, and HTTP status—never the API key, recipient, or response body. Email requests use Node's built-in HTTPS client, so no mail transport dependency is required.

Redis is optional. When `REDIS_URL` is unset or Redis is unavailable, the API reads directly from MongoDB. Configure Redis credentials only through environment variables or your deployment secret manager. The public post and event feeds are cached for 60 seconds by default; `PUBLIC_FEED_CACHE_TTL_SECONDS` accepts values from 1 to 3600 seconds.

Feed cache keys are versioned separately for posts and events. Successful post create, update, delete, and moderation operations invalidate the post feed; event create and delete operations invalidate the event feed. Cache entries contain only public feed data, never session, account, or authorization information.

Authentication cookies are HttpOnly and have a 30-minute lifetime by default. Production cookies use `Secure` and `SameSite=None` for the separate frontend and API domains; development uses `SameSite=Lax`. Set `CORS_ORIGINS` to the exact frontend origin(s). State-changing browser requests from other origins are rejected. Existing localStorage bearer tokens are accepted for one authenticated request, exchanged for a cookie, and then removed from browser storage.

The feed models declare indexes for newest-first post and event listings and reported-post listings. Apply and verify these indexes through the deployment's normal MongoDB index migration process before rollout; this change does not connect to or modify a production database.

Audit logs retain actor IDs and request action metadata for 90 days. The application skips routine unauthenticated post/event feed reads and does not store request bodies, search terms, usernames, email addresses, or IP addresses in new audit records. After deploying the audit schema change, run `npm --prefix backend run migrate:audit-retention` once with `MONGODB_URI` configured to remove legacy request metadata, backfill expiration dates, and create the timestamp and TTL indexes. The migration expires legacy records 90 days after their original timestamp, so records already older than 90 days will be removed by MongoDB's TTL monitor after the migration.

## Installation

### 1. Install root and backend dependencies

From the repository root:

```bash
npm ci
```

The root install also installs backend dependencies from the backend lockfile. Render uses the same install hook during its build; `npm start` only launches the server.

### 2. Install frontend dependencies

```bash
cd frontend/myfullstack
npm ci
```

## Running the App

### Start the backend

From the repository root:

```bash
cd backend
npm run dev
```

The backend will run on:

```text
http://localhost:8000
```

### Start the frontend

```bash
cd frontend/myfullstack
npm run dev
```

The frontend will run on:

```text
http://localhost:5173
```

## API Highlights

### Auth Endpoints

- `POST /api/v1/users/register`
- `GET /api/v1/users/verify/:token`
- `POST /api/v1/users/login`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`

### Posts

- `POST /api/v1/posts/create`
- `GET /api/v1/posts/getPosts`
- `GET /api/v1/posts/reported` _(admin)_
- `PATCH /api/v1/posts/review/:id` _(admin)_
- `PATCH /api/v1/posts/update/:id`
- `DELETE /api/v1/posts/delete/:id`

### Comments

- `GET /api/v1/posts/:postId/comments?page=1&limit=20` — public paginated comments, newest first (maximum page size: 50)
- `POST /api/v1/posts/:postId/comments` — authenticated; JSON body `{ "content": "..." }`
- `PATCH /api/v1/comments/:commentId` — authenticated comment owner; JSON body `{ "content": "..." }`
- `DELETE /api/v1/comments/:commentId` — authenticated comment owner

Comment authors are taken from the verified session, never from request data. Content is trimmed and limited to 1–1000 characters by default; deployments may set backend `MAX_COMMENT_LENGTH` and frontend build variable `VITE_MAX_COMMENT_LENGTH` to the same value from 1 to 5000. The server enforces its setting. Each post stores a denormalized comment count so feed pages do not query comments for every post. The API loads comments only when a viewer opens that post's comment section. Responses expose the author's ID and username only. React renders comment text as text, not HTML. Comment writes are limited to 20 per IP per 15 minutes in addition to the general API limit. Comment indexes support newest-first per-post pagination and author history; no production database migration is run by this feature branch.

### Events

- `POST /api/v1/events/create`
- `GET /api/v1/events/getEvents`
- `DELETE /api/v1/events/delete/:id`

### Groups

- `POST /api/v1/groups` - authenticated group creation; requires an `Idempotency-Key` header and accepts `name`, `description`, `category`, `targetAmount` (ZAR), and `maxMembers`.
- `GET /api/v1/groups` and `GET /api/v1/groups/:groupId` - public discovery and public group details. Discovery accepts `page`, `limit`, `search`, `category`, and `status` filters. Guests can browse; member names are shown only to the owner and approved members.
- `POST /api/v1/groups/:groupId/membership-requests` - authenticated, verified users can request to join.
- `GET /api/v1/groups/:groupId/membership-requests` - the group owner can list pending requests.
- `PATCH /api/v1/groups/:groupId/membership-requests/:requestId` - the group owner can submit `{ "decision": "APPROVED" }` or `{ "decision": "REJECTED" }`.

Group creation verifies the active user and atomically provisions a public group, its virtual R0.00 account, and the creator's approved membership. Target amounts and balances are stored as integer cents. Repeating a request with the same owner, idempotency key, and body returns the original group; reusing the key with different content returns a conflict. This endpoint does not process payments or contributions.

Membership requests are owner-reviewed. Pending requests do not affect capacity; approval, membership state, group count, and audit event are committed in one MongoDB transaction. Rejected users may request again. Discovery and guest/pending-user details omit group account data. Group owners and approved members receive only the virtual account's balance, currency, and status; account references and private user fields are never returned.

Backend and frontend tests, including the comment API and UI tests, run with `npm --prefix backend test` and `npm --prefix frontend/myfullstack test`.

### Admin and User Management

- `GET /api/v1/users/stats` _(admin)_
- `GET /api/v1/users/list` _(admin)_
- `PATCH /api/v1/users/status/:id` _(admin)_
- `PATCH /api/v1/users/role/:id` _(admin)_
- `PATCH /api/v1/users/update` (email or password changes require the acting user’s `currentPassword`; changing the password signs the target account out everywhere)
- `DELETE /api/v1/users/delete`

## Security Notes

The backend includes several protective measures:

- JWT-based authentication
- Password hashing with bcrypt
- Email verification before login
- Input validation for authentication flows
- Rate limiting for sensitive endpoints
- Admin-only access for moderation features

## Future Improvements

Possible enhancements for the next iteration include:

- Real-time notifications
- Likes and threaded replies for posts
- Image uploads for profiles and posts
- Better moderation workflows
- Search improvements and analytics dashboards

## Credits

Built by Owethu Jezile.
