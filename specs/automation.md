# AUTO — fluxos, campanhas e horário de atendimento

## AUTO-01 — execução de fluxos

Preservar execução por instância/contato, definição snapshot por sessão, validação de grafo e portas fixas, idempotência de início/reply. Tipos atuais: botões, texto terminal, mensagem não terminal, captura de texto, definição de variável, condição, handoff. Variáveis são case-sensitive, nomes e tamanho validados; manter proteção contra prototype pollution e loops (50 passos por transição, 1000 por sessão). Uma resposta capturada não deve interromper indevidamente fluxos novos; histórico de sincronização não dispara automação. Fluxo existente com botão deve continuar funcional.

- Handoff encerra fluxo e encaminha atendimento humano opcionalmente a departamento sem roubar posse de ticket ativo. Handoff não envia mensagem por si; mensagem anterior pode anunciar.
- A execução não pode realizar envios duplicados em replay, timeout ou restart. Separar preview/simulação de envio real e criação de tickets.
- Código: `automation.definition.ts`, `automation.service.ts`, `automation-reply.ts`, frontend `pages/instance/Automation/`.
- Guias: [chat automation](../docs/chat-automation.md), [advanced automation](../docs/cloudbr-advanced-automation.md). O guia inicial descreve apenas o motor antigo; o guia avançado acrescenta tipos e captura.

## AUTO-02 — versão, simulação, diagnóstico

Manter import/export JSON validado, revisão, restauração como rascunho, histórico limitado de execução/diagnóstico. Simulador é local e não deve enviar WhatsApp, chamar APIs externas ou criar ticket. Dados de respostas de contato não devem ir a logs/diagnósticos indiscriminadamente. Mudanças de fluxo não alteram sessão ativa que usa snapshot. Testar nós existentes e novos, grafos inválidos, caminho de erro, revisão e reinício.

## AUTO-03 — expediente

Preservar períodos semanais, timezone configurado, feriados, férias e exceções inclusivas, com mensagem automática ou fluxo existente conforme configuração. Ver `office-hours.service.ts`, frontend `OfficeHours/`. Evitar uso da timezone do host; avaliar data local do estabelecimento. Testar passagem de dia, exceção sobre semana, fuso, fallback quando fluxo indisponível e não duplicar resposta.

## AUTO-04 — campanhas

Preservar disparos com seleção de destinatários/instância, agendamento via campo existente, claim condicional atômico e reprocessamento explícito de falha. Envio incerto fica para revisão, sem requeue cego. Consentimento e opt-outs, quando aplicáveis, devem ser respeitados; não marcar enviado sem confirmação do provedor. Testar concorrência, atraso, cancelamento e restart em staging com dados sintéticos. Não disparar campanha real como teste automatizado. Campanhas recorrentes/aniversário, segmentação avançada e relatórios completos não são assumidos implementados; ver [inventário](roadmap.md).

- O editor de nova campanha oferece a mesma sintaxe textual do WhatsApp usada no chat: negrito, itálico, tachado, monoespaçado, código inline, citação, listas e emojis. Aplicar a formatação à seleção, preservar cursor/seleção ao inserir emojis ou variáveis e respeitar 4.000 caracteres também nas inserções por botão. A prévia deve renderizar a formatação e substituir variáveis por dados de exemplo; o payload da campanha continua texto puro com marcadores WhatsApp para envio como texto ou legenda. Não enviar campanha durante a prévia.

## AUTO-05 — contatos e CRM

Preservar contatos, nomes personalizados, campos de ticket, relação PN/LID, etiquetas e pesquisas. Importação/exportação e deduplicação futuras devem prever dry-run, validação, consentimento, transação, auditoria e isolamento por empresa/instância, sem mesclar por nome. Não confundir campos do ticket com campos no contato.

Testes: `tests/service-desk.test.mjs`, testes específicos de novos nós, campanhas e integração externa quando implementados. A inclusão de qualquer recurso pendente exige requisitos, autorização, testes negativos e atualização de [roadmap.md](roadmap.md).
