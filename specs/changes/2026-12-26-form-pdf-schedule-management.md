# 2026-12-26 — Edição e exclusão individual de PDFs programados

- **Título / ID de contrato / estado**: Gestão de programações PDF / ARCH-06 / implementado em fonte, validação operacional pendente.
- **Solicitação do mantenedor**: editar e excluir uma programação na aba PDFs programados do formulário.
- **Comportamento atual no HEAD inicial `53f12d0a`**: a UI criava jobs, cancelava os `queued` e apagava todo o histórico terminal; não permitia editar nem excluir uma linha. O worker selecionava um job vencido e o reivindicava apenas pelo status, podendo usar dados lidos antes de uma edição.
- **Comportamento esperado**: uma linha `queued` oferece edição do contato, horário, repetição, filtros e campos. Uma linha `queued` ou terminal pode ser excluída individualmente; `sending` não pode ser alterada. Cancelamento e limpeza global existentes continuam disponíveis.
- **Critérios verificáveis**:
  - Dada uma programação `queued` da instância, quando é editada com dados válidos, então o registro existente é atualizado atomicamente, sem criar outro job, e o dia âncora mensal acompanha a nova data.
  - Data inválida, a menos de um minuto, a mais de 365 dias, JID inválido, repetição ou filtros inválidos retornam 400. Job iniciado, excluído ou de outro formulário/instância retorna 409 sem alteração.
  - Excluir uma linha `queued` ou terminal remove apenas ela; `sending` e linhas de outro formulário/instância não são removidas. Excluir `queued` impede futuros envios.
  - Se o worker leu um job antes de uma edição, ele só o reivindica caso ainda esteja vencido e recarrega a configuração depois do claim. Nenhuma prévia ou edição envia PDF.
- **Escopo técnico**: `PUT /forms/:instanceName/:formId/schedules/:scheduleId`, `DELETE /forms/:instanceName/:formId/schedules/:scheduleId/remove`, UI ChatForms e worker PDF. Sem mudança de schema ou migração.
- **Decisões**: manter a rota anterior de cancelamento e a limpeza de histórico; usar `updateMany`/`deleteMany` condicionais por status e escopo para disputar corretamente com o worker. Exclusão é definitiva; a UI pede confirmação.
- **Teste/validação**: suíte Node 24, builds API/Manager e teste local de UI; testes de fonte/contrato não equivalem a teste de concorrência com PostgreSQL nem a recebimento em WhatsApp.
- **Publicação**: não solicitada; sem commit, imagem ou deploy nesta alteração.
- **Pendências**: validar operações concorrentes e envio recorrente em staging com banco e contato de teste antes de afirmar comportamento em produção.
