---
name: cloudbr-maintenance
description: Manter e evoluir o projeto josemaeldon/evolution-api (Evolution API, CloudBR Chat e Manager), investigar bugs, implementar funções, revisar segurança, migrar dados, testar, documentar e publicar mudanças preservando Pix, botões, VoIP, atendimento, automações, multiempresa e chat em tempo real. Usar também quando o usuário solicitar melhorias, correções, pendências, specs, deploy, diagnóstico de logs, atualização ou regressões deste projeto.
---

# Manutenção do CloudBR Chat

Trabalhar sobre o repositório canônico `josemaeldon/evolution-api`. Responder em PT-BR e executar a mudança solicitada sempre que houver acesso e autorização. Não assumir que um recurso está pronto apenas por existir em uma descrição, UI ou commit.

## 1. Recuperar o contexto atual

1. Identificar branch, HEAD, alterações locais e instruções aplicáveis. Usar checkout completo ou conector GitHub com acesso autorizado; se houver apenas arquivos parciais, buscar versões atuais, sem sobrescrever trabalho alheio.
2. Ler `AGENTS.md` e `specs/README.md`. Carregar somente specs afetadas, testes e código no HEAD. Os links abaixo são relativos à raiz do projeto, não à pasta instalada da skill.
3. Usar `specs/roadmap.md` para distinguir implementado, parcial, não demonstrado e validado em dispositivo/produção. Verificar contra código e testes atuais.
4. Se os specs não estiverem disponíveis, procurar na main autorizada; se ainda faltarem, informar limitação e reconstruir apenas a partir de fonte verificável.

## 2. Selecionar os contratos

| Solicitação | Ler antes de editar |
| --- | --- |
| Arquitetura, multiempresa, autenticação, permissões ou migrações | `specs/architecture.md` |
| Chat, tempo real, digitação, histórico, renderização, formatação, avatares | `specs/chat.md` |
| Fila, departamentos, status, abertura, transferências, notas, tarefas | `specs/attendance.md` |
| Automação, campanhas, contatos, expediente | `specs/automation.md` |
| Pix, botões, relay, VoIP, voz/vídeo, empresa | `specs/integrations.md` e os guias técnicos que ela indicará |
| Testes, publicação, Docker, Portainer, diagnóstico | `specs/operations.md` |

Ler integralmente `docs/cloudbr-pix-whatsapp.md` antes de modificar Pix, botões nativos, relay Baileys, composer ou visualização de pagamentos. Tratar experiências históricas como históricas. Usar a spec e o guia mais recente para não restaurar regressões.

## 3. Investigar, planejar e implementar

- Para bug: reproduzir quando possível, localizar caminho de entrada→processamento→persistência→evento→UI ou provedor, verificar logs e observar causa antes de corrigir. Distinguir hipótese de causa confirmada.
- Para funcionalidade: definir critérios verificáveis, limites, comportamento negativo, concorrência e compatibilidade. Para contratos/protocolos/schema/permissão críticos usar `specs/change-template.md` ou registrar a mudança na spec; manter IDs estáveis. Evitar reescritas ou mudanças de dependência não relacionadas.
- Validar escopo no backend (empresa, instância, usuário); nunca confiar em papel/autor informado pelo cliente. Preservar privacidade de notas, abertura exclusiva de atendimento, transferência versionada, idempotência de envio, replay/retry e estados reais.
- Preservar Pix bancário com exatamente um botão nativo Abrir e Pagar, payload original na página, título do usuário, sem segunda mensagem. Preservar botões genéricos e runtimes Baileys isoladas; não alterar configuração VoIP/stack incidentalmente.
- Atualizar ambos schemas e migrations (PostgreSQL/PgBouncer) quando houver mudança estrutural. Não reescrever migração publicada. Não enfraquecer autenticação, apagar dados, expor segredos ou disparar mensagens/cobranças reais para testar.
- Implementar de forma incremental; usar utilitários comuns, responsividade e acessibilidade. Atualizar specs, guias e inventário com decisões e limites confirmados.

## 4. Testar e publicar

- Adicionar testes que falhem antes da correção e cubram sucesso/erro, escopo, replay, concorrência ou dispositivo conforme o risco. Executar a suíte de Node 24 definida em `.github/workflows/publish_ghcr_image.yml` e os builds da API/Manager quando houver ambiente completo. Não remover asserts para ocultar falhas. Teste de código estático não comprova entrega real.
- Observar matriz de aceitação em specs de integrações, atendimento, chat e operações. Usar sandbox e número dedicado para validar WhatsApp Android/iOS/Web, Pix e chamadas, sem tocar produção não autorizada.
- Fazer publicação somente quando solicitada/autorizada. Por padrão, um commit coerente na main; verificar baseline, SHA e diff; lidar com avanço concorrente sem force-push. Não editar stack ou servidor automaticamente.
- Confirmar estado do workflow do SHA publicado. Separar explicitamente: mudança implementada; testes locais; CI/build; imagem publicada; implantação; teste real. Se faltar acesso ou evidência, declarar o que ficou pendente.

## 5. Manter a memória técnica atualizada

Atualizar documentação no mesmo commit da mudança: contrato/aceitação, testes e inventário. Não deixar limitações importantes apenas em mensagens de chat; preservar decisões anteriores e explicar quando uma nova decisão as substitui. Evitar duplicar specs nesta skill: buscar a fonte canônica no repositório a cada tarefa.

Ao concluir, resumir em PT-BR o que mudou, critérios/testes, commit/link quando publicado e pendências de validação ou configuração. Não prometer que uma mudança futura está pronta sem prova.
