# Conversation status inside CloudBR Chat

The contact conversation header and right side of the chat list show **Disponível**, **Em atendimento** or **Encerrada**. The three-dot contact menu contains a Status da Conversa submenu. Group conversations remain separate, as the desk intentionally supports only individual WhatsApp and LID contacts.

The status is the existing DeskTicket lifecycle, not a second independent status:
- Disponível = waiting: releases the current assignment and returns the conversation to the queue while retaining its department. Department auto-distribution continues to operate.
- Em atendimento = active: assigns the acting company user when unassigned or reopening, or preserves the current assignment. The global superadmin without a company user can mark an unassigned conversation active; a company agent may claim it afterward. No synthetic user IDs are created.
- Encerrada = closed: records closedAt and preserves the assignee for historical metrics.
- Reopening a closed ticket resets cycle timestamps, satisfaction and the current funnel stage.
- A chat without a desk ticket is shown as available, or closed if its existing automation finalizedAt marker is present. Viewing the list does not create tickets, change automation or alter send permissions. An explicit status change creates a desk ticket if necessary.

Company users can change their own or unassigned tickets, respecting department membership; admins can manage their company. Status changes use the instance-scoped version check and unique ticket key, recording an event atomically with updates. This prevents overwriting simultaneous edits. No WhatsApp message is sent, and the automation lifecycle itself is unchanged.

The chat fetches compact ticket records in batches of up to 500 JIDs via POST /saas/instance/:instanceId/desk/conversation-statuses. It polls while open; PATCH /saas/instance/:instanceId/desk/conversation-status/:jid accepts status and version (null if there is no desk ticket). Save results update the chat and invalidate the desk cache. The inbound reopening feature requires the additive migration described below. Test real manager sessions across two companies, competing status changes, mobile submenu, queue assignment, chat sending, and group menu behavior.

The composer shows **Abrir conversa** for a first attendance and **Reabrir conversa** after a prior opening or closure. The batch status response includes only the boolean `hasOpenedBefore`, derived from the stored opening event (or legacy response/closed ticket); current confirmation may be cleared without losing that history. Transfer/request controls and permissions remain unchanged.

A new incoming direct-contact message sent after a desk ticket was closed automatically releases it to **Disponível**, unarchives it and clears the previous human confirmation/assignment. It preserves its department, preferences and existing transfer history; the prior cycle metrics are written to the incoming_reopened event. The awaitingReopen flag prevents automatic queue assignment until a new explicit opening, manual assignment or queue operation. The handler rejects outgoing messages, reactions, technical updates, old timestamps and known duplicate deliveries; Baileys history imports are separate. It runs for Baileys, Business API and Evolution channel inbound messages. Both PostgreSQL providers add the new boolean column with default false. The automation finalizedAt field is not changed.
