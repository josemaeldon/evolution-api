# Explicit conversation attendance

The direct-contact chat remains readable before opening. A human operator must explicitly
open it before sending. Automated assignment or changing the status to active does not
confirm an operator's attendance. Opening reserves the ticket in a versioned transaction;
closure, return to queue, assignment or transfer clears the confirmation. The recipient
of a transfer must open the conversation before sending. An administrator can assign to
any active operator of the same company or take ownership directly.

When another operator has opened the conversation, a regular operator can request
permission. The private request is stored as a DeskEvent and rendered as a highlighted
annotation in the chat. The requester, current owner and administrators can see it.
Only the current owner may accept or decline; the ticket version and opening cycle are
checked, preventing a stale approval from taking over a different attendance. Requests
and decisions never send a WhatsApp message. A receiving call can explicitly open
attendance with the combined "Abrir conversa e atender" action.

## API
Under the authenticated tenant-scoped `/saas/instance/:instanceId/desk`:
- POST `/conversation-open/:jid`: { version: number | null }; optional administrator-only
  assigneeId assigns without granting the receiving agent permission to send.
- GET `/conversation-agents`: active operators in the company, administrators only.
- GET/POST `/transfer-requests/:jid`: list private requests or request a handoff.
- POST `/transfer-requests/:jid/:requestId`: { decision: "accepted" | "declined" }.
- POST `/conversation-statuses`: existing batched read now includes attendance confirmation
  and assignee name.

Both PostgreSQL and PgBouncer migrations add nullable confirmation fields to DeskTicket.
Existing active tickets require opening once after upgrading. The external API, automatic
campaigns and internal automation workers do not require a manager's explicit opening.
The authenticated manager uses a session or its global API credential with a chat-origin
header, distinguishing human operator operations from external API integrations. The
policy applies to direct-contact conversations; group chats retain existing behavior.
No Pix payment protocol or button payload is changed.
