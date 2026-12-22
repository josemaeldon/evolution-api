# Modelo de mudança de contrato

Copiar este modelo quando houver mudança relevante (protocolo, schema, autorização, concorrência, novo produto ou incidente). Para correções pequenas, atualizar diretamente a spec afetada e os testes.

- **Título / ID de contrato / estado**: planejado | implementado | validado | revertido
- **Solicitação do mantenedor** e problema observado:
- **Comportamento atual** (referência ao arquivo, teste, HEAD, evidência):
- **Comportamento esperado** e não objetivos:
- **Critérios verificáveis**: dado/quando/então; caminho normal, negativos, duplicidade, timeout, permissões e legado conforme domínio.
- **Escopo técnico**: frontend, API, worker, eventos, providers, schema ambos, migração, configurações, integração.
- **Decisões/alternativas**: por que preservar ou mudar contratos; riscos, efeitos colaterais e compatibilidade:
- **Plano**: passos, ordem de dependências, mudanças e rollback seguro:
- **Teste/validação**: comando, cenário, esperado/observado, resultado, ambiente. Separar unitários, CI, E2E, dispositivos reais e produção.
- **Publicação**: commit, branch, workflow, imagem/tag, deploy (confirmado ou não), necessidade de backup/config.
- **Pendências**: limitações, fatos não verificados e próximo passo; atualizar inventário.

Nunca incluir credenciais, dados de contatos, traces contendo segredos ou payloads bancários reais.
