# CloudBR Chat — especificações vivas

Repositório canônico: `josemaeldon/evolution-api`, branch `main`. Baseline de inventário: `1f2915d0c40e9ce9a22affc6100caba939868027`. Estas especificações descrevem contratos a preservar, não certificação de produção.

## Como usar

1. Ler [AGENTS.md](../AGENTS.md) e a especificação do domínio, antes de editar código.
2. Verificar o HEAD atual, a implementação e os testes; não presumir que uma descrição antiga é o estado atual.
3. Registrar requisitos novos ou alterados por ID estável no domínio correspondente. Usar o [modelo de mudança](change-template.md) para mudanças de contrato, migração, protocolo, autenticação ou concorrência.
4. Implementar, testar comportamento normal e falhas, documentar limites e atualizar o [inventário](roadmap.md).
5. Publicar somente quando autorizado. Preservar histórico, não forçar push e verificar o SHA publicado.

| Domínio | Contratos | Especificação |
| --- | --- | --- |
| Arquitetura, isolamento, permissões, dados, segurança e entrada pública | ARCH-01–07 | [architecture.md](architecture.md) |
| Chat, tempo real, presença, mensagens, formatação, mídia | CHAT-01–07 | [chat.md](chat.md) |
| Atendimento, filas, notas, transferências, histórico | DESK-01–07 | [attendance.md](attendance.md) |
| Automação, campanhas, contatos, expediente | AUTO-01–05 | [automation.md](automation.md) |
| Pix, botões nativos, telefonia | PAY-01–03; CALL-01–03 | [integrations.md](integrations.md) |
| Testes, release, diagnóstico e continuidade | OPS-01–06 | [operations.md](operations.md) |
| Funcionalidades existentes, parciais e pendentes | Inventário | [roadmap.md](roadmap.md) |

## Fontes e precedência

- A solicitação explícita mais recente do mantenedor define a mudança pretendida, respeitando segurança e compatibilidade.
- Estes contratos documentam o comportamento pretendido; a árvore atual, testes executados e verificações reais determinam o comportamento observado.
- Guias em `docs/` contêm detalhes de API, migração e histórico. Quando houver divergência, registrar a divergência; não restaurar uma decisão histórica automaticamente. Particularmente: Pix URL-only prevalece sobre o antigo botão de copiar; política VoIP por empresa prevalece sobre uso exclusivo de variável; o histórico de chamadas passou a persistir; o atendimento explícito e a reabertura por nova mensagem sucedem a primeira versão do service desk; fluxos já têm novos tipos de nó.
- Uma implementação parcial não deve ser marcada como completa por conter UI, mocks ou um teste estático. Atualizar documentação junto com código e testes.
- Não guardar tokens, certificados, logs com dados pessoais ou credenciais nestes arquivos.
