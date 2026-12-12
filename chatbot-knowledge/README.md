# SNPL PORT help chat

The Support page uses a curated visitor-facing subset of these guides. Search
and replies run inside the browser, do not send questions anywhere, and keep
only three replies in component memory. There is no OpenAI API, vector-store
upload, AI model, backend request, analytics event or browser storage for the
chat feature. Existing site hosting remains unchanged.

To add or update an answer, check the feature in the current app, then edit
`frontend/myfullstack/src/services/helpAnswers.ts` and its tests. Use public,
stable routes. Do not include credentials, personal data, unverified claims,
or instructions dependent on a specific account. Keep ambiguous questions and
anything outside the guides on the FAQ/Support fallback.
