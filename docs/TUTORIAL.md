# Tutorial: como usar o figsom

Guia pra quem só quer baixar e usar: não precisa instalar Node.js, ffmpeg nem abrir terminal. Leva uns 5 minutos.

> Prefere rodar pelo terminal? Veja o [modo terminal no Windows](TERMINAL.md) ou [no Linux](LINUX.md).

> [!WARNING]
> O figsom é **não oficial** e se conecta ao seu WhatsApp como um aparelho vinculado, o que vai contra os termos do WhatsApp. **O risco de banimento é baixo**: o figsom só age na sua própria conta, na conversa com você mesmo, e nunca manda mensagem pra outras pessoas, que é o que costuma levar a ban. Mas não é zero, então use um número secundário se puder.

---

## Parte 1: Instalar

### Windows

1. Abra a página de **[Releases](https://github.com/winipassaia/figsom/releases/latest)**.
2. Baixe o **`figsom-…-instalador-windows.exe`**.
3. Abra o arquivo. Se aparecer **"O Windows protegeu o computador"**, clique em **Mais informações** e depois em **Executar assim mesmo**.
   > O aviso aparece porque o figsom não tem assinatura digital, um certificado pago. O código está todo aberto no GitHub.
4. Siga o instalador. No fim, o figsom abre sozinho e ganha um atalho no menu Iniciar.

> Não quer instalar? Baixe o **`figsom-…-portatil-windows.exe`** e abra direto. Ele demora alguns segundos a mais pra abrir.

### Linux: Ubuntu, Debian, Mint e derivados

1. Na página de **[Releases](https://github.com/winipassaia/figsom/releases/latest)**, baixe o **`figsom-…-linux.deb`**.
2. Instale pelo terminal, na pasta onde ele foi baixado:
   ```bash
   sudo apt install ./figsom-*-linux.deb
   ```
3. Abra o **figsom** pelo menu de aplicativos.

> Use o `.deb` no Ubuntu 24.04 ou mais novo: ele instala a permissão de segurança (AppArmor) que o app precisa pra abrir. O AppImage costuma fechar sem abrir nessas versões.

### Linux: outras distros (AppImage)

1. Baixe o **`figsom-…-linux.AppImage`**.
2. Dê permissão de execução: botão direito → Propriedades → Permissões → "Permitir executar como programa", ou no terminal:
   ```bash
   chmod +x figsom-*-linux.AppImage
   ```
3. Abra com dois cliques.

> Se o AppImage pedir FUSE, instale o `libfuse2` (no Ubuntu 24.04 o pacote se chama `libfuse2t64`).

### Atualizar

Quando sai versão nova, o figsom abre um aviso com as novidades. Nada é baixado sem o seu clique, e a sua conta continua conectada depois.

- **Instalador do Windows e AppImage:** clique em **Atualizar agora**, espere o download e clique em **Reiniciar e atualizar**.
- **Portátil:** baixe o arquivo novo na página da release e troque o antigo.
- **`.deb`:** baixe o novo e rode `sudo apt install ./figsom-*-linux.deb`.

Clicou em **Depois**? O botão **Versão nova** no rodapé abre o aviso de novo. Pra não ser avisado, desligue **Avisar quando sair versão nova**, no fim do quadro "Como usar".

> **Está na 1.1.1 ou anterior?** Instale a 1.2.0 à mão uma vez, por cima da que você tem. Essas versões ainda não avisam.

---

## Parte 2: Conectar no WhatsApp

![Tela do QR code](img/qr.png)

1. Na primeira vez, o figsom mostra um **aviso** explicando os riscos. Leia e clique em **Entendi, quero continuar**.
2. Aparece um **QR code**.
3. No celular, abra o WhatsApp, toque em **⋮ (Mais opções)**, depois em **Aparelhos conectados** e em **Conectar um aparelho**.
4. Aponte a câmera pro QR na tela do computador.

Quando conectar, aparece **"Tudo pronto!"** e o selo no canto fica verde: **Conectado**.

Nas próximas vezes, é só abrir o figsom, que ele conecta sozinho, sem QR.

---

## Parte 3: Criar figurinhas com som

![Tela conectada, com a atividade](img/conectado.png)

### 1. Abra a conversa com você mesmo

O figsom **só obedece comandos na conversa com você mesmo**, a "Você".

#### Como achar a conversa "Você"

- **Celular (Android ou iPhone):** toque em **Nova conversa**. O primeiro contato é você, com **"(Você)"** ou **"Mensagem para você"**.
- **WhatsApp Web ou Desktop:** **Nova conversa** → o seu contato, no topo da lista.
- **Não apareceu?** Busque pelo seu nome, ou abra `wa.me/` seguido do seu número no navegador do celular (ex.: `wa.me/5511999998888`).
- **Dica:** fixe a conversa pra ela ficar sempre no topo.

Mais detalhes no [README](../README.md#como-achar-a-conversa-você).

### 2. Mande um vídeo e responda com `!criar`

> Também vale responder uma mensagem com link do X, do TikTok ou do YouTube: veja a [Parte 4](#parte-4-baixar-de-links-x-tiktok-e-youtube).

1. Envie um vídeo curto nessa conversa. O figsom usa no máximo **10 segundos**. Pra vídeos com muito movimento, 3 a 5 segundos funcionam melhor (a figurinha com som precisa ficar com até ~1 MB pra animar).
2. **Segure o dedo no vídeo** e toque em **Responder**.
3. Escreva `!criar` e envie.

O figsom reage ao seu `!criar` com ⏳ enquanto trabalha. Em alguns segundos a **figurinha com som** chega na conversa, com um ícone de áudio, e a reação vira ✅. Se der algo errado, ela vira ❌ e o figsom responde na própria conversa com o motivo (o quadro **Atividade** mostra também cada etapa: baixando, convertendo, enviando). Se você mandar vários pedidos seguidos, eles rodam um por vez e ficam com o ⏳ até chegar a vez.

> **Figurinha com som ou comum?** O `!criar` decide pelo conteúdo: vídeo com som vira figurinha com som. **Imagem**, **GIF** e **vídeo sem som** viram figurinha comum (parada ou animada, sem o ícone de áudio). Pra fazer figurinha comum de um vídeo que tem som, use `!fig` no lugar de `!criar`.

> A mensagem do comando fica na conversa. Se preferir que ela suma depois de enviar, ligue **Apagar o comando depois de enviar**, no rodapé do figsom.

> Usava o `!som` da versão 1.0? Ele continua funcionando, igual ao `!criar`.

### 3. Salve e use

1. Toque na figurinha.
2. Toque em **Adicionar às figurinhas** (ou na ⭐).
3. Pronto: ela fica no seu **teclado de figurinhas** pra mandar em qualquer conversa.

Quem tocar na figurinha vê "Criado pelo APP figsom" e, embaixo, "github @winipassaia".

> [!IMPORTANT]
> **Não encaminhe a figurinha**, porque encaminhar perde o som. Mande sempre pelo teclado de figurinhas.

### Opções do `!criar` e do `!fig`

| Comando | Resultado |
|---|---|
| `!criar` | Figurinha **quadrada**, cortando o **centro** do vídeo (padrão) |
| `!criar ajustar` | Vídeo **inteiro** dentro do quadrado, com bordas transparentes |
| `!criar 2-6` | Usa só do segundo **2** ao **6** |
| `!criar 1,5-4 ajustar` | Dá pra combinar |
| `!fig 2-6` | Igual ao `!criar`, mas sempre figurinha **comum** (sem som), mesmo de um vídeo com som |

Mande `!ajuda` na conversa "Você" pra receber a lista de comandos no próprio WhatsApp.

### Pasta de memes

O botão **Pasta de memes** (no rodapé) abre `Documentos/figsom/memes`. Coloque arquivos lá e use pelo nome, sem precisar mandar o vídeo pelo WhatsApp:

| Arquivos na pasta | Comando |
|---|---|
| `tome.mp4` | `!criar tome` |
| `gato.gif` + `gato.mp3` | `!criar gato` (GIF com o som do mp3) |
| `pronta.webp` + `pronta.ogg` | `!criar pronta` |
| `foto.png` | `!criar foto` (figurinha comum, parada) |
| `foto.png` + `foto.mp3` | `!criar foto` (figurinha parada com o som do mp3) |
| `mudo.mp4` (sem som) | `!criar mudo` (figurinha comum, animada) |

As opções também funcionam aqui: `!criar tome 3-7 ajustar`. `!memes` manda a lista dos memes que dá pra usar (um áudio sozinho não entra). Maiúsculas não importam, e `!criar tome.mp4` também vale.

Com áudio (o separado, ou o do próprio vídeo) sai figurinha **com som**; sem áudio nenhum, sai figurinha **comum**. Use só o nome do arquivo no comando, sem pastas. Nomes que pareçam trecho ou opção (`7-8`, `ajustar`) não dá pra chamar, então o `!salvar` troca por `video-7-8`.

### Figurinha ou áudio recebido + meme

Dois jeitos de misturar o que chegou no WhatsApp com um meme da pasta:

| Responda com `!criar nome` | Resultado |
|---|---|
| uma **figurinha** | a figurinha ganha o **som** do meme `nome` (o trecho, como `2-6`, vale pro som) |
| uma **mensagem de voz ou áudio** | vira o **vídeo (ou a imagem)** do meme `nome` com aquele áudio |

### Pausar, desligar e desconectar

Tem dois botões no canto de baixo, e eles fazem coisas bem diferentes:

| | **Pausar** | **Desconectar conta** |
|---|---|---|
| O que faz | Para de atender os comandos. A conta continua vinculada. | Tira o figsom dos aparelhos conectados e apaga a sessão do computador. |
| Pra voltar | Clique em **Retomar**. Não precisa de QR. | Só escaneando o QR de novo. |
| Quando usar | Quer deixar o figsom quieto por um tempo, sem fechar a janela. | Vai parar de usar, trocar de conta ou desinstalar. |

- **Reconectar agora** (ao lado de Pausar) derruba a conexão e conecta de novo na hora, com a sessão guardada, sem QR. Serve pra quando o figsom parece conectado mas não responde, ou quando fica preso em **Reconectando…** (ele pula a espera e busca de novo a versão do WhatsApp Web). Quando o computador volta da suspensão, o figsom faz isso sozinho.
- **Fechar a janela** faz o mesmo que Pausar: desliga o figsom sem desconectar a conta. Ele não fica rodando escondido, e na próxima vez que você abrir, ele conecta sozinho, sem QR.
- Um comando mandado com o figsom pausado ou fechado é atendido quando você retomar ou abrir ele de novo.
- Pra desconectar estando pausado, clique em **Retomar** antes: o figsom precisa estar conectado pra avisar o WhatsApp.
- Se clicar em **Desconectar conta** sem internet, ele apaga a sessão mesmo assim e avisa: aí confira no celular, em **Aparelhos conectados**, e remova o figsom de lá.
- **Antes de desinstalar, clique em Desconectar conta.** Desinstalar apaga a sessão do computador, mas o figsom continua na lista de aparelhos conectados do celular até você remover.
- Na lista de **Aparelhos conectados** do celular, o figsom aparece como um navegador (Chrome no Mac OS).

---

## Parte 4: Baixar de links (X, TikTok e YouTube)

![Aba Memes, com o download por link e a biblioteca](img/memes.png)

O figsom também cria figurinhas a partir de **posts públicos com vídeo do X (Twitter) e do TikTok** e de **vídeos do YouTube** (inclusive Shorts e YouTube Music). Playlist e canal não valem: é um vídeo por vez, de até 1 hora no YouTube.

> [!CAUTION]
> **Os termos de uso do YouTube proíbem baixar vídeos, e baixar do X ou do TikTok também pode violar os termos deles e os direitos autorais de quem fez o vídeo.** Use só pra uso pessoal, com conteúdo que você pode usar.

### Ligar

1. No figsom, abra a aba **Memes**.
2. Ligue a chave **Baixar de links**.
3. O figsom baixa o componente de download, o **yt-dlp** (uns 25 MB), da página oficial dele e confere se o arquivo é o original. O andamento aparece na Atividade. Isso só acontece uma vez; depois ele procura versão nova no máximo uma vez por semana. No primeiro link do YouTube ele baixa mais um componente pequeno, o **QuickJS** (uns 2 MB), que o YouTube exige.

A chave vem desligada: sem ela, nada é baixado e os comandos com link respondem explicando como ligar.

### Usar pelo celular

Copie o link do vídeo (no app do X, do TikTok ou do YouTube: **Compartilhar → Copiar link**). Aí, na conversa "Você", tem dois jeitos que dão no mesmo:

- **Cole o link, segure em cima dele → Responder → `!criar`**, igual faz com vídeo.
- Ou mande tudo de uma vez: `!criar` seguido do link.

| Comando | Resultado |
|---|---|
| `!criar <link>` (ou respondendo o link com `!criar`) | Baixa os 10 primeiros segundos e manda a figurinha |
| `!criar <link> 5-12 ajustar` | As opções do `!criar` valem aqui também |
| `!salvar <link> gato` | Guarda o vídeo (até 60 s) na pasta de memes como `gato`. Depois é só `!criar gato`. |
| `!salvar <link>` | Sem nome, ele usa as primeiras palavras do post. A resposta diz o nome salvo. |

O `!salvar` nunca apaga nada: se já existir um `gato`, ele salva como `gato-2` e avisa.

### Usar pelo computador (aba Memes)

- **Baixar vídeo:** cole o link, dê um nome se quiser e clique em **Baixar**. O vídeo vai pra pasta de memes.
- **Biblioteca:** mostra os memes da pasta, com miniatura. Escolha as opções em cima (**Ajustar** e **Trecho**) e clique em **Criar e enviar**: a figurinha chega na sua conversa "Você". Esse botão só funciona com o figsom conectado.

---

## Problemas comuns

| Problema | Solução |
|---|---|
| "O Windows protegeu o computador" | **Mais informações** → **Executar assim mesmo**. |
| O QR não aparece e fica em "Conectando…" | Confira sua internet. A Atividade mostra se ele está tentando de novo. |
| Fica em "Reconectando…" e não volta | O figsom continua tentando sozinho, com uma espera cada vez maior, e depois de algumas quedas seguidas a Atividade diz o código e o que ele costuma significar. Clique em **Reconectar agora** pra tentar na hora. Se não voltar, confira a internet e se o figsom ainda aparece em **Aparelhos conectados** no celular. Pra pedir ajuda, mande o [registro de conexão](#onde-ficam-os-dados): ele não tem mensagens, número nem nome da conta. |
| `!criar` não faz nada (nem aparece o ⏳) | Confira se está na conversa **"Você"** ([como achar](#como-achar-a-conversa-você)) e se o figsom está aberto e **Conectado**. Se estiver tudo certo e mesmo assim nada acontecer, clique em **Desconectar conta** e conecte de novo pelo QR. Quem vinculou na 1.1.0 precisa fazer isso uma vez: o figsom avisa na Atividade. |
| O comando ficou com ❌ | Deu erro: o motivo aparece na **Atividade** do figsom (nos comandos com link, ele também responde na conversa). O mais comum é esquecer de **responder** o vídeo (segurar → Responder). |
| O figsom parou de apagar o `!som` | Na versão 1.1, a mensagem do comando fica e ganha um ✅. Pra voltar a apagar, ligue **Apagar o comando depois de enviar** no rodapé. |
| A figurinha chegou sem som | Ela foi encaminhada. Mande pelo teclado de figurinhas. |
| A figurinha cortou uma parte importante | Use `!criar ajustar`. |
| A figurinha chegou parada, sem animar | Ela passou do limite pra animar (~1 MB na figurinha com som). Isso acontece com vídeos com muito movimento ou detalhe. Veja o tamanho na Atividade e use um trecho menor, como `!criar 0-5`. Na figurinha comum o figsom reduz sozinho (qualidade, quadros e duração) e, se não couber nos ~500 KB, responde com um aviso em vez de mandar. |
| "Não foi possível reproduzir o som" na figurinha | Aconteceu com vídeos gravados no Android (o relógio do áudio vinha torto). Foi corrigido na 1.2: crie a figurinha de novo, as que já foram enviadas continuam sem som. |
| "tem só áudio" / "Não achei som pra..." | O meme não tem imagem, ou você respondeu uma figurinha com um meme sem som. Ponha na pasta uma imagem, GIF ou vídeo com o mesmo nome (ou um vídeo com som, ou um áudio). |
| "Não sobrou nada no trecho" | O trecho do `!criar 2-6` passa do fim do vídeo. Use segundos que existam no vídeo. |
| "Não consegui baixar o vídeo" | O vídeo é antigo e saiu do servidor do WhatsApp. Mande ele de novo e responda com `!criar`. |
| "Baixar de links está desligado" | Abra a aba **Memes** no figsom e ligue a chave. |
| "Só dá pra baixar do X (Twitter), do TikTok e do YouTube" | O link é de outro site. |
| "Esse link é de uma playlist" / "é de um canal" | Abra o vídeo que você quer e copie o link dele. |
| "O YouTube achou que o pedido veio de um robô" | Desligue a VPN se estiver usando, ou espere um pouco e tente de novo. |
| "O YouTube limitou os pedidos" | Espere (até cerca de 1 hora) e tente de novo. |
| "restrição de idade" / "só pra membros" / "bloqueado no seu país" | Esse vídeo não dá pra baixar sem login. Escolha outro. |
| "Esse vídeo é longo demais" | No YouTube o limite é de 1 hora. |
| "Não consegui resolver o desafio do YouTube" | Tente de novo. Se repetir, o YouTube pode ter mudado e a correção costuma chegar numa atualização do yt-dlp. |
| "Esse post é privado…" | O post é privado, tem restrição de idade ou pede login. O figsom não entra nas suas contas, então só baixa o que é público. |
| "Não achei esse post" / "Esse link não leva a um post com vídeo" | O post foi apagado, o link está incompleto ou é de um perfil. Copie de novo pelo **Compartilhar → Copiar link** do post. |
| "Esse post não tem vídeo" | O post só tem foto ou texto. |
| "O site bloqueou o download agora" | Acontece às vezes. Espere alguns minutos e tente de novo. |
| "Não consegui baixar o yt-dlp" | Confira a internet e desligue e ligue a chave **Baixar de links** de novo. Se o antivírus apagou o arquivo, isso também resolve. |
| **Criar e enviar** está apagado | O figsom precisa estar **Conectado** pra mandar a figurinha. |
| "Esta sessão foi aberta em outro lugar" | Tem outra janela do figsom (ou o modo terminal com a mesma sessão) aberta. Feche a outra e clique em **Conectar WhatsApp**. |
| "O WhatsApp recusou a conexão (403)" | O WhatsApp bloqueou o acesso. Abra o WhatsApp no celular pra ver se a conta tem algum aviso, e pare de usar o figsom nessa conta. |
| "Não consegui ler a sessão" / **Sessão ilegível** | Um arquivo da sessão guardada no computador se corrompeu (às vezes acontece se o PC desliga no meio de uma gravação). O figsom não apaga nada sozinho: clique em **Desconectar conta** e conecte de novo pelo QR. Depois confira em **Aparelhos conectados** no celular se sobrou um figsom antigo e remova. |
| Desconectei pelo celular | Abra o figsom de novo e escaneie o novo QR. |
| Linux: o app fecha sem abrir (Ubuntu 24.04+) | Use o `.deb` em vez do AppImage. |
| AppImage não abre no Linux | `chmod +x` no arquivo e, se pedir FUSE, instale o `libfuse2` (`libfuse2t64` no Ubuntu 24.04). |

## Onde ficam os dados

| | Windows | Linux |
|---|---|---|
| Sessão do WhatsApp | `%APPDATA%\figsom\auth` | `~/.config/figsom/auth` |
| Pasta de memes | `Documentos\figsom\memes` | `~/Documentos/figsom/memes` (ou `~/Documents`) |
| yt-dlp e QuickJS (só se ligar "Baixar de links") | `%APPDATA%\figsom\bin` | `~/.config/figsom/bin` |
| Miniaturas da aba Memes | `%APPDATA%\figsom\miniaturas` | `~/.config/figsom/miniaturas` |
| Registro de conexão (quando conectou, caiu e por quê) | `%APPDATA%\figsom\figsom-conexao.log` | `~/.config/figsom/figsom-conexao.log` |

O registro de conexão fica sempre ligado e é pequeno: passando de 200 KB, o antigo vira `figsom-conexao.log.1` e começa outro. Cada linha tem a hora, o que aconteceu, o código da queda, o motivo e a versão do WhatsApp Web usada. Ele nunca guarda mensagens, número de telefone ou nome da conta. No modo terminal, ele fica na pasta do figsom, ao lado da pasta `auth`.

> [!CAUTION]
> A pasta `auth` dá acesso total ao seu WhatsApp. Nunca compartilhe, e não deixe ela dentro de pastas sincronizadas (OneDrive, Dropbox, Syncthing...). Pra apagar, use **Desconectar conta**.
