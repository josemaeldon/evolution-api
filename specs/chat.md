# CHAT — comunicação, apresentação e edição

## CHAT-01 — tempo real

O Manager deve receber mensagens e atualizações por Socket.IO, mantendo fallback HTTP quando desconectado. O frontend compartilha sockets por instância/credencial; polling compatível com proxy e upgrade WebSocket; reconexões com backoff e refresh de ticket. Ao reconectar, reconciliar histórico e lista. Não desabilitar a conexão permanentemente após 401/403/404 temporário.

- `src/api/integrations/channel/whatsapp/whatsapp.baileys.service.ts`: prévia de notify Baileys antes da fila serializada; eventos Manager-only `manager.message.received` e `manager.message.persisted` escopados. Não usar prévia de replay de histórico, protocolo/edição ou payload inválido como mensagem independente.
- Uma prévia não equivale à gravação ou leitura; esperar persistência para recibo de leitura e mídia que a dependa. Mesclar por ID, instância e JID/alias verificado, preservando metadados de mídia/assinatura. Não alterar `messages.upsert` público ou duplicar envio.
- `evolution-manager-v2/src/services/websocket/socket.ts`, `pages/instance/Chat/{index,messages}.tsx`, `realtime.ts`.
- Aceitação: receber texto mesmo durante processamento de mídia/sync, reconciliar lote/aliases sem duplicidade, reconectar por proxy e não perder mensagem, contadores ou assinatura de atendente. Medir p50/p95 recebimento→UI, recebimento→persistência e tempo de fila separadamente; não prometer latência de rede zero.

## CHAT-02 — presença e estados de entrega

- Exibir três pontos animados no chat quando contato estiver composing/recording; remover em paused, mensagem recebida, expiração ou desconexão. Assinar presença do contato, inclusive aliases, ao abrir/reconectar. Enviar composing/paused por interação local com throttling e timeout; não transmitir conteúdo digitado.
- Não enviar indicação de digitação para notas privadas. Não contornar controles do provedor para revelar presença.
- ACK/read/failure devem refletir estado observado, não inferência de sucesso. Mesclar ACK fora de ordem sem rebaixar leitura. Caminhos: `use-chat-presence.ts`, `message-status.ts`, eventos do canal.
- Aceitação real em WhatsApp Android, iOS, Web e Manager; digitar nos dois sentidos, pausar, trocar de conversa, perder conexão. Testes sintéticos não comprovam indicação no app externo.

## CHAT-03 — histórico, mídia e identidade

- Paginar histórico com ID estável e preservar posição ao carregar anteriores; renderizar mensagens recebidas/enviadas, respostas, citações, reações, formatos interativos, mídia e menções de status. Tratar tipo desconhecido sem quebrar conversa. Não expor metadados técnicos como mensagem ao usuário.
- Renderizar `templateMessage` hidratada (incluindo `hydratedFourRowTemplate`) como título, corpo e rodapé formatados, mantendo quebras de linha; reutilizar texto para cópia e citações. Exibir rótulos de botões, com links apenas HTTP(S); respostas rápidas e chamadas são apenas informativas no histórico. Chat principal e incorporado compartilham renderizador, inclusive citações. Templates sem conteúdo hidratado legível recebem aviso neutro, nunca JSON técnico. Outros tipos desconhecidos também recebem aviso sem conteúdo técnico. Cabeçalhos de mídia e templates não hidratados não ganham suporte de mídia nesta correção.
- Evitar download de mídia antes de visibilidade ou registro necessário. Falha ou upload desativado não pode interromper lote de mensagens. Não apagar histórico em erro transitório.
- Autor manager e assinatura opcional de textos/legendas são independentes do conteúdo de outros formatos. Ver [manager-saas](../docs/manager-saas.md).

## CHAT-04 — formatação compartilhada

Preservar sintaxe WhatsApp em texto puro: negrito, itálico, tachado, monoespaçado, código inline, citação, marcadores, lista numerada e variáveis conforme o editor. Não converter nota privada em HTML ou mensagem WhatsApp.

- `pages/instance/Chat/whatsapp-formatting.ts` concentra seleção/continuação; `components/ui/textarea.tsx` opt-in `onListEdit`. Usar nas telas com formatação de mensagens, criação/edição de notas, mensagens rápidas e demais compositores humanos pertinentes; não ativar em JSON, chaves, código/configuração ou Pix.
- Enter depois de item preenchido insere próximo número (9→10), mantém indentação e incrementa itens subsequentes contíguos; segundo Enter no item vazio remove marcador e volta a texto normal. Shift+Enter é quebra simples; Enter no chat fora da lista mantém envio. Respeitar IME, teclado móvel, seleção, caret e maxLength.
- Selecionar mensagem rápida insere como rascunho (não envia); variáveis são resolvidas posteriormente. Ver [quick-messages](../docs/quick-messages.md).
- Aceitação: criar/editar lista em todos os editores com menu e testar mobile, múltiplas linhas, lista vazia, texto posterior, limite e ausência de envio indevido.

## CHAT-05 — avatares e limites

Avatar deve ser carregado por endpoint autenticado `/chat/fetchProfilePictureImage/:instanceName`, com cache isolado, downloads limitados e fallback em URL expirada ou foto privada. Não carregar links CDN expirados diretamente, nem criar chamadas redundantes. Ver [profile avatars](../docs/cloudbr-profile-avatars.md). Metadata de grupos: gate por instância/JID, cooldown/backoff em 429; não multiplicar consultas nem parar chamadas diretas. Ver [VoIP](../docs/cloudbr-voip.md).

## CHAT-06 — aparência e acessibilidade

Contraste de texto e controles em mensagens enviadas/recebidas, inclusive botões, citações e mensagens interativas: preservar cores pareadas, não usar opacidade que prejudique leitura, manter foco visível. Testar em mobile e desktop, tema claro e escuro, rolagem, mensagens longas, teclado aberto. Não redesenhar interface inteira para corrigir um problema local.

## CHAT-07 — gerenciamento e pesquisa

Preservar pesquisa de conteúdo, preferências de pin/arquivo/silêncio, marcadores/favoritos e exportação dentro dos limites documentados no [service desk](../docs/service-desk.md). Não expor notas privadas em exportações. Diferenciar metadados de funcionalidades completas (por exemplo silêncio não é central de notificações). Ver [inventário](roadmap.md).

Testes: `tests/chat-message-contrast.test.mjs`, `tests/conversation-history.test.mjs`, `tests/profile-avatar.test.mjs`, `tests/service-desk.test.mjs`. Validar integração externa além dos testes de contrato.
