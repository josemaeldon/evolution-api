# Chat automation flows

The **Automação** menu stores visual conversation flows per WhatsApp instance. A flow contains message nodes and button nodes. Each reply button has exactly one connection to a destination node. A text node ends that path. Operators can drag nodes on the canvas, drag a button connector to a destination, or select the destination in the step editor. Dragging the empty background pans the canvas without changing the flow. The first node is configurable. The canvas supports zoom in/out, reset to 100%, fit to screen, and automatic left-to-right organization based on button connections. Organizing changes node positions and must be saved to persist.

In a contact conversation, open **Mensagem interativa → Automação**, select a saved flow, and send it. The first node is submitted to the configured WhatsApp channel. When the contact selects a reply button, its ID identifies the session and step; the server sends the connected node. A session is scoped to the instance and contact. Starting a new flow for the same contact replaces the prior session. Edits to a saved flow do not change sessions already running because each session holds a definition snapshot. Deleting a flow ends its sessions.

Under **Disparo automático**, choose one saved default flow per instance and either **Nova conversa**, **Palavra-chave**, or manual only. A new-conversation trigger runs on the first inbound contact message after automation is enabled for that contact, or the first inbound after a conversation was finalized. Keyword matching is exact after trimming and ignores letter case. Manual sending of any saved flow remains available in the chat regardless of this setting. Incoming free text or any other non-flow reply interrupts an active flow; that message continues through normal chat processing. A flow can optionally mark the conversation as finalized when a terminal text step is sent. The chat list shows finalized conversations, and a later inbound message reopens them or starts the default flow when the new-conversation trigger is enabled. Historical Baileys message imports do not trigger flows.

The engine supports Baileys and WhatsApp Business API reply buttons. Button nodes contain one to three options, each with a label of up to 20 characters. The complete graph is validated on save; every button must be connected. Native button delivery depends on the receiving WhatsApp client. A successful API response only means the provider accepted the send request; validate on a receiving device before relying on a new protocol behavior. No automatic plain-text fallback is sent.

## API

All routes require an instance API key or an authorized manager session. Company users are restricted to their own instances. `remoteJid` for starting a flow must be a contact JID, not a group.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/automations/:instanceName` | List saved flows and definitions. |
| POST | `/automations/:instanceName` | Save `{ name, definition }`. |
| PUT | `/automations/:instanceName/:flowId` | Replace a flow. |
| DELETE | `/automations/:instanceName/:flowId` | Delete a flow and its sessions. |
| POST | `/automations/:instanceName/:flowId/start` | Start with `{ remoteJid, clientRequestId? }`. Reusing the request ID returns the current session. |
| GET | `/automations/:instanceName/settings` | Read the default flow and automatic trigger. |
| PUT | `/automations/:instanceName/settings` | Save `{ defaultFlowId, triggerMode, keyword? }`. |

The definition has `startNodeId`, `nodes`, `edges`, and optional `finishConversation`. Nodes have `id`, `kind` (`buttons` or `text`), `title`, `body`, `x`, `y`, and `buttons`. Each edge has `source`, `buttonId`, and `target`. Maximum: 100 saved flows per instance, 50 nodes and 150 edges per flow.

Deploy the `20261219010000_automation_flows` and `20261219020000_automation_triggers` migrations before using the feature. Test an actual receiving WhatsApp client for each channel in use, and verify that one selected button advances only the intended contact's session.
