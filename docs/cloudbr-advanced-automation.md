# Advanced automation

The existing button and final-text nodes remain supported. In the Manager's Automation editor, add:
- **Enviar mensagem**: sends text and continues through the `next` output.
- **Capturar resposta**: sends a prompt, waits for the next nonempty text message and stores up to 4096 characters in a named session variable.
- **Definir variável**: assigns a literal or interpolated value.
- **Condição**: follows `yes` or `no` using equality, substring, or nonempty-value checks (case-sensitive).
- **Atendimento humano**: ends the automation and creates/reopens a queue ticket, optionally for a department; retains existing active assignment. No message is sent by this node.

Connect every output. Use `{{resposta}}` to insert a captured variable, e.g. in a subsequent text message. Unknown variables render empty. Names are case sensitive, ASCII letters/digits/underscore, starting with a letter, maximum 40 characters. Automatic chains are bounded to 50 steps per transition and 1000 steps per session. Text nodes still end flows; use the nonterminal message node before handoff if an announcement is needed.

The local simulator evaluates input, conditions and variable assignment without dispatching messages or creating tickets. The history panel shows the last 200 recorded steps, including interrupted or failed executions, without response contents. History survives replacement of the current session, and is deleted with its flow.

API (existing instance authentication applies):
- `GET /automations/:instanceName/departments`: department ID/name choices.
- `GET /automations/:instanceName/:flowId/executions`: latest execution-step records.
- The existing definition CRUD/import/export supports the new kinds and their fixed ports.

Database: deploy migration `20261221010000_advanced_automation` for either PostgreSQL or PgBouncer. Existing sessions get empty variables. An uncertain in-flight send is not automatically retried. Verify on a test contact before enabling existing triggers, including branch behavior, human queue routing and the original button flows. This change does not modify Pix or native WhatsApp button protocol.
