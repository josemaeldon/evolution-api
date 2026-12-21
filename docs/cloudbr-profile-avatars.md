# CloudBR Chat — profile avatars
The Manager chat list, active conversation, group sender avatars and contact
lists no longer load WhatsApp CDN URLs directly. Those URLs can expire and
return HTTP 403, even if the contact still has a visible photo.

The authenticated `POST /chat/fetchProfilePictureImage/:instanceName` endpoint
accepts `{"number":"5511999999999@s.whatsapp.net"}` (also LIDs and group JIDs).
It returns verified raster image bytes or 204 when no current image is
available. Existing `fetchProfilePictureUrl` behavior is unchanged.

The API first tries the stored URL, skips recognizable expired URLs, and
requests a new URL once when necessary. A successful replacement updates the
existing instance-scoped contact row when the URL fits its existing field.
Downloads accept HTTPS Meta/WhatsApp CDN domains only, do not follow redirects,
time out after five seconds and are limited to 512 KiB. Responses are validated
by image signature. Cache entries are isolated by instance and JID; positive
entries last 20 minutes and negative entries three minutes. The in-memory
cache has hard size and entry limits, four concurrent loads and a bounded
queue. WhatsApp metadata refreshes are serialized per instance with a one-second
gap. The web client starts requests only for visible or nearby avatars and
displays the existing fallback icon when a picture is unavailable.

No configuration or database migration is required. The endpoint does not
bypass WhatsApp privacy settings or guarantee that a contact shares an image.
After deploying, check that the chat no longer requests expired CDN JPEG URLs,
that visible contact/group avatars refresh, and that a contact with a private
or missing profile picture displays a fallback without repeated requests.
