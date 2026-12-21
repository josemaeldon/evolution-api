# Company-managed CloudBR VoIP

In **Empresas e usuários → Telefonia WhatsApp**, the superadministrator can enable the feature and configure voice, video, incoming, outgoing and an optional VoIP instance limit (0 means no additional limit). The company administrator can enable/disable individual linked Baileys instances, within that limit, and allow/deny calls per user. Only Baileys instances are eligible. Permission changes are validated server-side and audited. The selected instance count is serialized against the company row during VoIP changes.

Existing companies have a nullable setting (legacy mode) after migration. Existing explicit names in CLOUDBR_VOIP_INSTANCES continue to work until the company settings are saved; the first save imports eligible legacy-enabled instances. New companies default to disabled. Explicit company disable overrides the old allow-list. New or transferred instances require individual activation. Before removing the variable, save settings for every company using it, and ensure all desired instances are enabled. Unassigned legacy instances still depend on the variable. The variable is optional for fully managed companies.

The published latest image already includes the isolated VoIP runtime. Media socket initialization no longer depends on an environment allow-list. Saving an instance setting checks runtime availability and requests a transport reconnect when switching between legacy and VoIP Baileys; credentials are preserved. An offline instance applies settings at the next connection. Wavoip or automatic reject-call settings remain mutually exclusive; disable them if needed before using CloudBR VoIP. Changes to voice/video/direction and user permission are applied without a socket switch. If settings disable an active call, it ends; other instances are not restarted. Calls use the existing process-local VoIP engine, so run the existing single-owner instance deployment.

Endpoints (authenticated manager, company scoped):
- PATCH /saas/companies/:companyId/voip (superadmin): voipEnabled, voipVoice, voipVideo, voipIncoming, voipOutgoing, maxVoipInstances.
- PATCH /saas/companies/:companyId/instances/:instanceId/voip (administrator): enabled.
- GET /saas/companies/:companyId/voip-audit (superadmin): last 100 setting changes.
- PATCH /saas/users/:userId: voipAllowed, default true for backward compatibility.

Deploy migration 20261221030000_company_voip for PostgreSQL or PgBouncer. Validate in two company sessions and on actual phones: enable with no environment variable, verify only selected instances reconnect, test each call direction/type, revoke user/instance access, and test disabled mode against a leftover allow-list entry. Test regular WhatsApp, Pix and buttons after the socket switch. No payment protocol changes.
