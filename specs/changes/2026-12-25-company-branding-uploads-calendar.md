# 2026-12-25 — Logo por empresa, uploads e calendário de filtro PDF

- **Título / ID de contrato / estado**: Branding do Manager, upload de 100 MiB e filtros de data de PDF / ARCH-02, ARCH-04 / implementado, aguardando validação completa.
- **Solicitação do mantenedor**: permitir logo por empresa após autenticação; elevar limites de upload para 100 MB; selecionar Data em calendário em Exportar respostas e Programar envio do PDF; separar PDFs programados em aba e permitir excluir histórico.
- **Comportamento atual**: os filtros PDF guardam datas de resposta em `DD/MM/AAAA`; campos de Data eram texto; várias interfaces e rotas mantinham limites inferiores.
- **Comportamento esperado**: o calendário converte datas para o formato de resposta existente; recorrência diária continua aplicando a data de execução. O login público mantém CloudBR Chat e o Manager autenticado mostra a logo da empresa. Uploads do Manager aceitam até 100 MiB por arquivo com validação no servidor. PDFs programados ficam em aba própria; a limpeza remove somente registros terminais e preserva os agendamentos ativos.
- **Critérios verificáveis**:
  - Dado um filtro Data, quando a pessoa escolhe uma data no calendário, então o filtro usa `DD/MM/AAAA`.
  - Dado um envio diário programado, quando a data de execução muda, então o filtro Data acompanha a execução.
  - Dada uma empresa com logo, quando o usuário autentica, então o Manager recebe e mostra a logo; a tela pública de login continua sem logo tenant.
  - Dado um arquivo de até 100 MiB, os pontos de upload compatíveis não o rejeitam por um limite menor; arquivos acima disso são recusados no frontend e backend aplicáveis.
  - Dado o histórico de PDFs, quando o usuário o limpa, então registros concluídos/falhos/incertos/cancelados são removidos e os jobs queued permanecem.
- **Escopo técnico**: UI e API Manager, dois schemas Prisma e migrações PostgreSQL/psql_bouncer, limites compartilhados de upload, aba e limpeza de histórico de PDF, specs e teste de contrato.
- **Decisões/alternativas**: persistir a logo como WebP normalizado no campo `ManagerCompany.logo`; manter datas internas de resposta em formato brasileiro para não mudar os contratos dos filtros.
- **Plano**: adição de coluna nullable; rollback compatível removendo `logo` depois de voltar a versão anterior, sem perda de outros dados.
- **Teste/validação**: executar a suíte Node 24 definida pelo workflow, lint e builds do API e Manager; registrar resultados após execução.
- **Publicação**: será publicado em `main` conforme autorização explícita anterior; workflow e deploy serão reportados separadamente.
- **Pendências**: validação em runtime do upload máximo e visualização por usuário autenticado ainda depende de ambiente operacional; teste de navegador e recebimento real não são substituídos por testes de fonte.
