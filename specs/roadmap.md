# Inventário de funcionalidades e dívida técnica

Snapshot inicial baseado no HEAD `1f2915d0c40e9ce9a22affc6100caba939868027` e nos guias/testes do projeto. Não é auditoria completa do runtime. A cada mudança atualizar linhas impactadas com evidência de código/teste e data; não usar apenas esta lista para decidir que algo já funciona.

**I** = há implementação/documentação no repositório; não prova produção. **P** = parcial, restrita ou com lacunas conhecidas. **N** = não há implementação completa demonstrada neste inventário; investigar código antes de começar. **V** = validação real, em ambiente/versão e cenário registrados (sem dados pessoais). V é independente de I/P/N.

| Área | Estado inicial | Observação / contrato |
| --- | --- | --- |
| Multiempresa, admin/usuários, escopo de sessão/instância e logo por empresa após login | I | ARCH-02/08; login preserva marca padrão; links públicos de formulário, portal e pagamento usam logo da empresa quando configurada; validação em ambiente publicado pendente; schema e migrações dos dois providers |
| Departamentos/setores, fila, atribuição, transferência, distribuição, disponibilidade do agente | I | DESK-01–04; distribuição opt-in, reabertura explícita |
| Prevenção de atendimento simultâneo, abertura e pedido de transferência | I | DESK-02; validar concorrência, não afirmar lock distribuído universal |
| Status Disponível/Em atendimento/Encerrada, reabertura por mensagem | I | DESK-01–03 |
| Notas privadas editáveis/excluíveis por autor/admin, formatação e histórico de ligações | I | DESK-05–06, CHAT-04 |
| Histórico de atendimento, indicadores por departamento/agente, primeira resposta/resolução | P | Eventos e relatórios atuais com janela/amostra/ciclos limitados |
| Avaliação de satisfação | P | Registro manual; pesquisa automática pendente |
| ACK/envio/entrega/leitura/falha e tempo real/presença | I | CHAT-01–02; medir e verificar cliente real |
| Pesquisa de mensagens, pin, favoritos, arquivo, silêncio, exportação | P | Metadados/limites atuais; silenciamento de notificações completo não demonstrado |
| Agendamento único, tarefas/lembretes, cancelamento e revisão de envio incerto | I | DESK-07 |
| Transcrição e tradução | P/N | Há código de integração OpenAI/transcrição em canal; validar cobertura, UI e tradução antes de anunciar |
| Mensagens de modelo hidratadas | I | CHAT-03; renderização compartilhada no chat principal e incorporado; regressão de texto, citações, botões e metadados; mídia de cabeçalho e validação visual real pendentes |
| Formulários reutilizáveis compartilhados na empresa e avisos privados ao remetente | I | ARCH-06; modo único/permanente, link amigável e QR PNG, Pix opcional com Sim pré-selecionado, conta por formulário e QR/copia e cola na confirmação, mensagem de confirmação configurável, seções antes dos campos, filtros, 20 respostas por página, seleção de dados e linhas de escrita distribuídas por igual logo abaixo de cada seção nos PDFs exportados e programados, recorrência diária atualiza filtro Data por execução no fuso da instância, cabeçalho e seção repetidos por página, agendamento único/recorrente para 1 a 20 contatos com mensagens de validação específicas implementados em fonte; builds locais passaram; nova migração, banco, WhatsApp e provedores reais não validados; aviso privado continua associado a convites individuais |
| Histórico cronológico de pedidos privados e abertura/reabertura de atendimento | I | DESK-01/02/03/05; eventos internos combinados com mensagens; validação multiusuário/dispositivo pendente |
| Editor de textos e continuidade de lista | I | CHAT-04 |
| Mensagens rápidas, formulários e portal | I | Guias existentes; filtros Data dos PDFs usam calendário; PDFs programados permitem editar/excluir individualmente, além de limpar o histórico; uploads do Manager limitados a 100 MiB por arquivo; validação em banco/WhatsApp pendente |
| Fluxos: condições, captura, variáveis, handoff, simulação, execução e revisões | I | AUTO-01–02; histórico limitado; não confundir com agendamento |
| Fluxos: mídia automática, API/webhook integrado, execução por data/hora | N | Definir contratos de efeitos/segurança/retry antes de implementar |
| Expediente, feriados, férias, exceções | I | AUTO-03 |
| Agendamento de campanha, editor com formatação/emoji e reprocessamento controlado | I | AUTO-04; prévia local, envio externo não validado nesta alteração |
| Recorrência, aniversário, segmentação avançada, consentimento auditável, relatórios por entrega/leitura | N/P | Opt-out/consentimento e rastreio atuais precisam de auditoria; evitar disparo indevido |
| Kanban, campos personalizados no ticket, tarefas e histórico | P | Não equivale a CRM completo por contato |
| Campos personalizados no contato, CSV/Excel, identificação e unificação de duplicados | N | AUTO-05; importação/dedup com dry-run e histórico |
| Assistente integrado, resumo, classificação, base de conhecimento por empresa, etiquetas, roteamento inteligente | N/P | Integrações IA existentes não comprovam recursos nativos no chat; isolamento e revisão humana |
| Auditoria administrativa global, permissões personalizadas, 2FA, monitoramento completo | N/P | Existem guardas, eventos e auditoria setorial; lacunas de granularidade e abrangência |
| Botões e Pix Sicoob/Stripe/Mercado Pago | I | PAY-01–03; confirmar Android/iOS/Web antes de alterar protocolo |
| VoIP voz/vídeo, painel global, ativação por empresa | I | CALL-01–03; processo local, piloto real obrigatório |
| Avatares e rate limit de grupos | I | CHAT-05 |
| Landing page pública do Manager | I | ARCH-07; implementada no frontend, com prévia ilustrativa e contato comercial; logout retorna a `/` e login oferece retorno à página inicial nos dois modos; build e inspeção local desktop/mobile em 2026-12-24; implantação não verificada |

## Próximas etapas recomendadas (não autorização de implementação automática)

1. Estabilização: E2E multiempresa/concorrência; teste de migração ambos providers; latência/reconexão; presença e chamadas em dispositivos reais; regressões Pix.
2. Segurança/observabilidade: auditoria, autorização granular, 2FA com recuperação, diagnósticos estruturados.
3. Operação: recorrência/consentimento, relatórios completos, exportação/importação e dedup.
4. Fluxos e IA: mídia, integrações externas com allowlist e limites, dependências temporais e base de conhecimento isolada.

Registrar resultados reais em guia do domínio ou nota de mudança (SHA, versão, cenário, esperado/observado, estado, data); nenhuma célula é selo de homologação.
