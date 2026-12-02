# CloudBR Chat para iOS

Aplicativo nativo em SwiftUI para o chat do gerenciador da Evolution API. Requer iOS 17 ou superior.

## Abrir e executar

1. Abra `CloudBRChat.xcodeproj` no Xcode 27 ou mais recente. O Xcode resolve automaticamente o pacote Socket.IO Swift.
2. Em **Signing & Capabilities**, selecione sua equipe e ajuste o Bundle Identifier se for instalar em um iPhone.
3. Execute o esquema **CloudBRChat** no simulador ou no dispositivo.
4. Informe a URL HTTPS da sua Evolution API e entre com o e-mail e a senha do gerenciador da empresa.

O servidor precisa ter o gerenciador SaaS e WebSocket habilitados. A autenticação usa a sessão do gerenciador, sem pedir a chave da instância. Cada requisição é limitada às instâncias da empresa pelo servidor. O app envia `Origin` nas operações de escrita, conforme a validação atual da API.

## Funções incluídas

- Instâncias da empresa, conversas individuais e grupos, busca, contagem de não lidas e filtro por etiquetas.
- Mensagens em tempo real via Socket.IO, atualização periódica de segurança, paginação, indicador de digitação e confirmação de leitura.
- Envio de texto, fotos, vídeos, documentos e áudio gravado; resposta, encaminhamento, reação, cópia e exclusão de mensagem enviada.
- Visualização e reprodução de mídia, navegação entre imagens da conversa, cartões de contato, localização, listas, botões e enquetes recebidas.
- Criação e edição de contatos, aniversário, etiquetas, início de conversa, exclusão de conversa e ações de grupo permitidas pela conta.
- Mensagens interativas: botões, listas, enquetes, fluxos do WhatsApp Business, convites de formulário e PIX Sicoob, conforme o canal da instância.
- Formatação e variáveis do contato no compositor.

## Regerar o projeto

O `project.yml` é a fonte da configuração do projeto. Após adicionar ou remover arquivos Swift:

```bash
cd ios/CloudBRChat
xcodegen generate
```

## Verificação local

```bash
xcodebuild -project ios/CloudBRChat/CloudBRChat.xcodeproj \
  -scheme CloudBRChat -configuration Debug \
  -destination 'platform=iOS Simulator,name=iPhone 17 Pro Max' \
  CODE_SIGNING_ALLOWED=NO build
```

A compilação e a abertura da tela de login foram verificadas no simulador. O fluxo autenticado e o envio de mensagens precisam ser exercitados com uma empresa e uma instância reais; nenhuma credencial de produção foi usada no desenvolvimento.
