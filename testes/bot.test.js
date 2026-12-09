// Lógica do bot que não precisa de WhatsApp: reconexão, logout e nomes de meme.
import { test, mock, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { FigsomBot } from '../src/bot.js'
import { ErroFigsom } from '../src/enviar.js'
import { interpretarComando } from '../src/comandos.js'

let dir, bot, logs
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figsom-teste-'))
  bot = new FigsomBot({ authDir: path.join(dir, 'auth'), memesDir: path.join(dir, 'memes') })
  logs = []
  bot.on('log', (l) => logs.push(l))
  const tratar = bot.tratarComando.bind(bot)
  bot.tratarComando = (sock, msg) => { bot.sock = sock; bot.status = 'conectado'; return tratar(sock, msg) } // o comando chega pelo socket ligado
  fs.mkdirSync(bot.authDir, { recursive: true })
  fs.writeFileSync(path.join(bot.authDir, 'creds.json'), '{}')
})
afterEach(() => {
  mock.timers.reset()
  fs.rmSync(dir, { recursive: true, force: true })
})

const queda = (statusCode) => ({ error: { output: { statusCode } } })
const socketFalso = ({ registrado = true, logout = async () => {} } = {}) => ({
  authState: { creds: { me: registrado ? { id: '5500000000000@s.whatsapp.net' } : undefined } },
  logout: mock.fn(logout),
  end: mock.fn(),
})

test('stop cancela a reconexão que estava agendada', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  bot.start = mock.fn(async () => {})
  await bot.aoFechar(queda(428), bot.geracao)
  assert.equal(bot.status, 'reconectando')
  await bot.stop()
  mock.timers.tick(60_000)
  assert.equal(bot.start.mock.callCount(), 0)
})

test('logout cancela a reconexão agendada (não volta a conectar sozinho)', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  bot.start = mock.fn(async () => {})
  await bot.aoFechar(queda(408), bot.geracao)
  await bot.logout()
  mock.timers.tick(60_000)
  assert.equal(bot.start.mock.callCount(), 0)
})

test('sem 403/440: reconecta depois da espera', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  bot.start = mock.fn(async () => {})
  await bot.aoFechar(queda(428), bot.geracao)
  mock.timers.tick(2_000)
  assert.equal(bot.start.mock.callCount(), 1)
})

for (const codigo of [403, 440]) {
  test(`${codigo} não fica reconectando`, async () => {
    mock.timers.enable({ apis: ['setTimeout'] })
    bot.start = mock.fn(async () => {})
    await bot.aoFechar(queda(codigo), bot.geracao)
    mock.timers.tick(60_000)
    assert.equal(bot.status, 'parado')
    assert.equal(bot.start.mock.callCount(), 0)
    assert.ok(logs.at(-1).nivel === 'erro')
  })
}

test('logout conectado: avisa o WhatsApp, apaga a sessão e encerra o socket', async () => {
  const sock = socketFalso()
  bot.sock = sock
  await bot.logout()
  assert.equal(sock.logout.mock.callCount(), 1)
  assert.equal(sock.end.mock.callCount(), 1)
  assert.equal(fs.existsSync(bot.authDir), false)
  assert.equal(bot.status, 'deslogado')
  assert.equal(logs.at(-1).nivel, 'ok')
})

test('logout sem internet: apaga a sessão mas avisa que pode ter ficado no celular', async () => {
  const sock = socketFalso({ logout: async () => { throw new Error('Connection Closed') } })
  bot.sock = sock
  await bot.logout()
  assert.equal(sock.end.mock.callCount(), 1)
  assert.equal(fs.existsSync(bot.authDir), false)
  assert.equal(logs.at(-1).nivel, 'aviso')
  assert.match(logs.at(-1).texto, /Aparelhos conectados/)
})

test('logout durante o QR (ainda não registrado) não tenta avisar o WhatsApp', async () => {
  const sock = socketFalso({ registrado: false })
  bot.sock = sock
  await bot.logout()
  assert.equal(sock.logout.mock.callCount(), 0)
  assert.equal(sock.end.mock.callCount(), 1)
  assert.equal(logs.at(-1).nivel, 'ok')
})

test('pausar desliga a conexão mas guarda a sessão (volta sem QR)', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  bot.start = mock.fn(async () => {})
  const sock = socketFalso()
  bot.sock = sock
  await bot.aoFechar(queda(428), bot.geracao) // tinha uma reconexão agendada
  bot.sock = sock
  await bot.pausar()
  mock.timers.tick(60_000)
  assert.equal(bot.status, 'pausado')
  assert.equal(sock.end.mock.callCount(), 1)
  assert.equal(sock.logout.mock.callCount(), 0) // não tira dos aparelhos conectados
  assert.equal(bot.start.mock.callCount(), 0) // não volta sozinho
  assert.ok(fs.existsSync(path.join(bot.authDir, 'creds.json'))) // sessão continua lá
})

test('desconectar estando pausado apaga a sessão e avisa pra remover no celular', async () => {
  fs.writeFileSync(path.join(bot.authDir, 'creds.json'), JSON.stringify({ me: { id: '5500000000000@s.whatsapp.net' } }))
  await bot.pausar()
  await bot.logout()
  assert.equal(fs.existsSync(bot.authDir), false)
  assert.equal(logs.at(-1).nivel, 'aviso')
  assert.match(logs.at(-1).texto, /Aparelhos conectados/)
})

test('nome de meme com pasta é recusado', async () => {
  for (const nome of ['../segredo', '..\\segredo', 'pasta/arquivo', 'C:\\video', '.oculto', '..']) {
    await assert.rejects(bot.carregarMeme(nome, {}), { codigo: 'nome' }, nome)
  }
})

// ---------- comandos e destino (sem WhatsApp de verdade) ----------
const EU_PN = '5500000000000@s.whatsapp.net'
const EU_LID = '123456789012345@lid'
const OUTRA = '5511888888888@s.whatsapp.net'
const sockConectado = () => ({
  user: { id: '5500000000000:7@s.whatsapp.net', lid: '123456789012345:7@lid', name: 'Ana' },
  authState: { creds: { me: { id: '5500000000000:7@s.whatsapp.net', lid: '123456789012345:7@lid' } } },
  sendMessage: mock.fn(async () => ({})),
})
let contador = 0
const msgTexto = (texto, remoteJid = EU_PN) => ({ key: { fromMe: true, id: `ID${++contador}`, remoteJid }, message: { conversation: texto } })
const respostas = (sock) => sock.sendMessage.mock.calls.map((c) => c.arguments[1].text).filter(Boolean)
const reacoes = (sock) => sock.sendMessage.mock.calls.filter((c) => c.arguments[1].react).map((c) => c.arguments[1].react.text)
const apagadas = (sock) => sock.sendMessage.mock.calls.filter((c) => c.arguments[1].delete)
// ordem das chamadas: 'R⏳', 'T' (texto), 'R✅'...
const ordem = (sock) => sock.sendMessage.mock.calls.map((c) => (c.arguments[1].react ? `R${c.arguments[1].react.text}` : c.arguments[1].text ? 'T' : 'D'))

test('destino do "Criar e enviar": o número da conta, sem o ":aparelho"', () => {
  assert.equal(bot.destinoProprio(sockConectado()), EU_PN)
})

test('destino do "Criar e enviar": o mesmo endereço (LID) em que os comandos chegam', async () => {
  const sock = sockConectado()
  await bot.tratarComando(sock, msgTexto('uma mensagem qualquer', '123456789012345:7@lid'))
  assert.equal(bot.destinoProprio(sock), EU_LID)
})

test('destino nunca é a conversa de outra pessoa, nem número/LID trocados de servidor', () => {
  const sock = sockConectado()
  bot.jidComigo = OUTRA
  assert.equal(bot.destinoProprio(sock), EU_PN)
  assert.equal(bot.ehConversaComigo(sock, '5500000000000@lid'), false)
  assert.equal(bot.ehConversaComigo(sock, '123456789012345@s.whatsapp.net'), false)
  assert.equal(bot.ehConversaComigo(sock, '5500000000000:3@s.whatsapp.net'), true)
})

test('comando em outra conversa é ignorado', async () => {
  const sock = sockConectado()
  await bot.tratarComando(sock, msgTexto('!ajuda', OUTRA))
  assert.equal(sock.sendMessage.mock.callCount(), 0)
})

test('!ajuda responde na conversa (uma vez só) e não apaga o comando', async () => {
  const sock = sockConectado()
  const msg = msgTexto('!ajuda')
  await bot.tratarComando(sock, msg)
  await bot.tratarComando(sock, msg) // a mesma mensagem de novo (append + notify)
  assert.equal(respostas(sock).length, 1)
  assert.match(respostas(sock)[0], /!criar <link>/)
  assert.deepEqual(reacoes(sock), ['✅'])
  assert.equal(apagadas(sock).length, 0)
})

// ---------- reações no lugar de apagar ----------
const comMemeFalso = (b, { falha } = {}) => {
  b.carregarMeme = async () => {
    if (falha) throw new ErroFigsom('meme', falha)
    return { webp: Buffer.from('webp'), ogg: Buffer.from('ogg') }
  }
  b.enviarParaMim = mock.fn(async () => {})
}

test('por padrão o comando não é apagado (nem no bot, nem no modo terminal)', () => {
  assert.equal(new FigsomBot({ authDir: path.join(dir, 'x'), memesDir: path.join(dir, 'y') }).apagarPedido, false)
})

test('!criar que dá certo: reage ⏳ e depois ✅ na própria mensagem, sem apagar', async () => {
  comMemeFalso(bot)
  const sock = sockConectado()
  const msg = msgTexto('!criar gato 2-6')
  await bot.tratarComando(sock, msg)
  assert.deepEqual(ordem(sock), ['R⏳', 'R✅'])
  for (const c of sock.sendMessage.mock.calls) {
    assert.equal(c.arguments[0], EU_PN) // na conversa "Você"
    assert.deepEqual(c.arguments[1].react.key, msg.key) // na mensagem do comando
  }
  assert.equal(bot.enviarParaMim.mock.callCount(), 1)
})

test('!criar com LID: a reação vai pro mesmo endereço em que o comando chegou', async () => {
  comMemeFalso(bot)
  const sock = sockConectado()
  await bot.tratarComando(sock, msgTexto('!criar gato', '123456789012345:7@lid'))
  assert.deepEqual(sock.sendMessage.mock.calls.map((c) => c.arguments[0]), ['123456789012345:7@lid', '123456789012345:7@lid'])
})

test('!criar que dá erro: ⏳, o motivo na conversa e ❌ (também na Atividade)', async () => {
  comMemeFalso(bot, { falha: 'Não achei "gato" na pasta de memes.' })
  const sock = sockConectado()
  await bot.tratarComando(sock, msgTexto('!criar gato'))
  assert.deepEqual(ordem(sock), ['R⏳', 'T', 'R❌'])
  assert.equal(respostas(sock)[0], '⚠️ Não achei "gato" na pasta de memes.')
  assert.ok(logs.some((l) => l.nivel === 'erro' && l.texto.includes('Não achei "gato"')))
  assert.equal(bot.enviarParaMim.mock.callCount(), 0)
})

test('com "apagar o comando" ligado, apaga em vez de reagir ✅', async () => {
  comMemeFalso(bot)
  bot.apagarPedido = true
  const sock = sockConectado()
  const msg = msgTexto('!criar gato')
  await bot.tratarComando(sock, msg)
  assert.deepEqual(ordem(sock), ['R⏳', 'D'])
  assert.deepEqual(apagadas(sock)[0].arguments[1].delete, msg.key)
})

// "!criar" respondendo uma mensagem (de texto) que tem link
const respondendo = (texto, citada) => ({
  key: { fromMe: true, id: `ID${++contador}`, remoteJid: EU_PN },
  message: { extendedTextMessage: { text: texto, contextInfo: { quotedMessage: citada } } },
})
const TT_LINK = 'https://www.tiktok.com/@a/video/7047596209028074758'

test('!criar respondendo uma mensagem com link usa o link (com as opções do comando)', async () => {
  bot.baixarLinks = true
  bot.criarDoLink = mock.fn(async () => ({ webp: Buffer.from('w'), ogg: Buffer.from('o') }))
  bot.enviarParaMim = mock.fn(async () => {})
  const sock = sockConectado()
  await bot.tratarComando(sock, respondendo('!criar 2-6', { extendedTextMessage: { text: `olha isso ${TT_LINK}` } }))
  await bot.tratarComando(sock, respondendo('!criar', { conversation: 'https://x.com/a/status/1' }))
  const [c1, c2] = bot.criarDoLink.mock.calls.map((c) => c.arguments)
  assert.deepEqual(c1.slice(0, 2), [TT_LINK, { modo: 'cortar', inicio: 2, fim: 6 }])
  assert.deepEqual(c1[2], { semSom: false })
  assert.equal(c2[0], 'https://x.com/a/status/1')
  assert.deepEqual(ordem(sock), ['R⏳', 'R✅', 'R⏳', 'R✅'])
})

test('!criar respondendo um link com a chave desligada explica como ligar', async () => {
  const sock = sockConectado()
  await bot.tratarComando(sock, respondendo('!criar', { conversation: TT_LINK }))
  assert.deepEqual(ordem(sock), ['R⏳', 'T', 'R❌'])
  assert.match(respostas(sock)[0], /desligado/)
})

test('!criar respondendo um texto sem link: ❌ e a explicação na conversa e na Atividade', async () => {
  const sock = sockConectado()
  await bot.tratarComando(sock, respondendo('!criar', { conversation: 'oi, tudo bem?' }))
  assert.deepEqual(ordem(sock), ['R⏳', 'T', 'R❌'])
  assert.match(respostas(sock)[0], /^⚠️ Responda uma imagem, GIF ou vídeo/)
  assert.ok(logs.some((l) => l.nivel === 'erro' && /mensagem com link/.test(l.texto)))
})

test('com "apagar o comando" ligado, um erro não apaga: fica o ❌', async () => {
  comMemeFalso(bot, { falha: 'falhou' })
  bot.apagarPedido = true
  const sock = sockConectado()
  await bot.tratarComando(sock, msgTexto('!criar gato'))
  assert.deepEqual(ordem(sock), ['R⏳', 'T', 'R❌'])
})

test('!memes e !som lista mostram só o que dá pra usar (imagem, GIF, vídeo, figurinha), sem áudio solto', async () => {
  fs.mkdirSync(bot.memesDir, { recursive: true })
  const arquivos = ['b.mp4', 'a.gif', 'a.mp3', 'foto.PNG', 'cara.jpeg', 'pronta.webp', 'so-audio.mp3', 'anotacao.txt', '.oculto.mp4']
  for (const f of arquivos) fs.writeFileSync(path.join(bot.memesDir, f), '')
  const sock = sockConectado()
  await bot.tratarComando(sock, msgTexto('!memes'))
  await bot.tratarComando(sock, msgTexto('!som lista'))
  assert.equal(respostas(sock).length, 2)
  for (const r of respostas(sock)) {
    assert.match(r, /^🔊 memes:\na\nb\ncara\nfoto\npronta\n\nPra usar/)
    assert.ok(!r.includes('anotacao') && !r.includes('oculto') && !r.includes('so-audio'))
  }
})

test('!criar <link> com a chave desligada responde explicando como ligar', async () => {
  const b = new FigsomBot({ authDir: path.join(dir, 'a2'), memesDir: path.join(dir, 'm2'), binDir: path.join(dir, 'bin'), dicaBaixador: 'Ligue a chave tal.' })
  b.componente.garantir = mock.fn()
  const sock = sockConectado()
  Object.assign(b, { sock, status: 'conectado' })
  await b.tratarComando(sock, msgTexto('!criar https://x.com/a/status/1'))
  await b.tratarComando(sock, msgTexto('!salvar https://www.tiktok.com/@a/video/1 gato'))
  const [r1, r2] = respostas(sock)
  assert.match(r1, /^⚠️ Baixar de links está desligado\. Ligue a chave tal\./)
  assert.match(r2, /desligado/)
  assert.deepEqual(ordem(sock), ['R⏳', 'T', 'R❌', 'R⏳', 'T', 'R❌'])
  assert.equal(b.componente.garantir.mock.callCount(), 0)
})

test('playlist do YouTube (ou outro site) é recusada com mensagem clara, sem baixar nada', async () => {
  bot.baixarLinks = true
  bot.componente.garantir = mock.fn()
  const sock = sockConectado()
  await bot.tratarComando(sock, msgTexto('!criar https://www.youtube.com/playlist?list=PL123'))
  await bot.tratarComando(sock, msgTexto('!salvar https://instagram.com/p/abc nome'))
  const [r1, r2] = respostas(sock)
  assert.match(r1, /é de uma playlist/)
  assert.match(r2, /Só dá pra baixar do X \(Twitter\), do TikTok e do YouTube/)
  assert.equal(bot.componente.garantir.mock.callCount(), 0)
})

test('!salvar: nome higienizado, sem sobrescrever, e a resposta diz como usar', async () => {
  bot.baixarLinks = true
  // finge o yt-dlp: "baixa" um vídeo pra pasta temporária
  bot.baixarDoLink = async (_link, _opcoes, tmp) => {
    fs.mkdirSync(path.join(tmp, 'baixado'), { recursive: true })
    const arquivo = path.join(tmp, 'baixado', 'video.mp4')
    fs.writeFileSync(arquivo, 'video')
    return { arquivo, info: { title: 'Fulano - Gato pulando', uploader: 'Fulano' } }
  }
  let avisos = 0
  bot.on('memes', () => avisos++)
  const sock = sockConectado()
  await bot.tratarComando(sock, msgTexto('!salvar https://x.com/a/status/1 Gato Bravo!'))
  await bot.tratarComando(sock, msgTexto('!salvar https://x.com/a/status/1 gato bravo'))
  await bot.tratarComando(sock, msgTexto('!salvar https://x.com/a/status/1'))
  const arquivos = fs.readdirSync(bot.memesDir).sort()
  assert.deepEqual(arquivos, ['gato-bravo-2.mp4', 'gato-bravo.mp4', 'gato-pulando.mp4'])
  const [r1, r2, r3] = respostas(sock)
  assert.match(r1, /^✅ Salvei na pasta de memes como \*gato-bravo\*\.\n.*Pra virar figurinha: !criar gato-bravo/s)
  assert.match(r2, /já tinha um "gato-bravo"/)
  assert.match(r3, /\*gato-pulando\*/)
  assert.equal(avisos, 3)
  assert.deepEqual(reacoes(sock), ['⏳', '✅', '⏳', '✅', '⏳', '✅'])
  assert.equal(apagadas(sock).length, 0)
})

test('"Criar e enviar" pelo computador exige conexão', async () => {
  await assert.rejects(bot.enviarDoPC('gato', {}), { codigo: 'desconectado' })
})

// ---------- 1.2: !fig, figurinha comum, mensagens embrulhadas, fila ----------
test('!fig pede figurinha comum (semSom) ao carregar o meme', async () => {
  const chamadas = []
  bot.carregarMeme = async (...args) => { chamadas.push(args); return { webp: Buffer.from('w') } }
  bot.enviarParaMim = mock.fn(async () => {})
  const sock = sockConectado()
  await bot.tratarComando(sock, msgTexto('!fig gato 2-6'))
  assert.deepEqual(chamadas[0][0], 'gato')
  assert.deepEqual(chamadas[0][1], { modo: 'cortar', inicio: 2, fim: 6 })
  assert.equal(chamadas[0][2].semSom, true)
  assert.deepEqual(ordem(sock), ['R⏳', 'R✅'])
})

test('sem som no pedido: meme sem áudio vira figurinha comum (enviarParaMim sem ogg)', async () => {
  comMemeFalso(bot)
  bot.carregarMeme = async () => ({ webp: Buffer.from('w') }) // sem ogg
  const sock = sockConectado()
  await bot.tratarComando(sock, msgTexto('!criar gato'))
  assert.equal(bot.enviarParaMim.mock.calls[0].arguments[3], undefined)
})

test('comando embrulhado em mensagem temporária (ephemeralMessage) é lido', async () => {
  comMemeFalso(bot)
  const sock = sockConectado()
  const msg = {
    key: { fromMe: true, id: `ID${++contador}`, remoteJid: EU_PN },
    message: { ephemeralMessage: { message: { extendedTextMessage: { text: '!criar gato' } } } },
  }
  await bot.tratarComando(sock, msg)
  assert.deepEqual(ordem(sock), ['R⏳', 'R✅'])
  assert.equal(bot.enviarParaMim.mock.callCount(), 1)
})

test('mensagem citada embrulhada (viewOnce) também é lida: vídeo respondido não vira "responda um vídeo"', async () => {
  const sock = sockConectado()
  bot.baixarMidia = mock.fn(async () => { throw new ErroFigsom('grande', 'grande demais') })
  const video = { videoMessage: { fileLength: 10 } }
  await bot.tratarComando(sock, respondendo('!criar', { viewOnceMessage: { message: video } }))
  assert.equal(bot.baixarMidia.mock.callCount(), 1)
  assert.match(respostas(sock)[0], /grande demais/)
})

test('responder figurinha ou áudio com !criar sem nome explica o que fazer', async () => {
  const sock = sockConectado()
  await bot.tratarComando(sock, respondendo('!criar', { stickerMessage: {} }))
  await bot.tratarComando(sock, respondendo('!fig', { audioMessage: {} }))
  const [r1, r2] = respostas(sock)
  assert.match(r1, /responda ela com "!criar nome"/)
  assert.match(r2, /responda ele com "!criar nome"/)
  assert.deepEqual(ordem(sock), ['R⏳', 'T', 'R❌', 'R⏳', 'T', 'R❌'])
})

test('fila: os pedidos rodam um por vez, na ordem, e cada um termina com ✅', async () => {
  let rodando = 0, maximo = 0
  const comecos = []
  bot.carregarMeme = async (nome) => {
    comecos.push(nome)
    rodando++
    maximo = Math.max(maximo, rodando)
    await new Promise((r) => setTimeout(r, 15))
    rodando--
    return { webp: Buffer.from('w') }
  }
  bot.enviarParaMim = mock.fn(async () => {})
  const sock = sockConectado()
  await Promise.all(['a', 'b', 'c'].map((n) => bot.tratarComando(sock, msgTexto(`!criar ${n}`))))
  assert.equal(maximo, 1)
  assert.deepEqual(comecos, ['a', 'b', 'c'])
  assert.deepEqual(reacoes(sock).filter((r) => r === '✅'), ['✅', '✅', '✅'])
  assert.ok(logs.some((l) => /Na fila/.test(l.texto)))
})

test('fila: um pedido que falha não trava os seguintes', async () => {
  let n = 0
  bot.carregarMeme = async () => { if (n++ === 0) throw new ErroFigsom('meme', 'falhou'); return { webp: Buffer.from('w') } }
  bot.enviarParaMim = mock.fn(async () => {})
  const sock = sockConectado()
  await Promise.all([bot.tratarComando(sock, msgTexto('!criar a')), bot.tratarComando(sock, msgTexto('!criar b'))])
  assert.equal(bot.enviarParaMim.mock.callCount(), 1)
  assert.deepEqual(reacoes(sock).filter((r) => r !== '⏳').sort(), ['✅', '❌'])
})

test('!memes que falha responde o motivo e reage ❌', async () => {
  bot.listarMemes = async () => { throw new Error('pasta sumiu') }
  const sock = sockConectado()
  await bot.tratarComando(sock, msgTexto('!memes'))
  assert.match(respostas(sock)[0], /^⚠️ pasta sumiu/)
  assert.deepEqual(reacoes(sock), ['❌'])
})

test('achar meme: maiúsculas e extensão, sem abrir brecha pra caminho', async () => {
  fs.mkdirSync(bot.memesDir, { recursive: true })
  for (const f of ['Gato.MP4', 'gato.mp3', 'foto.png']) fs.writeFileSync(path.join(bot.memesDir, f), '')
  for (const nome of ['gato', 'Gato', 'GATO', 'gato.mp4', 'Gato.MP4']) {
    const m = await bot.localizarMeme(nome)
    assert.equal(path.basename(m.video), 'Gato.MP4', nome)
    assert.equal(path.basename(m.audio), 'gato.mp3', nome)
  }
  assert.equal((await bot.localizarMeme('foto.png')).imagem !== null, true)
  assert.equal((await bot.localizarMeme('gato.png')).video, null) // pediu .png: não pega o .mp4
  assert.equal((await bot.localizarMeme('gato.mp3')).video !== null, true) // pediu o áudio: o vídeo continua valendo
  for (const nome of ['../gato.mp4', '..\\gato.mp4', 'pasta/gato.mp4', '.gato.mp4']) {
    await assert.rejects(bot.localizarMeme(nome), { codigo: 'nome' }, nome)
  }
})

test('meme só com áudio ou inexistente: erro que explica', async () => {
  fs.mkdirSync(bot.memesDir, { recursive: true })
  fs.writeFileSync(path.join(bot.memesDir, 'so.mp3'), '')
  await assert.rejects(bot.carregarMeme('so', {}), /tem só áudio/)
  await assert.rejects(bot.carregarMeme('nada', {}), /Não achei "nada"/)
  await assert.rejects(bot.carregarMeme('nada', {}, { figurinha: Buffer.from('w') }), /Não achei som/)
})

// ---------- fila: teto, prazo e conexão que cai ----------
test('fila cheia: o sexto pedido é recusado com o motivo', async () => {
  let soltar
  const trava = new Promise((r) => { soltar = r })
  bot.carregarMeme = async () => { await trava; return { webp: Buffer.from('w'), ogg: Buffer.from('o') } }
  bot.enviarParaMim = async () => {}
  const sock = sockConectado()
  const pedidos = [1, 2, 3, 4, 5, 6].map((n) => bot.tratarComando(sock, msgTexto(`!criar meme${n}`)))
  await new Promise((r) => setImmediate(r))
  soltar()
  await Promise.all(pedidos)
  assert.equal(respostas(sock).length, 1)
  assert.match(respostas(sock)[0], /fila está cheia/)
  assert.equal(reacoes(sock).filter((r) => r === '✅').length, 5)
})

test('pedido travado vence o prazo e libera a fila pro próximo', async () => {
  bot.prazoTarefaMs = 30
  bot.carregarMeme = async (nome) => {
    if (nome === 'trava') await new Promise(() => {})
    return { webp: Buffer.from('w'), ogg: Buffer.from('o') }
  }
  bot.enviarParaMim = mock.fn(async () => {})
  const sock = sockConectado()
  await Promise.all(['trava', 'gato'].map((n) => bot.tratarComando(sock, msgTexto(`!criar ${n}`))))
  assert.match(respostas(sock)[0], /demorou demais/)
  assert.equal(bot.enviarParaMim.mock.callCount(), 1)
  assert.equal(bot.naFilaN, 0)
})

test('conexão caiu enquanto o pedido esperava: avisa no log e não usa o socket velho', async () => {
  let soltar
  const trava = new Promise((r) => { soltar = r })
  bot.carregarMeme = mock.fn(async () => { await trava; return { webp: Buffer.from('w'), ogg: Buffer.from('o') } })
  bot.enviarParaMim = mock.fn(async () => {})
  const sock = sockConectado()
  const primeiro = bot.tratarComando(sock, msgTexto('!criar a'))
  const segundo = bot.tratarComando(sock, msgTexto('!criar b'))
  await new Promise((r) => setImmediate(r))
  Object.assign(bot, { sock: null, status: 'reconectando' })
  soltar()
  await Promise.all([primeiro, segundo])
  assert.equal(bot.carregarMeme.mock.callCount(), 1)
  assert.ok(logs.some((l) => /conexão caiu/.test(l.texto)))
})

// ---------- mensagem respondida que não dá pra usar ----------
test('!criar nome respondendo algo ilegível (figurinha com som) responde o motivo', async () => {
  bot.carregarMeme = mock.fn(async () => ({ webp: Buffer.from('w'), ogg: Buffer.from('o') }))
  const sock = sockConectado()
  await bot.tratarComando(sock, respondendo('!criar gato', { messageContextInfo: {} }))
  assert.equal(bot.carregarMeme.mock.callCount(), 0)
  assert.match(respostas(sock)[0], /figurinha com som/)
  assert.deepEqual(reacoes(sock), ['⏳', '❌'])
})

test('figurinha de outro formato é recusada antes de baixar', async () => {
  bot.baixarMidia = mock.fn(async () => {})
  const sock = sockConectado()
  await bot.tratarComando(sock, respondendo('!criar gato', { stickerMessage: { isLottie: true } }))
  await bot.tratarComando(sock, respondendo('!criar gato', { stickerMessage: { mimetype: 'application/was' } }))
  assert.equal(bot.baixarMidia.mock.callCount(), 0)
  assert.equal(respostas(sock).filter((r) => /só WebP/.test(r)).length, 2)
})

test('com o formato do som quebrado, figurinha + nome falha antes de baixar', async () => {
  bot.problemaFormato = 'teste'
  bot.baixarMidia = mock.fn(async () => {})
  const sock = sockConectado()
  await bot.tratarComando(sock, respondendo('!criar gato', { stickerMessage: { mimetype: 'image/webp' } }))
  assert.equal(bot.baixarMidia.mock.callCount(), 0)
  assert.match(respostas(sock)[0], /com som desligado/)
})

test('mídia respondida grande demais (bytes ou resolução) é recusada antes de baixar', async () => {
  await assert.rejects(bot.baixarMidia({ fileLength: 16 * 1024 * 1024 }, 'x', 'image'), { codigo: 'grande' })
  await assert.rejects(bot.baixarMidia({ fileLength: 2_000_000 }, 'x', 'sticker'), { codigo: 'grande' })
  await assert.rejects(bot.baixarMidia({ fileLength: 17 * 1024 * 1024 }, 'x', 'audio'), { codigo: 'grande' })
  await assert.rejects(bot.baixarMidia({ width: 20_000, height: 20_000 }, 'x', 'image'), { codigo: 'grande' })
})

test('!memes mostra com a extensão os nomes que o comando leria como trecho ou opção', async () => {
  fs.mkdirSync(bot.memesDir, { recursive: true })
  for (const n of ['7-8.mp4', 'ajustar.png', 'gato.mp4']) fs.writeFileSync(path.join(bot.memesDir, n), '')
  assert.deepEqual(await bot.listarMemes(), ['7-8.mp4', 'ajustar.png', 'gato'])
  assert.equal(interpretarComando('!criar 7-8.mp4').nome, '7-8.mp4')
  assert.equal(interpretarComando('!criar ajustar.png').nome, 'ajustar.png')
})
