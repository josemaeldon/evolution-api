# ARCH — arquitetura, segurança e dados

## ARCH-01 — separação de responsabilidades

- API Node.js/TypeScript, Express, Prisma/PostgreSQL; frontend React/TypeScript/Vite/TanStack Query em `evolution-manager-v2/`.
- Rotas e DTOs em `src/api/routes/`, `src/api/dto/`, schemas de validação em `src/validate/`. Controllers delegam regras para services e integrações; repositório Prisma encapsula acesso aos dados.
- Canais: `src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts`, Meta Business e Evolution. Não aplicar comportamento específico de Baileys a um canal sem suporte. Eventos externos em `src/api/integrations/event/`; eventos internos do Manager não substituem webhooks públicos.
- Não editar `dist/` nem artefatos compilados como fonte. Manter dependências e patches existentes salvo mudança justificada e validada.

## ARCH-02 — isolamento multiempresa

O superadministrador administra empresas e instâncias; admin de empresa opera sua empresa; usuário de chat atua nas instâncias autorizadas. Ver [manager-saas](../docs/manager-saas.md).

- Toda consulta/mutação deve validar escopo no servidor; não confiar em ID de empresa, papel, autor, JID ou token enviado pelo frontend.
- Escopar queries por instanceId, e por companyId/owner quando necessário. Em transferências de instância, dados privados de empresa anterior não podem ser expostos.
- API key global preserva integração administrativa; sessão de empresa usa cookie HttpOnly e escopo verificado. Nunca expor chave global ou chave de instância ao usuário SaaS. Manter guardas de autenticação, origem e sessão em `src/api/guards/auth.guard.ts` e `src/api/services/manager-saas.service.ts`.
- Tickets Socket.IO assinados e salas autenticadas por instância; não emitir dados de empresa a sala global indevidamente. Validar leitura, escrita, exportação e subscriptions em dois tenants com usuários de perfis distintos.

## ARCH-03 — banco e concorrência

- Providers oficiais: `postgresql` e `psql_bouncer`. Toda alteração estrutural deve atualizar os dois schemas e criar migrações equivalentes nos respectivos diretórios `prisma/*-migrations/`.
- Migrações aditivas por padrão; preservação da informação histórica; não reescrever migrações publicadas. Backfill explícito, compatibilidade com registros legados e plano de rollback (imagem anterior pode não suportar schema novo).
- Reservas, transferências e jobs usam transação, versão/condição atômica e idempotência. Processos concorrentes não devem duplicar cobranças ou mensagens. Resultado de envio incerto deve ir para revisão, não retry cego.
- Diferenciar evento recebido, processamento, persistência e entrega ao destinatário. Normalizar aliases PN/LID apenas quando verificados no contexto da instância; não unir contatos por coincidência de números.

## ARCH-04 — privacidade, integrações e credenciais

- Segredos em configuração/armazenamento criptografado; nunca em logs, specs, commits ou parâmetros de URL não previstos. Logs de diagnóstico sem payload sensível de mensagem, chave de pagamento, cookie, certificado ou token de mídia.
- Validar URLs externas (SSRF, redirects, limites de bytes e duração), uploads, tipos de arquivo e tamanho. Usar timeouts, retries limitados, cache e limites de concorrência.
- Preservar contrato HTTP/webhook existente. Novos endpoints devem documentar autenticação, autorização, request/response, erros, efeitos colaterais, idempotência, rate limit e migração.

## ARCH-05 — critérios transversais

- Testar acesso cruzado entre duas empresas e dois operadores; não só ocultar controles.
- Testar operação simultânea, replay, timeout, reconexão, cancelamento e dados legados quando aplicável.
- Preservar UI responsiva, PT-BR, acessibilidade, foco, teclado, legibilidade em temas claro/escuro e navegação existente.

## ARCH-06 — formulários compartilhados e avisos privados

- Formulários são propriedade da instância da empresa e ficam disponíveis aos usuários autorizados dessa empresa que acessam a instância. O modelo é reutilizável: cada envio ao contato cria um convite novo, respondível uma vez; respostas ficam associadas ao convite e ao mesmo formulário.
- Convites criados por sessão do Manager registram o usuário autenticado como remetente. A conclusão gera aviso privado apenas para esse usuário, sem expor respostas no aviso. Contas usando API key sem sessão não recebem aviso de usuário.
- A consulta de avisos deve validar empresa e instância no servidor, limitar resultados e evitar repetição no cliente. O botão abre o formulário e as respostas no Manager.
- Testar usuários diferentes da mesma empresa, isolamento entre empresas, convite legado sem remetente, nova reutilização do modelo e tentativa repetida de responder um mesmo convite.
- Não alegar garantia de entrega externa com base em retorno de API, log local ou build.
- O editor distingue campo sem pergunta, lista com menos de duas opções e título ausente. Um formulário `single` gera um token novo por conversa ou compartilhamento manual e aceita uma resposta; `permanent` mantém um token estável e aceita várias respostas. Links públicos têm slug legível seguido de token opaco; o slug pode mudar sem invalidar o token. QR Code é gerado no Manager para o link efetivo e pode ser baixado em PNG.
- A colaboração Pix é optativa, com valores sugeridos em centavos e/ou valor livre. Usa o provedor e a conta selecionados na instância em Cobranças; o formulário público mostra o link da página de pagamento depois de salvar as respostas. Uma cobrança de formulário não envia botão nem comprovante automaticamente por WhatsApp. A resposta registra `paymentId` para consulta do estado. Cobrança real exige validação em sandbox/conta de teste; falha de geração não apaga respostas.
- Cabeçalho de PDF é configuração da instância com texto central e até dois logotipos PNG/JPEG. PDF de respostas usa o estado no momento da geração. Agendamento guarda destinatário e horário; worker reivindica cada trabalho uma vez e marca resultado incerto após interrupção, sem reenvio cego. Cancelamento só vale enquanto `queued`.
- Aceitação: criar ambos os modos, responder link único uma vez, responder permanente mais de uma vez, copiar link e baixar QR, configurar os dois logotipos e exportar PDF, programar/cancelar envio, recusar data/número inválidos, isolar instâncias e verificar estados de Pix pago/pendente. Testar envio real e provedores em ambiente dedicado antes de afirmar entrega.

## ARCH-07 — entrada pública do Manager

- `/` apresenta a landing page pública do CloudBR Chat, com recursos já existentes e contato comercial `admin@cloudbr.app`. A prévia de conversas é ilustrativa, sem dados reais nem chamadas à API.
- `/manager/` continua sendo a entrada autenticada para as instâncias; `/manager/login` preserva os modos de acesso existentes. Após login, redirecionar para `/manager/`, sem retornar à landing page.
- O logout explícito encerra a sessão e leva à landing page `/`. Em `/manager/login`, os modos Empresa e Superadministrador mostram "Voltar para Página Inicial" logo abaixo do botão principal de acesso, com destaque discreto e navegação para `/`.
- A landing page deve funcionar sem sessão, ser responsiva e oferecer navegação por teclado, âncoras para conteúdo e acesso direto ao login. O contato para aquisição abre um e-mail ao endereço comercial, sem sugerir cadastro automático.
- Aceitação: abrir `/` sem autenticação, navegar pelas seções, acessar login, voltar a `/` em ambos os modos, autenticar e chegar ao painel, fazer logout e voltar a `/`; em tela estreita, não cortar conteúdo nem criar rolagem horizontal.
