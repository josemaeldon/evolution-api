# DESK — atendimento humano e privacidade

Guias operacionais: [service desk](../docs/service-desk.md), [attendance](../docs/cloudbr-conversation-attendance.md), [conversation status](../docs/conversation-status.md), [timeline](../docs/conversation-timeline.md).

## DESK-01 — estados e abertura

Modelo: `waiting` = **Disponível**; `active` = **Em atendimento**; `closed` = **Encerrada**. Mostrar status e atendente na lista e menu Status da Conversa no chat. O status não substitui a confirmação de abertura:
- Leitura permitida antes de atendimento. Envio humano em conversa individual exige abrir explicitamente.
- Primeiro atendimento: **Abrir conversa**. Depois de abertura/encerramento anterior: **Reabrir conversa**. Derivar do histórico, não apenas da confirmação vigente.
- Atribuição automática, mudança para active ou transferência não autorizam envio sem abertura pelo novo atendente. Grupos, API externa e automações internas mantêm contratos específicos.

## DESK-02 — exclusividade e transferência

- Operações de claim/transferência usam versão e transação para não permitir duas confirmações indevidas. Operador concorrente solicita permissão; proprietário pode aceitar/recusar. Pedido privado no chat, visível somente aos envolvidos e admins autorizados; nunca enviar ao WhatsApp.
- Admin pode assumir sem pedido e atribuir a um operador ativo da própria empresa. Verificar versão, ciclo, identidade e escopo no backend.
- Transferência, encerramento e retorno à fila limpam confirmação; histórico de atendente/transferência não é removido. A antiga pessoa não pode enviar pelo Manager após perder posse.
- Aceitação: dois operadores tentam abrir ao mesmo tempo, transferência recusada/aceita, admin atribui, stale request falha, outro tenant não acessa.

## DESK-03 — nova mensagem após encerramento

Uma mensagem nova e direta do contato, com timestamp posterior ao fechamento, reabre o ticket para Disponível, desarquiva, limpa assignee e confirmação, preserva departamento, preferências e histórico. `awaitingReopen` impede redistribuição automática antes de ação explícita; preservar evento de ciclo anterior e métricas. Não reabrir por outgoing, reação, eventos técnicos, replay ou importação histórica. Executar nos três canais suportados; não confundir `finalizedAt` da automação com status de atendimento humano.

Aceitação: fechar, contato enviar, ticket aparece Disponível; replay de mensagem anterior não reabre; dois eventos simultâneos não duplicam ciclo; outro atendente precisa abrir.

## DESK-04 — departamentos, filas e indicadores

Departamentos, membros, status disponível/ocupado/ausente, fila e autoatribuição opt-in ao disponível menos carregado. Preservar departamento e regra de elegibilidade; não atribuir a usuário desativado/outro tenant. Kanban, tags/campos de ticket, tarefas/lembretes existentes não são CRM completo. Indicadores atuais têm janela/amostra limitada; registrar limitações e não fabricar métricas de ciclos ausentes.

## DESK-05 — anotações privadas

`ManagerConversationEntry` é fonte de notas privadas e chamadas, não `Message`. Autor deriva da identidade autenticada. Usuário vê/edita/exclui próprias notas; admin de empresa pode gerenciar notas de sua empresa; superadmin global pode gerenciar todas. Guardar companyId de origem para não vazar após transferência de instância. Instância-only API key não acessa. Notas não seguem WhatsApp, webhooks, exportações ou automação; edição mantém autor/timestamp de criação e registra noteEditedAt. Formatação CHAT-04 também em edição. Histórico legado sem empresa identificável permanece restrito ao superadmin.

Pedidos privados de transferência e eventos de abertura/reabertura entram na linha do tempo da conversa ordenados com mensagens, chamadas e notas. Pedidos continuam visíveis apenas ao solicitante, responsável e admins autorizados; registros de abertura e reabertura ficam internos à empresa. Ao abrir ou reabrir explicitamente, registrar o usuário e o tipo de ação; reabertura automática por nova mensagem do contato também aparece como evento do sistema. Esses eventos são imutáveis e não são enviados ao WhatsApp.

## DESK-06 — histórico de chamadas

Registrar um item persistente por chamada (direção, áudio/vídeo, estado, timestamps e duração quando conectada); atualizar pelo call ID sem duplicar. Distinguir recusada, perdida, não atendida e erro quando o provedor informa. Não armazenar mídia. Não representar como conectada sem estado de provedor. Anotação e chamada são tipos distintos; edição/exclusão de nota não modifica chamada.

## DESK-07 — agendamento e satisfação

Manter agendamento único, lembretes, cancelamento antes de claim, revalidação de autorização na hora de envio. Resultado incerto requer revisão. CSAT registrado manualmente não equivale à pesquisa automática de satisfação. Relatórios devem distinguir dados observados de estados calculados.

Código: `src/api/services/desk.{service,logic}.ts`, `conversation-history.{service,logic}.ts`, frontend `pages/instance/Desk/`, `Chat/conversation-{status,timeline}.tsx`. Testes: `service-desk.test.mjs`, `conversation-history.test.mjs`, `cloudbr-call.test.mjs`. Testar ambos schemas PostgreSQL/PgBouncer, perfis, isolamento e concorrência.
