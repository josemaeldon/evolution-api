# CloudBR Chat — validated Pix charges and WhatsApp native buttons

## Main image with dual Baileys runtimes (2026-12-21)

The main image includes the existing patched RC14 and an opt-in Baileys 7.2.4 calling runtime. The production bank-payment contract remains exactly one native **Abrir e Pagar** button with the unmodified payment URL, custom title and BRL value. Sicoob and external provider services use one shared URL-only action builder. The old socket remains the default without the instance allowlist; the new socket uses its own protobuf generator but the same direct URL envelope and validated single biz node. The existing RC14 status patch remains applied; the newer installed source already contains the status ACK handling. The legacy private diagnostic marker is not forwarded by the new socket (it uses the supported encMediaType option).

CI runs source/contract tests, then builds a base image. The complete image must successfully load both real installed libraries, serialize and deserialize the same URL, reply and copy fixtures, verify the status-handler and native VoIP imports, and confirm the H.264 encoder before publishing latest. A failure does not replace the current latest tag. These are offline checks, not evidence of real delivery; verify native buttons and payment page on Android, iOS and Web before enabling calls on a production number. No real payment or message is dispatched by the tests. See [VoIP setup](cloudbr-voip.md).

## Current production contract — URL only (2026-12-08)

At the operator's request, all new Sicoob, Stripe and Mercado Pago bank charges send exactly one native `cta_url` button, **Abrir e Pagar**, using the existing direct URL-only button path. The EMV code remains unchanged in the stored charge and public payment page (QR code and copy action). No automatic second message, no copy button in the WhatsApp charge, no bank/schema changes. Retain generic copy support, historical rendering and the diagnostic lab for non-production experiments. The two-button baseline and experiments below are historical only; they must not override this current production contract. Actual recipient compatibility still requires testing.

## Historical baseline and evidence

- Repository: `josemaeldon/evolution-api`, branch `main`.
- Known working feature baseline: [66907ff](https://github.com/josemaeldon/evolution-api/commit/66907ff2022b052fedd489ee0b1cb87c67909d0d).
- Validation date: 2026-12-08. The operator confirmed native copy and URL buttons in a real receiving WhatsApp screenshot (Sicoob), then confirmed the single-message/custom-title experience and BRL amount mask in follow-up messages. No independent automated run, cross-platform certification, or live Stripe/Mercado Pago receipt is established by this evidence.
- Baileys dependency at baseline: `7.0.0-rc14`. This is a non-official WhatsApp Web integration; revalidate after dependency or protocol changes.

## 1. Historical two-button contract (superseded)

The chat sends a charge through the configured provider and selected account (Sicoob, Stripe or Mercado Pago). Preserve instance isolation, authentication, bank credentials, payment identifiers, existing reconciliation and payment-page behavior. The user enters a custom title, a positive BRL amount, and an optional description; email remains part of the external-provider flow as currently implemented. The same charge produces one normal interactive WhatsApp message, with title, value, optional description, then exactly these actions in order:

1. **Copiar código Pix** — copies the complete unmodified EMV payload returned by the provider.
2. **Abrir e Pagar** — opens the existing HTTPS public payment page, which offers QR Code and copy functionality.

Do not replace a dynamic EMV code with the raw Pix key, reconstruct it, truncate it, change its CRC, or show the long code/link in the normal message body. Do not force a bank name into the title. Do not send a second message proactively. The fallback on an explicit send exception is a separate compatibility behavior; it may contain the code and URL in text.

## 2. Historical copy-button Baileys protocol

Source: `src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts`, methods `buttonMessage`, `toJSONString`, `sendMessage`, `interactiveRelayNodes`.

Before the URL-only decision, the provider services called `sendMessageController.sendButtons` once, with these button definitions (historical illustrative values):

```ts
buttons: [
  { type: 'copy', displayText: 'Copiar código Pix', copyCode: code },
  { type: 'url', displayText: 'Abrir e Pagar', url: paymentUrl },
]
```

The mapper serializes native-flow buttons as `cta_copy` with JSON keys `display_text`, `copy_code`, and `cta_url` with `display_text`, `url`, `merchant_url` (same URL). Keep `messageParamsJson: '{}'` and `messageVersion: 1` for copy-button messages. Preserve the existing body/header/footer construction. The critical envelope in the confirmed combination is:

```ts
const outgoingMessage: proto.IMessage = hasCopyButton
  ? {
      viewOnceMessage: {
        message: {
          messageContextInfo: {
            deviceListMetadata: {},
            deviceListMetadataVersion: 2,
          },
          ...message, // contains interactiveMessage.nativeFlowMessage
        },
      },
    }
  : message;
```

Pass this envelope to `sendMessageWithTyping`. In `sendMessage`, recognize both direct and wrapped interactive messages and use `generateWAMessageFromContent` followed by `client.relayMessage` with the generated message ID and `additionalNodes: this.interactiveRelayNodes()`. The validated call does **not** enable the optional bot node. The resulting metadata is:

```ts
[
  {
    tag: 'biz',
    attrs: {},
    content: [{
      tag: 'interactive',
      attrs: { type: 'native_flow', v: '1' },
      content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }],
    }],
  },
]
```

Do not assume any single attribute independently caused the fix: the wrapped message and relay settings were tested as a combination. Do not blindly apply this special envelope to unrelated button types or official Meta API paths.

On successful interactive send, return immediately. Only on an explicit exception, and when `buttonFallbackText(data)` is non-null, log the failure and call `textMessage` with the fallback and delay 0. Otherwise rethrow. No server ACK or local database entry alone proves delivery. A silent drop may not throw; the fallback cannot guarantee recovery. Do not add automatic retries that create a new bank charge or duplicate a recipient message.

## 3. Title and provider routing

- Composer: `evolution-manager-v2/src/components/chat-interactive-composer.tsx`.
- Endpoint: `POST /pix/create-sicoob/:instanceName` in `src/api/routes/pix.router.ts`. Despite its historical name, it routes to the selected provider.
- Body: `remoteJid`, `title`, `amount` (decimal string with two places, e.g. "1500.00"), `description`, `payerEmail`.
- Title is required in the chat, trimmed, maximum 60 characters. API rejects a provided empty/non-string/overlength/multiline title. For older clients omitting title, use generic `Cobrança Pix`.
- Description is optional; the chat limits it to 140 characters. Sicoob and external services receive the title as an argument and pass it directly to sendButtons.
- Sources: `src/api/services/sicoob-pix.service.ts`, `src/api/services/external-pix.service.ts`. Each generates/persists its charge before sending the single interactive message. Do not swallow send errors or reintroduce the removed preliminary sendText call.

## 4. BRL input mask

The working composer stores only integer-cent digits, not the formatted currency. Keep the display and API serialization separate:

```tsx
const [amount, setAmount] = useState("");
const formattedAmount = amount
  ? (Number(amount) / 100).toLocaleString("pt-BR", {
      style: "currency", currency: "BRL",
    })
  : "";
const apiAmount = amount ? (Number(amount) / 100).toFixed(2) : "";
// Input: inputMode="numeric", placeholder="R$ 0,00", value={formattedAmount}
const digits = event.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
if (digits.length <= 10) setAmount(digits === "0" ? "" : digits);
```

Validation uses the normalized API value: `/^\d{1,8}\.\d{2}$/`, greater than zero. Keep the API amount a string, without currency symbol, comma or thousands separator. Reset title, amount and body on successful submission. Retain the existing send guard against multiple simultaneous submissions.

| Digits | Display | API |
| --- | --- | --- |
| 1 | R$ 0,01 | 0.01 |
| 150 | R$ 1,50 | 1.50 |
| 15000 | R$ 150,00 | 150.00 |
| 150000 | R$ 1.500,00 | 1500.00 |

Empty/zero is invalid. Check deletion, paste, mobile keyboard and upper bound when changing this mask.

## 5. Rendering inside CloudBR Chat

`evolution-manager-v2/src/components/chat-interactive-message.tsx` unwraps supported nested message envelopes before reading the native-flow payload. It reads `copy_code`, uses the clipboard API on click, and shows per-button success feedback. Keep the code hidden by default; on clipboard failure show a read-only selectable field and manual-copy guidance. Keep the payment URL action clickable, with HTTP(S) validation. Do not expose payment tokens or real customer data in documentation or logs.

## 6. Lessons from failed attempts

| Commit | Observation / decision |
| --- | --- |
| 55fdf66 | Provider copy button added; recipient received plain text because an unconditional fallback followed the interactive send. |
| 4d2ac57 | Removed unconditional fallback; local chat showed buttons but recipient did not receive the interactive message. |
| b6bf743 | Disabled optional bot relay metadata; recipient still did not receive the message. This alone was insufficient. |
| c1c1869 | Added viewOnceMessage and device metadata; actual receiving WhatsApp showed native buttons. Temporary preliminary text message caused duplicate notifications. |
| cf696d4 | Removed preliminary text send while preserving the working protocol. |
| 2702c49 | Custom user title, generic legacy default, applied across providers. |
| 66907ff | BRL input mask; operator confirmed it worked. |

## 7. Regression and release checklist

- Inspect the current repository state and diff before editing; never overwrite unrelated work.
- Build backend (`npm run build`) and manager (`cd evolution-manager-v2 && npm run build`) with the required dependencies and generated Prisma client.
- After backend build, run `node --test tests/pix-copy-button.test.mjs` (existing tests assert serialized copy code and URL, no fallback after success, fallback on explicit failure). Also inspect/run applicable `tests/pix-charge.test.mjs` and `tests/pix-route.test.mjs` using the project's test prerequisites.
- Add regression assertions for envelope metadata, native-flow version, one send per provider, title propagation and BRL mask when modifying those paths.
- Confirm GitHub Actions build and image publication, then update the deployed stack in Portainer using the intended image version.
- With operator authorization, test a low-value charge in an appropriate test account. On the actual recipient device, verify one interactive message, custom title, correct formatted value, both buttons, exact copied EMV code, correct payment page/QR and no duplicate. Check Android/iOS/Web separately where supported.
- Validate selected provider/account, tenant isolation, and paid-status reconciliation against the provider; do not infer success for Stripe/Mercado Pago from a Sicoob screenshot.
- Record commit, dependency version, build result, deployment and device evidence separately. Never claim a live test or build succeeded without evidence. Update this guide if a new verified solution replaces the baseline.


## 8. Android compatibility investigation (2026-12-08)

The operator confirmed iOS delivery but reported a missing interactive charge on Android while ordinary text arrived. The original baseline is therefore iOS-validated only. Candidate fix: retain the wrapped native flow and omit the bot node; add the third-party quality-control child to the biz relay for copy-button messages and explicitly declare a non-media header. Omit empty footer. These are compatibility hypotheses, not a verified Android fix. Reference: https://github.com/mrifqidaffaaditya/WA-AKG/issues/112 . Re-test both platforms before promoting the candidate to the validated baseline. No proactive duplicate text send or provider changes.

### Second Android candidate

The operator reported that the quality-control/header-only candidate also failed on Android. The next candidate restores the complete biz metadata (actual_actors, host_storage, privacy_mode_ts) and private-chat bot node, with biz first, while retaining the previously iOS-working viewOnce envelope. Earlier bot metadata experiments predated that envelope. References: https://github.com/KING-DAVIDX/btn-baileys and https://gist.github.com/Iucasmaia/7e9b39235e77dfaeb15f65d95b224090 . This remains a hypothesis until both recipient platforms are tested. No change to Pix payload or proactive duplicate send.

### Native-flow relay treatment

The second Android candidate also failed. Inspection of upstream rc14 shows that internal retry handling calls relayMessage with a message ID/participant but does not carry the original additionalNodes. The version-scoped postinstall patch now detects normalized native-flow content and restores missing biz metadata at the relay layer, without overriding existing caller-supplied biz nodes. It logs message ID, retry flag and button count only. The initial interactive send also refreshes recipient device discovery instead of using the cached list. The generic wire stanza type remains text for non-media native flow: there is insufficient evidence that a new root type of interactive is accepted. This fixes a concrete metadata-loss path, not proof that the Android failure was caused by a retry. Rebuild and test on both recipient platforms; no proactive second message.

### Rollback after cross-platform regression

On 2026-12-08 the operator reported that the relay/retry patch candidate (5144f98) failed on both iOS and Android. The experimental Android changes e340bc4, 82ac2e9 and 5144f98 are reverted to the exact transport/test/install baseline at 66907ff. The previous iOS confirmation is historical, not a new post-rollback test. Android remains unresolved. Do not reapply these candidates without recipient-specific delivery receipts or negative ACK evidence and a controlled cross-platform test. No changes to bank services, currency mask, or custom title. The original dependency status-ack patch is preserved.

### Dedicated payment flow candidate

Bank charges now default to review_and_pay with native_flow_name=order_details and payment_settings containing pix_dynamic_code and payment_link. The exact provider code and amount are preserved. The legacy generic copy/url implementation remains selectable with PIX_WHATSAPP_FORMAT=legacy in the container environment. No automatic alternate send. The manager renders both actions. This is an experimental Baileys adaptation of the documented Brazilian payments format, not an official Meta API integration or proven cross-platform fix. External providers currently lack explicit Pix key metadata; no key is fabricated, and acceptance of omitted key fields must be tested. Reference: https://docs.cm.com/messaging/whatsapp/payments-brazil . Run build and node --test tests/pix-order.test.mjs and validate actual Android, iOS and Web receiving clients. Native client button labels/layout are controlled by WhatsApp.

### Dedicated payment flow rejected (2026-12-08)

The operator reported the review_and_pay candidate (34f90fc) showed an order card with "Mostrar detalhes" on iOS (sender screenshot, not proof of recipient delivery) and did not appear on Android. It does not satisfy the required two separate actions. Reverted the outgoing DTO/service/provider changes to 3298053, removed the experimental order builder and its tests, retained manager rendering support for historical order cards. The original cta_copy + cta_url flow is again the only outgoing charge format. Android and Web delivery remain unresolved; no new cross-platform success claim. Do not reintroduce review_and_pay as a substitute for the requested two-button message. Collect actual delivery/negative ACK diagnostics before another wire-format experiment.

### Direct text-only native flow candidate

Following the rejected order-card experiment, use the direct interactiveMessage form for copy-button messages without media by default: no viewOnce wrapper, no header, omit empty footer, messageParamsJson empty string, messageVersion 1. The biz node uses current epoch seconds and quality_control, without bot. Reference: https://github.com/mrifqidaffaaditya/WA-AKG/issues/112 and fix f2d5e4c. That report shows text-only CTA combinations working on phone and Web, but it is not a test of CloudBR. Set PIX_WHATSAPP_FORMAT=legacy to restore the previously iOS-confirmed wrapped flow. Enable WHATSAPP_INTERACTIVE_DIAGNOSTICS=true to log message ACK and receipt IDs, types and errors without message payloads or JIDs; correlate with the sent ID. A receipt does not guarantee visual rendering. No automatic second message. Both recipient platforms and Web still need validation.

### Direct native-flow candidate rejected

The operator reported c2df090 did not appear on either iOS or Android. Restore the exact outgoing protocol at 1b91cfb (previous iOS-confirmed baseline) and retain opt-in passive diagnostics only, including the original generated message ID and button types for correlation with ACK and receipt logs. Do not change wire metadata again without actual evidence. Android/Web unresolved; iOS recovery must be retested. No fallback duplication, no new dependency patch, no banking changes.

To diagnose, deploy the restored build with WHATSAPP_INTERACTIVE_DIAGNOSTICS=true, send a single low-value test charge, and collect lines containing whatsapp-delivery from the Evolution API service logs. Compare interactive-relay IDs with ack and receipt IDs. Missing receipt, negative ACK and delivery receipt without UI rendering are distinct outcomes. Do not assume receipt proves rendering. Disable diagnostics after testing.

### Comparative delivery trace and sender identity correction

Operator trace 2026-12-08: ordinary message 3EB02CBBD5C2AFE9DF7235 got read receipt; Pix native copy+URL 3EB0D3ACD83871B5920FE6 got ACK then inactive/sender receipts, no recipient delivery/read receipt in captured window. Earlier charge behaved similarly. Preserve the previously iOS-confirmed envelope, mixed biz node, buttons and text stanza type. Upstream rc14 ordinary sendMessage explicitly calls generateMessageIDV2(sock.user?.id), but CloudBR raw generateWAMessageFromContent previously omitted that sender input for interactive charges; align native copy message ID generation with ordinary sends while preserving explicit caller IDs. Preserve the generated key instead of incorrectly assigning a direct PN recipient as participant. Extend opt-in diagnostics with address family, envelope, sender LID availability and receipt metadata only. These are concrete consistency corrections, not proof of server routing cause. No alternate automatic send, no forced PN/LID mapping, no bank changes. Test recipient Android, iOS and Web. Reference: https://github.com/WhiskeySockets/Baileys/blob/v7.0.0-rc14/src/Socket/messages-send.ts and src/Utils/messages.ts. 

### Structured native flow compatibility experiment

Operator confirmed iOS display after 912f735; Android still absent and Web shows unsupported message. Trace contains one interactive message with delivery/read receipts and another with only ACK/sender/inactive. Preserve baseline as default; set PIX_WHATSAPP_FORMAT=structured to test bottom_sheet.in_thread_buttons_limit=2 and distinct action IDs while keeping viewOnce, message ID generation, relay nodes, and bank payload unchanged. No synthetic offers, extra actions or duplicate sends. Reference examples: https://isolatedlabs.github.io/baileys/ and https://github.com/yemo-dev/baileys (examples are not evidence of cross-platform success in CloudBR). Diagnostic flowParams shows the configured experiment. Remove variable or set legacy to restore the iOS-confirmed baseline. Added protobuf roundtrip regression test; build and actual recipient tests still required. This is an experimental compatibility change, not a verified resolution.

### Pix-specific copy action experiment

Structured mode failed on Android/Web in the operator's 14:46 trace. The Android reverse-engineering report https://docs.baron0.com/WA_SERVER_DRIVEN_UI/ section 4.1 identifies cta_pix_code_copy in the native action registry, but does not establish its JSON schema or mixed-flow compatibility. The cited mixed allow-list excerpt explicitly names cta_copy, not the Pix-specific variant. Opt in with PIX_WHATSAPP_FORMAT=pix-native to test a single action-name substitution using the same copy_code/display_text parameters (hypothesis, not verified schema), existing cta_url, envelope and relay nodes. Sender-based message ID and generated key handling apply to both action names. Diagnostics identify pix-native. Default remains baseline. No second send or bank changes. Revert to legacy if not rendered; do not claim cross-platform success without actual recipient tests.

### Batched delivery receipt persistence fix

At 14:48:07 the operator supplied a DELIVERY_ACK for structured Pix message 3EB0B8A6BD86CBF284DEB8, in a batch with another message. Both update keys omitted remoteJid. Prisma rejected MessageUpdate.create because remoteJid is required, aborting the batch. Recover missing remoteJid from the unique stored original key scoped to instanceId (including protocol ID mapping), before deduplication, webhook and database processing. Skip unresolved or ambiguous keys rather than inventing a JID. Isolate errors per update so the rest of the batch can proceed. This corrects server-side receipt processing; the ACK is not proof that Android/Web displayed the message. No outgoing protocol changes. Build and runtime tests pending.

### Interactive diagnostic laboratory

Manager instance Charges page includes a dedicated lab for A URL only, B copy only, C copy then URL, D URL then copy, with wrapped/direct envelope selection. Admin-only tenant-scoped endpoints under /pix/diagnostics; fixed non-payable test payload and example.com URL, one explicit send per run, no bank calls or automatic fallback. Records relay ID, address family, raw ACK/receipt and status events with local timestamps in bounded process memory (one hour, lost on restart, requires same API process). Manual per-platform observations stay in the browser component; not persisted. Production Pix format is unchanged. Build and integration tests pending; no claim of compatibility.

### Advanced diagnostic matrix

Operator lab: URL-only direct read in 0.8s; copy-containing tests received ACK without recipient delivery/read in shown window. Web visual results were not separated by sender/recipient. Advanced lab now supports wire text/media, encrypted mediatype none/native_flow, verified PN/LID mapping, biz on/off, flow name mixed/cta_copy/cta_url, protobuf messageVersion 1/2/3, dummy or EMV-shaped nonpayable payload using reserved example.invalid address, and separate visual observations for sender/recipient on each platform. JSON exports run configuration, events and observations. The rc14 postinstall patch consumes a diagnostic-only mediatype override before building the stanza, never emits the internal attribute, and leaves ordinary messages unchanged. No retry override, no real charges, no production format changes. Options experimental, not protocol guarantees. Build and real device validation pending. Records remain process-local and observations page-local until exported.
