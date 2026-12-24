# OPS — ciclo de desenvolvimento e releases

## OPS-01 — preparação

- Ler instruções, HEAD, especificação afetada e documentos canônicos. Confirmar se a cópia local é checkout completo ou subset; não sobrescrever arquivos sem sincronizar com HEAD.
- Realizar busca de usos, testes, dependências e rotas antes de refatorar. Mudança pequena e modular; evitar reescritas não solicitadas.
- Identificar explicitamente regressões a excluir; registrar decisão técnica no modelo de mudança quando alterar protocolo, schema, autorização ou concorrência.

## OPS-02 — testes mínimos

A suíte real de publicação está em [publish_ghcr_image.yml](../.github/workflows/publish_ghcr_image.yml), Node 24. O comando vigente no baseline:

```bash
node --test tests/service-desk.test.mjs tests/chat-message-contrast.test.mjs \
  tests/cloudbr-call.test.mjs tests/pix-url-only.test.mjs \
  tests/profile-avatar.test.mjs tests/conversation-history.test.mjs \
  tests/company-voip.test.mjs tests/specs.test.mjs
```

- O script `npm test` do root não é substituto da suíte CI. Se adicionar teste separado, incluí-lo no workflow ou em um teste já executado. Não remover/relaxar assert para mascarar falha. Testes de regex/contrato não substituem testes comportamentais.
- Verificações de contrato que leem código-fonte devem tolerar espaços e quebras de linha do formatador, mantendo os termos, valores e a ordem semântica exigidos pelo contrato. A limpeza de lint da API em 2026-12-24 deixou `npm run lint:check` sem erros; o build da API/Manager e os 78 testes Node 24 passaram localmente. Isto não comprova entrega em dispositivo ou implantação.
- API (ambiente completo com deps/Prisma): `npm run lint:check`, `npm run build`. Manager: `npm --prefix evolution-manager-v2 run type-check` e `npm --prefix evolution-manager-v2 run build`. Conferir scripts e lockfiles atuais. Não confundir sintaxe ou testes unitários com build completo.
- Para banco: aplicar ambos conjuntos de migrations em cópia descartável/staging; `DATABASE_PROVIDER=postgresql` ou `psql_bouncer`, `npm run db:deploy`, `npm run db:generate`. Não executar migração destrutiva ou testes contra produção sem autorização explícita e backup.
- Para UI: testar desktop/modal/teclado/mobile e temas claro/escuro, compatibilidade e acessibilidade. Para integração, testar com sandbox/contato dedicado e registrar evidência sem dados pessoais.

## OPS-03 — commit e CI

- Por padrão, preparar um único commit coerente na `main` quando o mantenedor solicitar publicação. Validar diff, HEAD/parent, árvore e arquivos; jamais force-push ou descartar alterações alheias. Se HEAD avançar, rebase/merge seguro e reteste.
- Preservar testes e histórico. O CI publica imagem base por SHA, depois imagem completa VoIP após smoke tests. `latest` só deve mudar após etapa completa bem-sucedida.
- O HTML do Manager não deve ser armazenado em cache; seu bundle principal tem o hash no próprio nome de arquivo (não apenas na query), evitando reaproveitamento de JavaScript por proxies que ignoram query strings. Se a UI parecer antiga, verificar a tag imutável, o digest das réplicas e o HTML/script servido; não inferir deploy a partir do CI.
- Confirmar SHA final no branch e workflow de push desse SHA, não de um anterior. Verificar separadamente testes locais, CI, publicação de imagem e implantação. A publicação Git não comprova Docker ou produção.

## OPS-04 — Portainer / Swarm

Imagem normal: `ghcr.io/josemaeldon/evolution-api:latest`. Preferir tag por SHA verificada para promoção/rollback. Infra do usuário usa Portainer/Swarm e Traefik; não alterar stack/volumes/rede sem pedido. Preservar certificados, variáveis, banco, Redis, storage, volumes de sessão e domínio. Fazer backup antes de migrações ou mudança de runtime Baileys; usar instância de teste para chamadas e Pix. Manter uma réplica onde estado VoIP é process-local. Monitorar health, conexão WhatsApp, DB, espaço e logs; rollback de código distinto de reversão de schema.

## OPS-05 — diagnóstico estruturado

| Sintoma | Investigar primeiro |
| --- | --- |
| Mensagem lenta/ausente | origem→notify→fila→persist→Manager socket→render; status do proxy e tickets; fallback HTTP; mídia/IA/integrações; aliases PN/LID; não enviar novamente até determinar estado. |
| Digitando ausente | conexão, subscribe, composing/paused, JID, permissão, timeout e cliente real; não armazenar conteúdo digitado. |
| Chamada não aparece | oferta real, política da empresa/instância, modo runtime, rejeição/Wavoip, painel global, media socket/HTTPS e autorização. |
| 429 / rate-overlimit | gate de metadata, cache/backoff, origem da rajada; não repetir imediatamente. |
| 403 de avatar | URL CDN expirada/privada, rota autenticada e limites; não contornar privacidade. |
| Botão/Pix não chega | versão da runtime, payload native-flow, relay, ACK/read e destinatário real; respeitar PAY-01 e não duplicar mensagens. |
| Envio travado/409 | claim, versão, estado de ticket/job, concorrência e estado incerto; reprocessar somente sob política explícita. |
| Migração/DB falha | provider, conectividade, espaço, histórico Prisma e schema; não apagar DB/volume. |

Registrar scope/ID correlacionado não sensível, timestamps e métricas antes/depois; não incluir segredos ou dados privados. Se não houver acesso ao ambiente, distinguir hipótese de diagnóstico confirmado.

## OPS-06 — definição de pronto

- Contrato aceito com critérios testáveis; regressões adicionadas; testes relevantes executados e limitações declaradas.
- Permissões, concorrência, retry, dados legados, mobile, privacidade, compatibilidade de Pix/botões avaliados conforme domínio.
- Specs e inventário atualizados; uma única fonte de verdade para regras; guias históricos claramente datados.
- Relatar arquivos/funcionalidades, teste e resultado, SHA, CI, imagem, deploy e validação real. Não afirmar que algo está em produção se não foi comprovado.
