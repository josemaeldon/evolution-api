# CloudBR Chat — WhatsApp voice and video calls in the main image

## Scope and isolation

The main `latest` image now ships both the existing patched Baileys 7.0.0-rc14 and the opt-in Baileys 7.2.4, baileys-voip 0.1.2 and node-datachannel 0.33.7 under `/opt/cloudbr-voip`. The old socket remains the default. Only exact instance names in `CLOUDBR_VOIP_INSTANCES` use the new socket. No changes to Pix messages, the payment flow or the standard WhatsApp socket are made. This is not the official Meta Calling API. The new socket is not certified against the existing legacy patches; **use a separate test number/instance and test the original message and payment flows before any production migration**. Back up instance credentials/state first; switching socket versions may affect stored authentication state.

## Portainer / Swarm staging

After the GitHub Actions `publish-main` job succeeds, use the normal image:
```yaml
image: ghcr.io/josemaeldon/evolution-api:latest
environment:
  - CLOUDBR_VOIP_INSTANCES=teste-ligacoes
```
Keep the other existing variables and volumes configured according to the staging environment. Use one replica (live calls are process-local), HTTPS, and a proxy that forwards WebSocket upgrades on the same domain, including `/cloudbr-call-media`. Traefik usually handles WebSocket upgrades automatically on the existing host router. No published extra port is needed. Permit outbound media relay connectivity; HTTPS proxying alone does not guarantee WhatsApp relay access. In instance settings, disable automatic call rejection and do not configure a competing Wavoip token for the test instance. Leave the variable absent to keep all instances on the legacy runtime. The base image is built first; the complete main image must pass runtime-import, H.264 and both actual Baileys protobuf smoke tests before the latest tag moves. The voip-preview tag is retained as a compatibility alias of the same complete image.

## Chat controls

Open an individual conversation in the enabled instance and click the phone or video icon. Allow microphone/camera access. Pending incoming individual calls appear in a floating panel in the lower-right corner of all authenticated Manager pages, including when another instance is selected. The global status request checks every authorized VoIP instance. Accept or decline; active calls provide mute, camera and hangup controls. Changing Manager pages or instances preserves the call. Refreshing, logging out or leaving the Manager terminates the call. The UI waits for the actual provider state rather than using a successful request as proof of a live media connection.

## Technical details and limitations

- Instance authentication and existing ticket assignment checks apply to call discovery and controls. An operator may answer an unassigned waiting ticket only within their department (or if no department is configured); accepting claims the ticket atomically. One operator can claim a call at a time, and only one claimed call per instance is supported. A cryptographically random single-use media token (30-second lifetime) authorizes the binary Socket.IO session; bounded frames and disconnect/timeouts release the call. No audio or video is recorded or written to disk.
- Browser microphone PCM is resampled to 16 kHz and sent in 60 ms frames. Video currently uses bounded 320×240 YUV420p frames at 10 fps and receives raw RGBA frames decoded by FFmpeg. This prototype uses uncompressed browser/server media and is bandwidth intensive (especially video); use a stable connection. WhatsApp-side audio/video encoding is handled by the VoIP engine.
- Active call state is process-local; no persistent call history, group calls, video upgrades, transfer, recording, multi-replica support or official Meta API calls yet. Browser must remain open and should be tested on Safari iOS, Chrome Android and desktop browsers. No promise of interoperability before a live pilot.
- Both socket runtimes share the same native-flow payload/relay contract and exactly one bank Pix URL action. The new socket uses its own message generator and native diagnostic encMediaType option. The installed protobuf smoke test verifies the exact URL, title, copy payload and reply ID, but it is not a recipient-delivery test. Existing buttons/Pix must still be retested on a recipient when using the new socket. For rollback, remove the instance from the allowlist and restart; restore staging credentials if required.

## Acceptance checklist

1. Test voice from a separate WhatsApp contact to the staging number and vice versa; both sides must hear each other.
2. Repeat video in both directions; verify incoming and outgoing picture, mute, camera off/on and remote/local hangup.
3. Try a second operator claiming the same incoming call; only the first claim succeeds. Verify another instance cannot see or control the call.
4. Check Chrome/Safari controls and microphone/camera denial, disconnect and reconnect.
5. Verify text, images, ordinary interactive buttons and exactly one native Pix URL button on actual WhatsApp recipients; review docs/cloudbr-pix-whatsapp.md.
6. Measure bandwidth/latency and check logs for media relay or FFmpeg failure. Do not enable on production until all items pass.

API: `GET /cloudbr-calls` returns all authorized VoIP instances and their accessible calls; `GET /cloudbr-calls/:instanceName` returns readiness and accessible calls; `POST /cloudbr-calls/:instanceName/start` accepts {remoteJid, video}; `POST /cloudbr-calls/:instanceName/:id/accept` claims; `POST /cloudbr-calls/:instanceName/:id/end` ends or rejects. The authenticated start/accept response includes a transient media token; never log it.

### Group metadata rate limits
Background group metadata lookups are deduplicated by JID and serialized per instance, with at least one second between requests and a bounded queue. A WhatsApp 429 / rate-overlimit pauses these queries for 60 seconds, increasing on repeated limits up to five minutes; stale cached metadata can be used during the cooldown. The cooldown does not stop the WhatsApp connection or direct calls. No new environment variables are required.

### Diagnosing incoming calls

The raw live Baileys offer (and its normalized call event) now creates the global incoming panel immediately; the panel is reconciled with the VoIP manager's actual ringing offer, using the same call ID to avoid duplicates. The answer action is enabled only when a real VoIP offer is available. Offline or group notices are excluded. No raw signaling payload is retained by CloudBR call state.

When testing, search the evolution container logs for `[CloudBR Call]`:
- `VoIP incoming listeners installed` and `VoIP socket ready`: the connection uses the calling runtime.
- `incoming signal: waiting for VoIP offer`: WhatsApp sent a live offer.
- `incoming ready: VoIP offer` or `incoming ready: VoIP offer reconciled`: the call is available to answer.
- `VoIP engine error: ...`: the engine reported an error; the message is classified without logging caller identifiers or cryptographic signaling.

If the raw incoming signal appears but no VoIP offer becomes ready, the panel reports that the engine has not released the call. This is not proof that the engine can establish media: send the diagnostics from a live incoming test. If no signal appears at all, verify one replica, the enabled instance name, and actual image version before restarting the connection.
