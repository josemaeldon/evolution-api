# PAY / CALL — integrações críticas

## PAY-01 — Pix e botões

Contrato bancário atual, deliberadamente mais recente que experiências antigas:
- Sicoob, Stripe e Mercado Pago: seleção da conta/provedor existente, título definido pelo usuário, valor em centavos BRL, descrição opcional. Enviar **exatamente uma** mensagem interativa contendo **um único** botão nativo URL `Abrir e Pagar`.
- Não enviar botão Copiar código Pix no WhatsApp, não adicionar texto fallback incondicional, não impor nome do banco e não duplicar mensagem. Manter código Pix original, QR Code e copiar código na página pública, sem reconstruir/truncar payload ou alterar CRC.
- A página pública de pagamento exibe a logo da empresa vinculada à instância da cobrança após validar o link armazenado ou a assinatura do token legado; em instância sem logo, exibe CloudBR. O branding não altera código, QR, botão ou reconciliação.
- Botões genéricos URL/reply/copy e histórico continuam suportados fora do contrato bancário. Não reutilizar mecanismo de Pix de forma que quebre botões comuns.
- Antes de modificar composer, pagamento, native flow ou relay ler integralmente [cloudbr-pix-whatsapp](../docs/cloudbr-pix-whatsapp.md), inclusive experimentos históricos rotulados. Código: `cloudbr-interactive.logic.ts`, `sicoob-pix.service.ts`, `external-pix.service.ts`, `whatsapp.baileys.service.ts`, componentes do Manager.

## PAY-02 — segurança e confirmação financeira

Credenciais criptografadas e isoladas; certificados e segredos jamais logados ou commitados. Usar sandbox para teste; nunca gerar cobrança real ou confirmar pagamento com uma simulação. Webhook de Sicoob motiva consulta à API; valor e identificador compatíveis e confirmação do banco antes de emitir mensagem/PDF. PDF é do CloudBR, não comprovante emitido pelo banco. Preservar reconciliação, conta ativa, links, status e idempotência. Ver [sicoob-pix](../docs/sicoob-pix.md); para demais provedores conferir código, configurações e documentos oficiais atuais quando houver mudança.

## PAY-03 — duas runtimes

Imagem normal contém Baileys 7.0.0-rc14 patchado e runtime VoIP 7.2.4 isolado (baseline; confirmar dependências no HEAD). Ambos devem manter a mesma semântica native-flow da implementação validada. Não atualizar uma runtime ou remover patch incidentalmente. CI valida serialização/round-trip de URL, reply, copy e metadados com dependências reais e H.264. Aceitação: WhatsApp Android, iOS e Web devem mostrar o botão e abrir a página correta em instância de teste, sem segunda mensagem. Retorno do relay não prova entrega ao destinatário.

## CALL-01 — ativação, permissões, compatibilidade

- Superadmin habilita/configura VoIP por empresa (voz/vídeo, entrada/saída, limite); admin habilita instâncias Baileys e permissões de usuário. Novo tenant desativado por padrão; política explícita prevalece sobre allowlist legada. `CLOUDBR_VOIP_INSTANCES` admite instâncias exatas e continua para legado; não remover antes da migração da empresa. Ver [company-voip](../docs/company-voip.md).
- Preservar isolamento da runtime, backups de sessão, sem forçar todas as instâncias para nova versão ou alterar protocolo de Pix. Incompatibilidade com Wavoip/auto-rejeição precisa ser tratada na configuração.
- Backend: `company-voip.service.ts`, `cloudbr-call.{service,logic}.ts`; controles em Manager. Tokens de mídia efêmeros, de uso único e escopo de chamada; nenhum token ou áudio/vídeo persistido.

## CALL-02 — chamadas e painel global

Chamada individual de voz/vídeo efetuada ou recebida. Oferta real aparece em painel flutuante inferior direito de todas as páginas autenticadas, inclusive outra instância autorizada; evitar duplicidade por call ID. Aceitar/recusar, microfone/câmera, mute, encerrar; estado de provedor confirma conexão. Apenas um operador pode reivindicar uma chamada; atender respeita política de abertura/posse (DESK-02). Estado ativo e mídia process-local: uma réplica para runtime de chamadas; browser permanece aberto; proxy HTTPS encaminha WebSocket inclusive `/cloudbr-call-media`. Não inventar suporte a grupo, transferência, gravação ou múltiplas réplicas. Ver [cloudbr-voip](../docs/cloudbr-voip.md), atualizado pelo contrato de histórico DESK-06.

## CALL-03 — matriz de aceitação

Usar instância/número de teste com política ativada; testar áudio/vídeo nos dois sentidos, painel em outra página/instância, atender/recusar, disputar com segundo operador, mídia nos dois sentidos, câmera/microfone negados, perda de conexão, chamadas perdidas, histórico persistido; controlar tráfego e CPU. Testar Safari iOS, Chrome Android e desktop, e Pix/botões na mesma runtime. Não garantir qualidade ou compatibilidade sem piloto real.

Testes: `tests/cloudbr-call.test.mjs`, `tests/company-voip.test.mjs`, `tests/conversation-history.test.mjs`, `tests/pix-url-only.test.mjs`, `tests/voip-wire-smoke.mjs` por Dockerfile.voip. Outros testes históricos de Pix/botões devem ser avaliados contra PAY-01, não reativar requisitos supersedidos.
