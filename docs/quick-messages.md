# Quick messages in CloudBR Chat

The conversation composer has a **Mensagens rápidas** button. Operators can create, search, edit, delete, and select saved messages. Selecting one inserts its text into the composer for review; the normal send action sends it. The current draft can be used as the starting text when creating a saved message.

Messages are shared by operators of the same instance and stored in PostgreSQL. Each record has a title (up to 80 characters) and text (up to 10,000 characters). An instance can store up to 200 messages. Records are removed when the instance is deleted.

The editor preserves WhatsApp text markers for bold (`*text*`), italic (`_text_`), strikethrough (`~text~`), monospace (three backticks), quotes (`> `), bulleted lists (`- `), and numbered lists (`1. `). Emoji, line breaks, and the existing contact variables such as `{{nome}}` are also preserved. Contact variables are resolved by the conversation composer when sending, so the saved text can be reused for different recipients.

## API

All routes require the same instance API key or authorized manager session as other chat routes. Manager users may access these routes only for an instance in their company. The instance name is part of each route.

| Method | Route | Result |
| --- | --- | --- |
| GET | `/chat/quickMessages/:instanceName` | List saved messages, sorted by title. |
| POST | `/chat/quickMessages/:instanceName` | Create a message from `{ "title": "...", "text": "..." }`. |
| PUT | `/chat/quickMessages/:instanceName/:messageId` | Replace title and text, scoped to the instance. |
| DELETE | `/chat/quickMessages/:instanceName/:messageId` | Delete a message, scoped to the instance. |

POST returns 201, GET and PUT return 200, and DELETE returns 204. Invalid content or the 200-message limit returns 400. A missing instance or message returns 404. Deploy the `20261219000000_quick_messages` migration before using the feature.
