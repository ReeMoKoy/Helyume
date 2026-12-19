# Helyume Security Specification (Phase 0)

## 1. Data Invariants
1. A user profile at `users/{userId}` can only be read or created/updated by the verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`), and `/users` cannot be listed.
2. A conversation at `users/{userId}/conversations/{conversationId}` cannot be created unless the owning user profile exists, `userId == request.auth.uid`, and `id == conversationId`.
3. A message at `users/{userId}/conversations/{conversationId}/messages/{messageId}` cannot be created unless the parent conversation exists and belongs to `request.auth.uid`, and `conversationId` matches the parent path.
4. A public community question at `communityQuestions/{questionId}` contains zero PII (no emails), enforces `visibility == 'public'`, requires `answerCount == 0` on create, and only permits `answerCount` increments atomically when `lastAnswerId` exists via `existsAfter()`.
5. A community answer at `communityQuestions/{questionId}/answers/{answerId}` cannot be created unless the parent question exists with `visibility == 'public'`, `authorId == request.auth.uid`, and `questionId` matches the parent path.
6. `createdAt`, `uid`, `userId`, `id`, `authorId`, `questionId`, and `conversationId` are immutable after creation; timestamps must match `request.time`.

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read on `/users/uid1`.
2. Unverified email token (`email_verified: false`) writing `/users/uid1` or `/communityQuestions/q1`.
3. Listing `/users` collection to scrape user emails.
4. Creating `/users/uid1` with `uid: "other_uid"` (identity spoofing).
5. Creating `/users/uid1` with shadow field `isAdmin: true`.
6. Updating `/users/uid1` to change `createdAt` or `email`.
7. Reading `/users/uid1/conversations/c1` as `uid2`.
8. Creating `/users/uid1/conversations/c1` with client-forged `createdAt` not equal to `request.time`.
9. Creating `/communityQuestions/bad$id` with invalid ID characters or injecting `email` PII field.
10. Creating `/communityQuestions/q1` with `authorId: "someone_else"` or `answerCount: 99`.
11. Updating `/communityQuestions/q1` `answerCount` without atomically creating the referenced `lastAnswerId` answer document (`existsAfter`).
12. Deleting or editing `/communityQuestions/q1/answers/a1` as a non-author user.
