# Update conclusion

## Preserved

Original ZIP unchanged; no live database reads/writes, API calls using supplied credentials, deletions or migrations. Existing HTML pages, styling, Firestore architecture and Python modules are retained in a new corrected copy. Original secrets and generated environments are omitted from this deliverable.

## Changes

1. Cancellation now reads family and slot inside one transaction, checks status and capacity, returns the member count once, records cancelledAt and rejects cancellation after entry/expiry. Invalid historical counts fail without a partial update.
2. Booking submission disables duplicate clicks and keeps a stable identity for same-page retries. Transaction verifies an existing family before incrementing again. Member count/name checks added. Family-code randomness uses Web Crypto. Full server-side validation is still missing.
3. Phone lookup displays all matching family records instead of silently selecting one. Actions carry the selected family identity.
4. QR format unified; older JSON payloads accepted. Explicit Entry/Exit selection replaces automatic scan toggling. Eligibility uses actual slot windows, including after midnight. Tracking remains family-level.
5. Shared IST helpers replace mixed UTC/local booking dates. Python default dates and weather timestamps use IST. Empty festival configuration no longer crashes the Python estimator.
6. Weather credential removed from browser code; local backend proxy provides a neutral fallback. No weather-response cache was added.
7. Insights endpoints require a configured admin token. Exact counts removed from the noisy-count response; privacy claims relabelled as experimental. The public chat agent no longer has a private-family lookup tool. Chat history roles/size are constrained; prompt date refreshes per request. Simulated aarti facts removed.
8. Agent availability uses online quota and festival capacity correctly for missing slot records. This still does not guarantee that the agent filters elapsed slots or always produces accurate responses.
9. Dynamic gate/family display text is escaped; new GPS placeholder fields removed from registration without changing existing records. Firebase browser SDK versions aligned.
10. Secret templates, expanded ignore rules, restricted local frontend server, offline tests and setup documentation added.

## Validation actually run

- 12 JavaScript regression tests passed, using actual extracted booking/cancellation functions and a serialized in-memory transaction double.
- 3 Python unit tests passed: missing festival configuration, UTC-to-IST weather selection and admin-token rejection/acceptance.
- JavaScript syntax and Python AST parsing passed.
- Restricted frontend server smoke test passed: homepage served; .env, service-account JSON, main.py and traversal request returned 404.
- Credential-value scan compares output against supplied .env/private-key values without displaying them.

## Not verified / remaining launch blockers

- Browser rendering, QR camera behaviour, live Firestore transaction retries, Firestore rules, dependency installation and Groq responses are not end-to-end tested.
- There is no visitor ownership authentication or staff authorization on direct browser Firestore operations. Phone lookup and family code are not authentication. Actual exposure depends on deployed rules, which were not supplied. This project is not ready for public deployment.
- Admin token is a local guard, not per-user authentication, rate limiting or comprehensive API security. Public chat still needs abuse controls before deployment.
- Existing historical count errors are not automatically repaired.
- Private credentials in the original archive still require user-side revocation/rotation.
- No real counter-booking flow, individual member tracking, repeated-release privacy budget or formal fairness proof.
- Strict date/capacity enforcement remains client-side for booking and must move to the authenticated backend.
- Fully reproducible dependency pinning remains pending a clean integration run.

## Local acceptance checks still needed

Use synthetic data: register two members; confirm count increases by two; cancel and confirm it returns once; repeat cancellation; reject cancellation after entry; scan both QR formats; hold a QR in view and verify no automatic exit; test a festival 1 AM slot and normal expired slot; reject insights without the token; verify chat cannot return family records. Run real concurrency tests against an isolated emulator/test database before any deployment.

## Learning questions

1. Why must cancellation and capacity restoration share a transaction?
2. Why is a QR identifier different from authenticated access?
3. Why does a festival visit date differ from its post-midnight civil date?
