# Service desk — first integrated release

The Manager > instance > **Atendimento** page introduces a service desk while keeping legacy conversations, API integrations and WhatsApp automation intact. Existing chats are not automatically enrolled; use **Gerenciar atendimento** in a conversation or enter an existing contact's phone in the new page.

## Deployment

Back up the database. Apply migration `20261221000000_service_desk` for the configured PostgreSQL or PgBouncer provider and regenerate the Prisma client. The regular Docker entrypoint applies migrations. Build both the API and Manager before deploying. Tests: `node --test tests/service-desk.test.mjs tests/chat-message-contrast.test.mjs` (Node 24).

## Included

- Instance-scoped departments, membership, manual agent availability, opt-in auto-assignment of waiting tickets to the available member with the fewest active tickets, manual claim, transfer and return to queue.
- Persisted ticket version, transactional state changes and event history, internal notes, manually recorded satisfaction, first-response and closure measurements.
- Manager-session conversation send and forwarding checks on individual managed chats; existing API key calls, system automations and groups intentionally remain compatible. These checks do not cover every external integration or alternate phone/LID alias and are not a distributed lock around network delivery.
- Queue and funnel stage view, per-ticket custom fields and interaction history, pin/archive preferences in the Manager's chat list, mute flag (no new notification delivery subsystem), message pin/favorite metadata in the history view, text search and CSV export (up to 10,000 most recent text/caption entries).
- Dated reminders with manual completion, one-time scheduled text messages, cancellation before claim. A scheduled sender is rechecked against company and ticket ownership. After uncertain delivery a job is marked for review, not retried automatically.
- Campaign start scheduling using the existing next-send field; atomic campaign/recipient claim and manual failed-recipient reprocessing with explicit acknowledgment of possible duplication. Interrupted in-flight sends are marked for review, not restarted automatically.
- Web chat Socket.IO message status handling and monotonic delivery/read indicators.
- Date-range office closures (holidays, vacations, exceptions) in the configured timezone. Existing weekly hours and automatic reply mode remain supported.
- Local automation preview/simulation, validated JSON import as draft, JSON export, saved revision snapshots, restore as draft and diagnostics of current sessions (not complete historical runs).
- Reports of current ticket counts by agent/department and average first response/resolution for up to 5,000 tickets opened in the last 30 days. Reopening resets the current ticket's timing; historical cycles remain visible as events but are not computed as separate report rows.

## Release checks still required

1. Test migration on a copy of both provider databases.
2. Create two companies and verify that departments, users, tickets, tasks, histories and message marks cannot be accessed across instances.
3. Two simultaneous claims must result in one success; transfer and verify old assignee cannot send through manager text/media routes.
4. Verify queue distribution with two available users; avoid competing provider sends. Verify transfer when an agent is absent and verify manual requeue.
5. Schedule one message in a test instance; restart a worker after claiming a separate job and verify the job enters review without duplicate send.
6. Test iOS Safari and desktop manager layouts, archived chat list, searchable history, scheduled campaigns and vacation dates.
7. Confirm outbound ACK/read indicators against the actual receiving WhatsApp client. No protocol, Pix payload or payment flow change was made.

## Deliberately not complete in this release

Advanced automation execution nodes (conditions, free-text capture, variables, media, external API/webhook calls, human handoff and timed flows); automatic CSAT collection; full notification silencing; contact-level custom fields outside tickets and CSV/Excel contact import/deduplication; recurring campaigns and automatic birthday outreach, advanced segmentation and consent audit history, campaign-level delivery/read correlation; AI transcription, translation, suggestions, summaries, classification, knowledge base and routing; global administrative audit, granular permission profiles, 2FA and comprehensive diagnostics. End-to-end tests, concurrency/load tests, production migration and real-device checks remain necessary. Do not enable external automation or authentication changes without separate validated implementations.
