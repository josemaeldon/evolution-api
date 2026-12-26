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
- Branding da empresa é carregado pela sessão autenticada e aparece no Manager após login; a tela de login pública mantém a marca padrão CloudBR Chat. Logos são validados e normalizados no servidor.
- Tickets Socket.IO assinados e salas autenticadas por instância; não emitir dados de empresa a sala global indevidamente. Validar leitura, escrita, exportação e subscriptions em dois tenants com usuários de perfis distintos.

## ARCH-03 — banco e concorrência

- Providers oficiais: `postgresql` e `psql_bouncer`. Toda alteração estrutural deve atualizar os dois schemas e criar migrações equivalentes nos respectivos diretórios `prisma/*-migrations/`.
- Migrações aditivas por padrão; preservação da informação histórica; não reescrever migrações publicadas. Backfill explícito, compatibilidade com registros legados e plano de rollback (imagem anterior pode não suportar schema novo).
- Reservas, transferências e jobs usam transação, versão/condição atômica e idempotência. Processos concorrentes não devem duplicar cobranças ou mensagens. Resultado de envio incerto deve ir para revisão, não retry cego.
- Diferenciar evento recebido, processamento, persistência e entrega ao destinatário. Normalizar aliases PN/LID apenas quando verificados no contexto da instância; não unir contatos por coincidência de números.

## ARCH-04 — privacidade, integrações e credenciais

- Segredos em configuração/armazenamento criptografado; nunca em logs, specs, commits ou parâmetros de URL não previstos. Logs de diagnóstico sem payload sensível de mensagem, chave de pagamento, cookie, certificado ou token de mídia.
- Validar URLs externas (SSRF, redirects, limites de bytes e duração), uploads, tipos de arquivo e tamanho. Usar timeouts, retries limitados, cache e limites de concorrência.
- Uploads de arquivos do Manager aceitam até 100 MiB por arquivo, com limites equivalentes no frontend e na API; o limite do corpo JSON acomoda imagens base64 de múltiplos campos de marca em um envio.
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
- A colaboração Pix é optativa, com valores sugeridos em centavos e/ou valor livre. Na criação, o usuário escolhe uma conta cadastrada na mesma instância em Cobranças; o par provedor/conta fica no formulário e é validado novamente no servidor. Formulários antigos sem par explícito continuam usando a seleção global da instância. Em formulários com Pix, a escolha Sim vem marcada inicialmente; o contato pode selecionar Não. Se mantiver Sim, precisa escolher um valor sugerido ou informar outro valor permitido antes de enviar. Depois de salvar as respostas e criar a cobrança, a confirmação mostra o QR Code do payload exato do provedor, o código copia e cola e o link da página de pagamento para consultar o estado. Uma cobrança de formulário não envia botão nem comprovante automaticamente por WhatsApp. A resposta registra `paymentId` para consulta do estado. Cobrança real exige validação em sandbox/conta de teste; falha de geração não apaga respostas.
- A mensagem de confirmação é definida ao criar ou editar o formulário, obrigatória após normalização e limitada a 500 caracteres. Formulários anteriores recebem a mensagem padrão. Depois do envio, a página do contato volta ao topo; quando há Pix, QR Code e botão de copiar aparecem juntos antes da mensagem configurada e do link secundário de acompanhamento. O código continua sendo o payload exato do provedor. O link de pagamento não é uma etapa necessária para visualizar ou copiar o Pix.
- Cabeçalho de PDF é configuração da instância com texto central e até dois logotipos PNG/JPEG. O cabeçalho e o título do formulário se repetem em cada página; a seção atual também se repete após toda quebra de página. O título fica centralizado na largura útil da página; contagem de respostas e horário de geração não aparecem no PDF. No espaço disponível da página, cada seção recebe uma faixa de altura igual: as respostas ocupam a faixa e linhas finas iguais às separadoras completam o espaço restante logo abaixo daquela seção. Se uma seção não tiver respostas, o PDF mostra somente suas linhas para escrita manual, sem mensagem de ausência de respostas. Isso vale tanto para exportação imediata quanto para PDFs programados, pois ambos usam o mesmo gerador; a falta de espaço por respostas longas pode exigir quebra de página. PDF de respostas usa o estado no momento da geração. Agendamento guarda destinatário e horário; worker reivindica cada trabalho uma vez e marca resultado incerto após interrupção, sem reenvio cego. Cancelamento só vale enquanto `queued`.
- Novos formulários exigem de 1 a 30 seções distintas. O contato escolhe uma seção válida antes de ver os campos; a resposta guarda essa seção, e PDFs agrupam os dados por seção. Formulários legados sem seções continuam acessíveis e mantêm a antiga organização pela primeira lista de escolha. O Manager filtra respostas por seção e valores exatos dos campos, lista 20 respostas por página e permite avançar/voltar; exportação e agendamento aceitam os mesmos filtros e uma seleção de campos. O PDF imprime somente os valores dos campos escolhidos, sem rótulos.
- Um agendamento aceita de 1 a 20 contatos distintos em uma operação, criando um trabalho isolado por contato, todos com os mesmos filtros, campos e horário. O envio programado é um trabalho de sistema autenticado e escopado à instância; não exige abrir manualmente a conversa. Pode ser único, diário, semanal ou mensal. Para recorrência diária, um campo de data rotulado `Data` é filtrado automaticamente pela data de cada execução no fuso da instância, no formato `DD/MM/AAAA`; o filtro exibido no Manager acompanha a primeira execução. Recorrências avançam a partir do horário UTC agendado, pulando horários perdidos; no mês sem o dia original, usam o último dia. Após envio bem-sucedido, o trabalho volta a `queued` para a próxima data; falha ou resultado incerto interrompe essa recorrência. Cancelar um trabalho `queued` impede seus próximos envios. O retorno do envio pelo servidor não comprova entrega no aparelho.
- Cada programação `queued` pode ser editada individualmente (contato, data futura, repetição, filtros e campos); a API revalida instância, formulário e dados e atualiza somente enquanto o status ainda é `queued`. O dia âncora mensal acompanha a nova data. Excluir uma programação individual remove o trabalho `queued` ou um registro terminal (`sent`, `failed`, `uncertain`, `cancelled`); um trabalho `sending` não pode ser editado nem excluído. Excluir um trabalho `queued` impede futuros envios, inclusive recorrentes. O worker só reivindica jobs ainda vencidos e recarrega dados após o claim para não usar uma versão anterior à edição. Limpeza global do histórico continua preservando `queued`.
- Aceitação: criar ambos os modos, responder link único uma vez, responder permanente mais de uma vez, copiar link e baixar QR, configurar os dois logotipos e exportar PDF, programar/cancelar envio, recusar data/número inválidos, isolar instâncias e verificar estados de Pix pago/pendente. Testar envio real e provedores em ambiente dedicado antes de afirmar entrega.
- Branding público: abrir convite e link permanente de duas empresas com logos distintas e verificar a logo correspondente; em formulário legado sem empresa, usar CloudBR. O logo do cabeçalho PDF é uma configuração separada.

## ARCH-07 — entrada pública do Manager

- `/` apresenta a landing page pública do CloudBR Chat, com recursos já existentes e contato comercial `admin@cloudbr.app`. A prévia de conversas é ilustrativa, sem dados reais nem chamadas à API.
- `/manager/` continua sendo a entrada autenticada para as instâncias; `/manager/login` preserva os modos de acesso existentes. Após login, redirecionar para `/manager/`, sem retornar à landing page.
- O logout explícito encerra a sessão e leva à landing page `/`. Em `/manager/login`, os modos Empresa e Superadministrador mostram "Voltar para Página Inicial" logo abaixo do botão principal de acesso, com destaque discreto e navegação para `/`.
- A landing page deve funcionar sem sessão, ser responsiva e oferecer navegação por teclado, âncoras para conteúdo e acesso direto ao login. O contato para aquisição abre um e-mail ao endereço comercial, sem sugerir cadastro automático.
- Aceitação: abrir `/` sem autenticação, navegar pelas seções, acessar login, voltar a `/` em ambos os modos, autenticar e chegar ao painel, fazer logout e voltar a `/`; em tela estreita, não cortar conteúdo nem criar rolagem horizontal.

## ARCH-08 — identidade da empresa em links públicos

- Links públicos próprios de uma instância (formulário, portal e pagamento Pix) recebem somente nome e logo da empresa vinculada à instância resolvida pelo token ou link validado no servidor. A logo da empresa prevalece sobre a logo específica do portal, inclusive na prévia. Sem empresa ou sem logo, formulário e pagamento usam a marca CloudBR; o portal conserva sua logo própria, se houver.
- Nenhuma resposta inválida ou portal não publicado revela branding. Alterar a logo da empresa afeta os links existentes, sem recriá-los; as respostas públicas não são armazenadas em cache.
- Aceitação: abrir links de duas empresas e conferir logos distintas, trocar a logo da empresa e recarregar o mesmo link, verificar fallback sem empresa/logo, negar branding em link inválido e manter a marca CloudBR na entrada pública global.
