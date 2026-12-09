<p align="center">
  <img src="build/icon.png" width="112" alt="">
</p>

<h1 align="center">figsom</h1>

<p align="center">Crie <strong>figurinhas com som</strong> no WhatsApp a partir de qualquer vídeo, mesmo que o recurso oficial ainda não tenha chegado pra sua conta.</p>

<p align="center">
  <a href="https://github.com/winipassaia/figsom/releases/latest"><strong>Baixar pra Windows e Linux</strong></a>
  &nbsp;·&nbsp;
  <a href="docs/TUTORIAL.md">Tutorial</a>
  &nbsp;·&nbsp;
  <a href="docs/FORMATO.md">Como funciona</a>
</p>

<p align="center">
  <img src="docs/img/conectado.png" width="760" alt="Janela do figsom conectado, com o guia de uso e o quadro de atividade">
</p>

Mande um vídeo na conversa com você mesmo, responda com `!criar`, e a figurinha volta com o áudio do próprio vídeo. Depois é só salvar e usar pelo teclado de figurinhas. Também dá pra fazer figurinha comum (sem som) de imagem, GIF ou vídeo sem som, criar direto de um link do **X**, do **TikTok** ou do **YouTube**, e mandar os memes da sua pasta pelo computador.

> [!WARNING]
> **Projeto não oficial, use por sua conta e risco.**
> O figsom se conecta ao WhatsApp como um aparelho vinculado usando o [Baileys](https://github.com/WhiskeySockets/Baileys), um cliente **não oficial**, o que vai contra os Termos de Serviço do WhatsApp.
> **O risco de banimento é baixo:** o figsom só age na sua própria conta, na conversa com você mesmo, e nunca manda mensagem pra outras pessoas, que é o que costuma levar a ban. Mas não é zero, então use um número secundário se puder.
> O formato da figurinha com som foi descoberto por engenharia reversa. Se a sua conta ainda não tem o recurso, você vai enviar algo que o WhatsApp ainda não liberou pra ela.
> Não use pra spam nem pra enviar em massa.
> Este projeto não tem nenhuma ligação com o WhatsApp ou a Meta.

---

## Baixar

Na página de **[Releases](https://github.com/winipassaia/figsom/releases/latest)**:

| Sistema | Arquivo |
|---|---|
| **Windows** | `figsom-…-instalador-windows.exe` (ou o `…-portatil-windows.exe`, que não instala) |
| **Ubuntu / Debian** | `figsom-…-linux.deb` |
| **Outras distros Linux** | `figsom-…-linux.AppImage` |

Já vem tudo dentro: não precisa instalar Node.js nem ffmpeg. As somas SHA-256 de cada arquivo ficam no `SHA256SUMS.txt` da release. Na primeira vez, o Windows mostra "O Windows protegeu o computador" porque o app não tem assinatura digital. Clique em **Mais informações → Executar assim mesmo**.

**Primeira vez?** Siga o **[tutorial passo a passo](docs/TUTORIAL.md)**.

## Atualizações

A partir da 1.2.0, o app avisa quando sai versão nova e mostra as novidades. Ele consulta o GitHub ao abrir e a cada 12 horas, e nada é baixado nem instalado sem o seu clique.

- **Instalador do Windows e AppImage:** clique em **Atualizar agora** e depois em **Reiniciar e atualizar**.
- **Portátil e `.deb`:** o aviso leva à página da release, e a troca é à mão.

Pra desligar o aviso, use a chave **Avisar quando sair versão nova**, no fim do quadro "Como usar".

> [!IMPORTANT]
> **Quem está na 1.1.1 ou anterior** instala a 1.2.0 à mão, uma vez: essas versões ainda não têm o aviso. Baixe e instale por cima, sem desinstalar, e a conta continua conectada.

## Como funciona

1. O figsom conecta no seu WhatsApp como um aparelho vinculado, igual ao WhatsApp Web, pelo QR code.
2. Na conversa com você mesmo (**"Você"**), você manda um vídeo e responde com `!criar`.
3. O figsom converte o vídeo em **WebP animado 512×512** e o áudio em **OGG/Opus** (até 10 s). Toda figurinha leva nos dados "Criado pelo APP figsom" e, embaixo, "github @winipassaia", que aparecem quando alguém toca nela no WhatsApp.
4. Ele envia a figurinha com som nessa mesma conversa e reage ao seu comando: ⏳ enquanto trabalha, ✅ quando termina (ou ❌ se der erro; o motivo aparece na Atividade).
5. Você toca nela, **salva nas figurinhas** e manda pra quem quiser pelo teclado.

> [!NOTE]
> **Encaminhar a figurinha perde o áudio.** Use sempre a figurinha salva, pelo teclado.

O figsom só aceita comandos na conversa "Você", não guarda mensagens de ninguém e não baixa suas conversas. Ao conectar, o WhatsApp manda pra todo aparelho vinculado uma sincronização inicial: o figsom aceita só a parte de contatos e endereços, que ele precisa pra conexão não cair com o tempo, e recusa as conversas. A pasta da sessão guarda só o que o protocolo do WhatsApp exige pra funcionar (chaves de criptografia e identificadores de contatos), como qualquer aparelho vinculado.

Um comando mandado com o figsom fechado é atendido quando ele abrir de novo.

## Como achar a conversa "Você"

É a conversa do WhatsApp com o seu próprio número. Todo comando do figsom vai nela.

- **Android e iPhone:** toque em **Nova conversa**. O primeiro contato da lista é você, com **"(Você)"** do lado do nome ou **"Mensagem para você"** embaixo.
- **WhatsApp Web ou Desktop:** clique em **Nova conversa** (o ícone de lápis ou de balão, em cima da lista de conversas) e escolha o seu contato, que aparece no topo como **"(Você)"**.
- **Não apareceu?** Procure pelo seu próprio nome na busca de conversas. Se mesmo assim não achar, abra `wa.me/<seu número>` no navegador do celular, com o código do país e o DDD, só números (ex.: `wa.me/5511999998888`). Ele abre a conversa com você mesmo.
- **Dica:** fixe essa conversa (segure em cima dela → **Fixar**) pra ela ficar sempre no topo.

## Comandos

Todos na conversa **"Você"**:

O **`!criar`** é um comando só, e **decide pelo conteúdo**:

| O que ele recebe | O que sai |
|---|---|
| Vídeo **com som** | Figurinha **com som** |
| Imagem (png, jpg) | Figurinha comum, parada |
| GIF ou vídeo **sem som** | Figurinha comum, animada |

E pega a mídia de onde fizer sentido:

| Comando | De onde vem |
|---|---|
| `!criar` respondendo uma imagem, GIF ou vídeo | da mídia respondida |
| `!criar` respondendo uma mensagem com link | do vídeo desse link, do X, do TikTok ou do YouTube ([precisa ligar](#baixar-de-links-x-tiktok-e-youtube)) |
| `!criar <link>` | do link colado no próprio comando (mesma coisa) |
| `!criar nome` | de um meme da pasta de memes (imagem, GIF ou vídeo, com ou sem som) |
| `!criar nome` respondendo uma **figurinha** | a figurinha recebida ganha o **som** do meme `nome` |
| `!criar nome` respondendo uma **mensagem de voz ou áudio** | vira o vídeo (ou a imagem) do meme `nome` com aquele áudio |

O **`!fig`** aceita as mesmas fontes e opções do `!criar`, mas **sempre faz figurinha comum, sem som**, mesmo de um vídeo com som.

Os outros comandos:

| Comando | O que faz |
|---|---|
| `!salvar <link> [nome]` | Baixa o vídeo pra pasta de memes e responde com o nome salvo e como usar |
| `!memes` | Lista os memes da pasta que dá pra usar (áudio sozinho não entra) |
| `!ajuda` | Responde com a lista de comandos |

O `!som` da versão 1.0 continua funcionando: `!som` é o mesmo que `!criar`, e `!som lista` é o mesmo que `!memes`.

A mensagem do comando fica na conversa, com a reação ⏳ → ✅ ou ❌. Se der erro, o figsom responde na própria conversa com o motivo. Os pedidos rodam **um por vez**: se você mandar vários seguidos, os outros ficam com o ⏳ até chegar a vez. A fila guarda até 5 pedidos, e um pedido que passe de 6 minutos deixa o próximo seguir. Quem preferir que a mensagem do comando suma pode ligar **Apagar o comando depois de enviar**, no rodapé do app (no modo terminal, `apagarPedido: true` no `index.js`).

**Opções** (combináveis, em qualquer ordem, em todo `!criar` e `!fig`):

| Opção | Efeito |
|---|---|
| *(nenhuma)* | Figurinha quadrada cortando o **centro** da mídia |
| `ajustar` | Mídia **inteira** no quadrado, com bordas transparentes (`inteiro` também vale) |
| `2-6` | Usa só do segundo 2 ao 6 (aceita `1,5-4`). Máximo de 10 s. Em imagem não faz nada. Respondendo uma mensagem de voz, vale pro áudio. |

No `!salvar`, o trecho escolhe que parte do vídeo guardar (até 60 s). Sem trecho, ele guarda os primeiros 60 s.

Exemplos: `!criar 2-6`, `!criar ajustar`, `!fig 0-5` (de um vídeo com som, sem o som), `!criar tome 3-7 ajustar`, `!criar https://x.com/fulano/status/123 0-5`, `!salvar https://www.tiktok.com/@fulano/video/123 danca`.

O link é reconhecido sozinho, com ou sem o `https://`. Se você escrever `x` ou `tiktok` antes dele (`!criar tiktok <link>`), o figsom ignora essa palavra.

**Pasta de memes:** no app, use o botão *Pasta de memes* do rodapé ou o *Abrir pasta* da aba **Memes** (`Documentos/figsom/memes`). Para `!criar nome`, o figsom procura (sem diferenciar maiúsculas, e `!criar gato.mp4` também vale):

- uma **imagem** (`nome.png`, `.jpg`, `.jpeg`), um **vídeo ou GIF** (`nome.mp4`, `.mov`, `.webm`, `.mkv`, `.gif`, `.avi`) ou uma **figurinha pronta** (`nome.webp`);
- um **áudio** separado, opcional (`nome.mp3`, `.ogg`, `.opus`, `.m4a`, `.wav`, `.aac`, `.flac`).

Com áudio (o separado, ou o do próprio vídeo), sai figurinha **com som**. Sem áudio nenhum, sai figurinha **comum**. Use só o nome do arquivo, sem pastas. Um nome que pareça trecho ou opção (`7-8`, `ajustar`) não dá pra chamar: ao salvar por link, o figsom troca por `video-7-8`.

Limites do que você responde: vídeo de até 100 MB, áudio até 16 MB, imagem até 15 MB e figurinha até 1 MB. No máximo 10 s viram figurinha.

> [!TIP]
> **Tamanho máximo.** Figurinha comum: **parada até ~100 KB**, **animada até ~500 KB** (512x512). O figsom reduz a qualidade, depois os quadros por segundo e depois a duração até caber, e se mesmo assim não couber ele avisa em vez de mandar. Figurinha **com som**: o WhatsApp só anima até ~1 MB. O tamanho aparece na mensagem de envio, por exemplo "(354 KB, 6s)". Se passar do limite, use um trecho menor, como `!criar 0-5`. As figurinhas oficiais costumam ter de 3 a 5 s.

## Aba Memes (no computador)

<p align="center">
  <img src="docs/img/memes.png" width="760" alt="Aba Memes: baixar vídeo por link e a biblioteca de memes com miniaturas">
</p>

- **Baixar vídeo:** cole o link de um vídeo do X, do TikTok ou do YouTube, dê um nome (opcional) e o vídeo vai pra pasta de memes. É o mesmo que o `!salvar`.
- **Biblioteca:** os memes da pasta, com miniatura. **Criar e enviar** faz a figurinha e manda pra sua conversa "Você", usando as opções de cima (**Ajustar** e **Trecho**). Precisa estar conectado.

## Baixar de links (X, TikTok e YouTube)

O `!criar <link>`, o `!salvar` e o *Baixar vídeo* usam o **[yt-dlp](https://github.com/yt-dlp/yt-dlp)** pra baixar o vídeo. Ele **não vem no instalador**: fica desligado até você ligar a chave **"Baixar de links"** na aba **Memes**.

- Ao ligar, o figsom baixa o yt-dlp (uns 25 MB) da [página oficial de releases](https://github.com/yt-dlp/yt-dlp/releases), confere o arquivo contra o `SHA2-256SUMS` da mesma release e guarda na pasta de dados do app. O andamento aparece na Atividade.
- Ele procura versão nova no máximo uma vez por semana, na hora de usar.
- O YouTube exige também um motor de JavaScript. No primeiro link do YouTube o figsom baixa o [QuickJS-NG](https://github.com/quickjs-ng/quickjs) (uns 2 MB), numa versão fixa, e confere contra o SHA-256 escrito no código dele. Só no Windows x64 e no Linux x64.
- No modo terminal, ponha `baixarLinks: true` no `index.js`. O yt-dlp e o QuickJS ficam na pasta `bin/` do projeto.

**Links aceitos:** posts públicos com vídeo do **X** (`x.com`, `twitter.com`), do **TikTok** (`tiktok.com`, `vm.tiktok.com`, `vt.tiktok.com`) e vídeos do **YouTube** (`youtube.com/watch`, `youtu.be`, Shorts, YouTube Music, lives já encerradas). Playlist e canal não valem: é um vídeo por vez. Outros sites não são aceitos.

**Limites:** até 720p. No X e no TikTok, até 100 MB; no YouTube, vídeos de até 1 hora. O `!criar <link>` baixa só os segundos que vão virar figurinha (os 10 primeiros, ou o trecho que você pedir). O `!salvar` guarda até 60 s. Vídeos privados, com restrição de idade, só para membros ou que pedem login não funcionam: o figsom não entra nas suas contas nem usa cookies. Quando o download falha, a resposta diz o motivo. Todo "GIF" do X é um vídeo **sem som**: o `!criar <link>` faz dele uma figurinha comum animada. Pra ter som, guarde com `!salvar` e ponha na pasta um áudio com o mesmo nome.

> [!CAUTION]
> **Os termos de uso do YouTube proíbem baixar vídeos, e baixar do X ou do TikTok também pode violar os termos deles e os direitos autorais de quem fez o vídeo.** Use só pra uso pessoal, com conteúdo que você pode usar. O figsom não hospeda nem distribui nenhum vídeo: ele só baixa, no seu computador, o que você pedir.

## Dicas de segurança

- Quando terminar de criar figurinhas, clique em **Pausar** ou feche o figsom. Os dois desligam a conexão sem desconectar a conta, e pra voltar não precisa de QR. Use **Desconectar conta** só quando for parar de usar de vez.
- Mantenha o backup das conversas em dia.
- Se aparecer algum aviso de "app não oficial", pare de usar.
- Não transforme isso num bot público no seu número principal.
- Pra parar de usar, clique em **Desconectar conta** antes de desinstalar. Desinstalar apaga a sessão do computador, mas não tira o figsom da lista de **Aparelhos conectados** do celular.
- Confira de vez em quando a lista de **Aparelhos conectados**. O figsom aparece lá como um navegador (Chrome no Mac OS), porque é assim que a biblioteca se identifica.

## Para desenvolvedores

```bash
git clone https://github.com/winipassaia/figsom.git
cd figsom
npm install
npm run app      # app com janela (Electron)
npm start        # modo terminal
npm test         # comandos, baixador (sem internet), formato da figurinha e conversão (precisa de ffmpeg)
```

O modo terminal precisa do ffmpeg no PATH. Guias: [Windows](docs/TERMINAL.md) e [Linux](docs/LINUX.md).

O app usa o ffmpeg de `vendor/ffmpeg/` (ou o da variável `FIGSOM_FFMPEG`, ou o do PATH). Pra empacotar localmente (`npm run dist:win` / `dist:linux`), ponha lá um ffmpeg com `libwebp` e `libopus`: o mesmo build LGPL que o workflow baixa (veja o topo do `release.yml`). Os testes usam o ffmpeg do PATH ou o da variável `FIGSOM_FFMPEG`. Os testes do baixador usam um GitHub falso e não acessam a internet; o download de verdade do X, do TikTok e do YouTube fica fora do CI.

O registro de conexão fica sempre ligado: `figsom-conexao.log` na pasta de dados do app (`%APPDATA%\figsom`, `~/.config/figsom`) ou, no modo terminal, ao lado da pasta `auth`. Uma linha por evento (conectando, conectado, queda com código e motivo, versão do WhatsApp Web e de onde ela veio), sem mensagens, número ou nome da conta, girando em 200 KB. A política de reconexão por código e a escolha da versão ficam em `src/conexao.js`.

Pra investigar mais a fundo problema de conexão ou de mensagem que não chega, rode com `FIGSOM_LOG` apontando pra um arquivo: ele grava o log do Baileys (conexão, criptografia, recibos), sem o texto das mensagens. Fica só no seu computador.

```bash
FIGSOM_LOG=/tmp/figsom.log npm run app
```

Prints das telas, sem conectar no WhatsApp (os memes de exemplo são gerados pelo ffmpeg):

```bash
FIGSOM_DEMO=1 FIGSOM_DEMO_SAIDA=/tmp/prints npx electron . --user-data-dir=/tmp/figsom-demo
```

| Pasta | Conteúdo |
|---|---|
| `src/` | Núcleo: conexão e comandos (`bot.js`), reconexão por código e versão do WhatsApp Web (`conexao.js`), registro de conexão (`registro.js`), leitura dos comandos (`comandos.js`), download com o yt-dlp (`baixar.js`), pasta de memes e miniaturas (`memes.js`), formato e envio (`enviar.js`), captura e engenharia reversa (`raw.js`, `captura.js`) |
| `app/` | App com janela (Electron): processo principal, ponte segura e interface |
| `index.js` | Modo terminal |
| `.github/workflows/release.yml` | Gera os instaladores e publica a release a cada tag `v*` |

### Por baixo dos panos

O WhatsApp lançou as figurinhas com som em novembro de 2026, mas o Baileys ainda não conhece o formato. Ao receber uma dessas, ele mostra uma mensagem vazia. Ao enviar, apaga os campos que não conhece. O figsom descobriu o formato capturando os bytes crus das mensagens e resolve os dois lados com ganchos no protobuf. Detalhes em **[docs/FORMATO.md](docs/FORMATO.md)**.

```
Message
└─ 134: FutureProofMessage        (campo novo)
   └─ 1: Message
      └─ 26: StickerMessage       → WebP animado
         └─ 26: AudioMessage      (campo novo) → OGG/Opus
```

### Publicar uma versão

```bash
npm version patch            # ou minor / major
git push --follow-tags
```

O GitHub Actions confere se a tag bate com a versão do `package.json`, roda os testes com o ffmpeg que vai no app, monta o instalador e o portátil do Windows, o `.deb` e o AppImage do Linux, e publica a release com o `SHA256SUMS.txt`. Os `latest*.yml` e `.blockmap` que vão junto são o que o app usa pra se atualizar: não apague.

As notas da release aparecem no aviso de versão nova do app, cortadas antes do título "Qual arquivo baixar?".

Prefira esse caminho a criar a release pelo site: assim ela só aparece quando os arquivos estiverem prontos. Se você criar pelo site mesmo assim, o workflow só anexa os arquivos e mantém as notas que você escreveu.

## Roadmap

- [x] Figurinha 1:1 cortando o centro (padrão) e `ajustar`
- [x] `!criar 2-6`: usar só um trecho do vídeo
- [x] App com janela pra Windows e Linux
- [x] Baixar do X e do TikTok (`!criar <link>`, `!salvar`), com o yt-dlp baixado só quando você liga
- [x] Baixar do YouTube, com o QuickJS-NG baixado só no primeiro link
- [x] Aba Memes: baixar por link e biblioteca com **Criar e enviar**
- [x] `!memes` e `!ajuda`
- [ ] Áudio por link (ex.: MyInstants)
- [x] Figurinha comum de imagem, GIF e vídeo sem som (`!criar`, `!fig`), e figurinha ou áudio recebido + meme (`!criar nome`)
- [ ] Editor com prévia dentro do app

## Créditos

- [Baileys](https://github.com/WhiskeySockets/Baileys), cliente WhatsApp Web
- [FFmpeg](https://ffmpeg.org): os instaladores incluem um build LGPL de [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds)
- [yt-dlp](https://github.com/yt-dlp/yt-dlp) ([Unlicense](https://github.com/yt-dlp/yt-dlp/blob/master/LICENSE)): não vem no instalador, é baixado da release oficial só se você ligar "Baixar de links". O executável oficial junta componentes de outras licenças, como explica o README do yt-dlp.
- [QuickJS-NG](https://github.com/quickjs-ng/quickjs) ([MIT](https://github.com/quickjs-ng/quickjs/blob/master/LICENSE)): também não vem no instalador, só é baixado no primeiro link do YouTube.
- [Electron](https://www.electronjs.org)
- Fonte [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) (OFL)

## Licença

[MIT](LICENSE)
