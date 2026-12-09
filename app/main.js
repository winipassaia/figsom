// figsom (app com janela) — processo principal do Electron

import { app, BrowserWindow, ipcMain, shell, Menu, powerMonitor, net } from 'electron'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import QRCode from 'qrcode'
import { FigsomBot } from '../src/bot.js'
import { limparCaminhos, definirFfmpeg, encerrarFfmpeg, liberarFfmpeg } from '../src/enviar.js'
import { cancelarDownloads } from '../src/baixar.js'
import { listarBiblioteca, miniaturaComCache, limparMiniaturas, nomeSeguro } from '../src/memes.js'
import { criarAtualizador, modoAtualizacao, URL_API } from './atualizar.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// Só uma janela por vez: duas instâncias usariam a mesma sessão e uma derrubaria a outra.
// app.exit (e não app.quit) pra não chegar a criar janela nem conectar.
const primeiraInstancia = app.requestSingleInstanceLock()
if (!primeiraInstancia) app.exit(0)
// demo (prints de desenvolvimento): no Windows, janela coberta por outra não repinta e o print sai velho
if (process.env.FIGSOM_DEMO) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')

// ---------- caminhos ----------
const DADOS = app.getPath('userData') // ex.: %APPDATA%/figsom
const AUTH_DIR = path.join(DADOS, 'auth')
const CONFIG_ARQ = path.join(DADOS, 'config.json')
const BIN_DIR = path.join(DADOS, 'bin') // yt-dlp, baixado só se a chave "Baixar de links" for ligada
const MINIATURAS_DIR = path.join(DADOS, 'miniaturas')
const REGISTRO_CONEXAO = path.join(DADOS, 'figsom-conexao.log') // sempre ligado; sem mensagens nem número
// no modo demo (prints de desenvolvimento) a pasta de memes é de mentira, dentro do --user-data-dir
const MEMES_DIR = process.env.FIGSOM_DEMO ? path.join(DADOS, 'memes-demo') : path.join(app.getPath('documents'), 'figsom', 'memes')
const PAGINA = path.join(__dirname, 'index.html')

function caminhoFfmpeg() {
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  // App instalado: sempre o ffmpeg que vem junto (sem cair pro PATH, que no Windows procura
  // primeiro na pasta atual e poderia rodar um ffmpeg.exe qualquer).
  if (app.isPackaged) return path.join(process.resourcesPath, 'ffmpeg', exe)
  if (process.env.FIGSOM_FFMPEG) return process.env.FIGSOM_FFMPEG // desenvolvimento: o mesmo dos testes
  const dev = path.join(__dirname, '..', 'vendor', 'ffmpeg', exe)
  return fs.existsSync(dev) ? dev : 'ffmpeg' // desenvolvimento: vendor/ ou o do PATH
}

definirFfmpeg(caminhoFfmpeg()) // miniaturas da aba Memes funcionam mesmo antes de conectar

// Links externos: só páginas do GitHub, e sempre no navegador
function abrirLinkSeguro(url) {
  try {
    const u = new URL(url)
    if (u.protocol === 'https:' && u.hostname === 'github.com') shell.openExternal(u.href)
  } catch {}
}

// ---------- config ----------
const PADRAO = { aceitouAviso: false, apagarPedido: false, baixarLinks: false, avisarAtualizacao: true }
function lerConfig() {
  try {
    // 1.0 → 1.1: o antigo "apagarComando" (que vinha ligado) é descartado; agora o padrão é não apagar
    const { apagarComando, ...salvo } = JSON.parse(fs.readFileSync(CONFIG_ARQ, 'utf8'))
    return { ...PADRAO, ...salvo }
  } catch {
    return { ...PADRAO }
  }
}
function salvarConfig(c) {
  fs.mkdirSync(DADOS, { recursive: true })
  fs.writeFileSync(CONFIG_ARQ, JSON.stringify(c, null, 2))
}
let config = lerConfig()

// ---------- estado compartilhado com a janela ----------
const estado = { status: 'parado', qr: null, conta: null, logs: [], baixador: { estado: 'desligado' } }
let janela = null
let bot = null

function enviar(canal, dado) {
  if (janela && !janela.isDestroyed()) janela.webContents.send(canal, dado)
}

function addLog(entrada) {
  estado.logs.push(entrada)
  if (estado.logs.length > 300) estado.logs.shift()
  enviar('log', entrada)
}

// Erro solto (do Baileys, do ws...): registra na Atividade e o bot continua ligado.
// Sem isso o Node derruba o processo. Os números longos saem porque a tela pode aparecer em vídeos.
function erroSolto(e) {
  console.error(e)
  const texto = limparCaminhos(String(e?.message ?? e)).replace(/\d{8,}/g, '…').slice(0, 300)
  addLog({ nivel: 'erro', texto: `Erro inesperado (o figsom continua ligado): ${texto}`, hora: new Date() })
}
process.on('uncaughtException', erroSolto)
process.on('unhandledRejection', erroSolto)

function criarBot() {
  bot = new FigsomBot({
    authDir: AUTH_DIR,
    memesDir: MEMES_DIR,
    binDir: BIN_DIR,
    ffmpeg: caminhoFfmpeg(),
    dicaFfmpeg: app.isPackaged
      ? 'O ffmpeg que vem com o figsom sumiu (às vezes o antivírus remove). Reinstale o figsom.'
      : 'Rode o app com o ffmpeg em vendor/ffmpeg ou no PATH.',
    baixarLinks: config.baixarLinks,
    dicaBaixador: 'Pra ligar: no figsom do computador, abra a aba Memes e ligue a chave "Baixar de links (X, TikTok e YouTube)".',
    apagarPedido: config.apagarPedido,
    soConversaComigo: true,
    registroConexao: REGISTRO_CONEXAO,
  })
  bot.on('log', addLog)
  bot.on('baixador', (b) => {
    estado.baixador = b
    enviar('estado', publico())
  })
  bot.on('memes', () => enviar('memes'))
  bot.on('status', (s) => {
    estado.status = s
    if (s !== 'aguardando-qr') estado.qr = null
    if (s === 'deslogado' || s === 'parado') estado.conta = null
    enviar('estado', publico())
  })
  bot.on('qr', async (qr) => {
    estado.qr = await QRCode.toDataURL(qr, { margin: 1, width: 520, color: { dark: '#22193A', light: '#FFFFFF' } })
    enviar('estado', publico())
  })
  bot.on('conta', (c) => {
    estado.conta = c
    enviar('estado', publico())
  })
}

// cria o bot sem conectar (a aba Memes funciona mesmo desconectado)
function garantirBot() {
  if (!bot) {
    criarBot()
    if (config.baixarLinks) bot.conferirBaixador()
  }
  return bot
}

const publico = () => ({
  status: estado.status,
  qr: estado.qr,
  conta: estado.conta,
  vinculado: !!bot?.vinculado, // tem conta vinculada: só aí o "Reconectar agora" faz sentido
  baixador: estado.baixador,
  config,
  memesDir: MEMES_DIR,
  versao: app.getVersion(),
  atualizacao: atualizador.estado(),
})

// ---------- atualização ----------
let religarSeFalhar = false
const atualizador = criarAtualizador({
  versaoAtual: app.getVersion(),
  modo: modoAtualizacao({ plataforma: process.platform, empacotado: app.isPackaged, env: process.env }),
  ativo: () => config.aceitouAviso && config.avisarAtualizacao,
  buscar: () => net.fetch(URL_API, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) }),
  // carregado só no clique em "Atualizar agora"
  carregarUpdater: async () => (await import('electron-updater')).default.autoUpdater,
  mudou: (a) => enviar('atualizacao', a),
  registrar: (texto) => addLog({ nivel: 'erro', texto: limparCaminhos(texto), hora: new Date() }),
  antesDeInstalar: async () => {
    religarSeFalhar = ['iniciando', 'aguardando-qr', 'conectado', 'reconectando'].includes(bot?.status)
    addLog({ nivel: 'info', texto: 'Fechando pra instalar a atualização...', hora: new Date() })
    await bot?.stop()
    encerrarFilhos()
    app.releaseSingleInstanceLock() // no AppImage a versão nova abre antes desta terminar de fechar
  },
  falhouInstalar: () => {
    app.requestSingleInstanceLock()
    liberarFfmpeg()
    if (religarSeFalhar) iniciarBot()
  },
})

// yt-dlp e ffmpeg não podem sobrar rodando depois que o app fecha
function encerrarFilhos() {
  cancelarDownloads()
  encerrarFfmpeg()
}

async function iniciarBot() {
  garantirBot()
  if (['iniciando', 'aguardando-qr', 'conectado', 'reconectando', 'desconectando'].includes(bot.status)) return
  addLog({ nivel: 'info', texto: 'Iniciando conexão com o WhatsApp...', hora: new Date() })
  try {
    await bot.start() // não deveria lançar (as falhas viram nova tentativa ou "sessao-ilegivel")
  } catch (e) {
    addLog({ nivel: 'erro', texto: `Não consegui iniciar: ${limparCaminhos(e.message)}`, hora: new Date() })
    if (bot.status === 'iniciando') bot.setStatus('parado') // não deixa a tela presa em "Conectando…"
  }
}

// ---------- IPC ----------
// Só a página do próprio app (app/index.html) pode chamar o processo principal
function remetenteOk(e) {
  try {
    const arq = fileURLToPath(e.senderFrame?.url || '')
    return process.platform === 'win32' ? arq.toLowerCase() === PAGINA.toLowerCase() : arq === PAGINA
  } catch {
    return false
  }
}
function tratar(canal, fn) {
  ipcMain.handle(canal, (e, ...args) => {
    if (!remetenteOk(e)) throw new Error(`chamada recusada (${canal})`)
    return fn(...args)
  })
}

tratar('estado', () => ({ ...publico(), logs: estado.logs, ...(process.env.FIGSOM_DEMO_AVISO ? { config: { ...config, aceitouAviso: false } } : {}) }))
tratar('aceitar-aviso', async () => {
  config = { ...config, aceitouAviso: true }
  salvarConfig(config)
  setTimeout(() => atualizador.verificar(), 10_000)
  await iniciarBot()
  return publico()
})
tratar('conectar', () => iniciarBot())
// Pausar = desligar sem perder a sessão (igual a fechar o app ou o Ctrl+C do terminal)
tratar('pausar', async () => {
  await bot?.pausar()
})
// Reconectar agora: derruba e conecta de novo na hora, sem QR (conectado ou reconectando)
tratar('reconectar', async () => {
  await bot?.reconectarAgora('usuario')
})
tratar('desconectar', async () => {
  await bot?.logout()
  estado.conta = null
  enviar('estado', publico())
})
tratar('abrir-memes', async () => {
  fs.mkdirSync(MEMES_DIR, { recursive: true })
  await shell.openPath(MEMES_DIR)
})
// A janela só pode mudar opções conhecidas, com o tipo certo
tratar('config', (mudancas) => {
  if (typeof mudancas?.apagarPedido === 'boolean') {
    config = { ...config, apagarPedido: mudancas.apagarPedido }
    salvarConfig(config)
    if (bot) bot.apagarPedido = config.apagarPedido
  }
  if (typeof mudancas?.baixarLinks === 'boolean') {
    config = { ...config, baixarLinks: mudancas.baixarLinks }
    salvarConfig(config)
    garantirBot().definirBaixarLinks(config.baixarLinks) // ligar baixa o yt-dlp (progresso na Atividade)
  }
  if (typeof mudancas?.avisarAtualizacao === 'boolean') {
    config = { ...config, avisarAtualizacao: mudancas.avisarAtualizacao }
    salvarConfig(config)
    if (config.avisarAtualizacao) atualizador.verificar()
    else atualizador.esquecer()
  }
  return publico()
})
tratar('atualizacao-baixar', () => atualizador.baixar())
tratar('atualizacao-instalar', async () => {
  if (enviandoDoPC || baixandoDoPC) return recusa('Espere a figurinha ou o download terminar.')
  await atualizador.instalar()
  return { ok: true }
})
tratar('abrir-link', (url) => abrirLinkSeguro(String(url)))

// ---------- aba Memes ----------
// Tudo que vem da janela é conferido aqui: tipo, tamanho e valores permitidos
const ehObjeto = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const ehNome = (v) => typeof v === 'string' && v.length <= 120 && nomeSeguro(v)
const ehSegundo = (v) => v === null || v === undefined || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 3600)
const recusa = (erro) => ({ ok: false, erro })

tratar('listar-memes', async () => {
  const itens = await listarBiblioteca(MEMES_DIR)
  limparMiniaturas({ memesDir: MEMES_DIR, cacheDir: MINIATURAS_DIR }).catch(() => {})
  return itens
})

// Miniaturas: no máximo 2 ffmpeg ao mesmo tempo
let gerando = 0
const filaMiniaturas = []
async function comVaga(fn) {
  if (gerando >= 2) await new Promise((r) => filaMiniaturas.push(r))
  gerando++
  try {
    return await fn()
  } finally {
    gerando--
    filaMiniaturas.shift()?.()
  }
}
tratar('miniatura', async (nome) => {
  if (!ehNome(nome)) return null
  try {
    const buf = await comVaga(() => miniaturaComCache({ memesDir: MEMES_DIR, cacheDir: MINIATURAS_DIR, nome }))
    return buf ? `data:image/webp;base64,${buf.toString('base64')}` : null
  } catch {
    return null // sem miniatura, a janela mostra um ícone
  }
})

// "Criar e enviar": figurinha de um meme da pasta → conversa "Você"
let enviandoDoPC = false
tratar('criar-enviar', async (pedido) => {
  if (!ehObjeto(pedido) || !ehNome(pedido.nome)) return recusa('Meme inválido.')
  const { nome, modo = 'cortar', inicio = null, fim = null } = pedido
  if (!['cortar', 'ajustar'].includes(modo)) return recusa('Opção inválida.')
  if (!ehSegundo(inicio) || !ehSegundo(fim)) return recusa('Trecho inválido: use segundos, como 2 e 6.')
  if (fim != null && !(fim > (inicio ?? 0))) return recusa('Trecho inválido: o fim precisa vir depois do início.')
  if (!bot || bot.status !== 'conectado') return recusa('Conecte o WhatsApp antes de enviar.')
  if (enviandoDoPC) return recusa('Espere a figurinha anterior terminar.')
  enviandoDoPC = true
  try {
    await bot.enviarDoPC(nome, { modo, ...(inicio != null ? { inicio } : {}), ...(fim != null ? { fim } : {}) })
    return { ok: true }
  } catch (e) {
    return recusa(bot.mensagemDeErro(e))
  } finally {
    enviandoDoPC = false
  }
})

// "Baixar vídeo": link do X/TikTok → pasta de memes
let baixandoDoPC = false
tratar('baixar-link', async (pedido) => {
  if (!ehObjeto(pedido) || typeof pedido.url !== 'string' || pedido.url.length > 2048) return recusa('Link inválido.')
  if (pedido.nome != null && (typeof pedido.nome !== 'string' || pedido.nome.length > 80)) return recusa('Nome inválido.')
  if (!config.baixarLinks) return recusa('Ligue a chave "Baixar de links (X, TikTok e YouTube)" primeiro.')
  if (baixandoDoPC) return recusa('Espere o download anterior terminar.')
  baixandoDoPC = true
  const b = garantirBot()
  try {
    b.log(`🎬 Pedido do computador: baixar ${b.descreverLink(pedido.url)}`)
    const r = await b.salvarDeLink(pedido.url, pedido.nome?.trim() || null)
    return { ok: true, nome: r.nome, semAudio: r.semAudio }
  } catch (e) {
    const erro = b.mensagemDeErro(e)
    b.log(`✖ ${erro}`, 'erro')
    return recusa(erro)
  } finally {
    baixandoDoPC = false
  }
})

// ---------- janela ----------
function criarJanela() {
  janela = new BrowserWindow({
    width: 1040,
    height: 760,
    minWidth: 860,
    minHeight: 620,
    backgroundColor: '#F1EEF8',
    title: 'figsom',
    icon: path.join(__dirname, 'icone.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  janela.once('ready-to-show', () => janela.show())
  janela.loadFile(PAGINA)
  // links externos abrem no navegador, nunca dentro do app
  janela.webContents.setWindowOpenHandler(({ url }) => {
    abrirLinkSeguro(url)
    return { action: 'deny' }
  })
  janela.webContents.on('will-navigate', (e) => e.preventDefault())
}

app.on('second-instance', () => {
  if (janela) {
    if (janela.isMinimized()) janela.restore()
    janela.focus()
  }
})

app.whenReady().then(async () => {
  if (!primeiraInstancia) return
  Menu.setApplicationMenu(null)
  if (process.env.FIGSOM_DEMO && !process.env.FIGSOM_DEMO_AVISO) config = { ...config, aceitouAviso: true }
  criarJanela()
  if (process.env.FIGSOM_DEMO) {
    // modo de desenvolvimento: estados falsos + screenshots (não conecta)
    const { rodarDemo } = await import('./demo.js')
    return rodarDemo({
      janela, estado, enviar, publico, addLog, QRCode, app, memesDir: MEMES_DIR, ffmpeg: caminhoFfmpeg(),
      mudarConfig: (m) => { config = { ...config, ...m } },
    })
  }
  if (app.isPackaged && !fs.existsSync(caminhoFfmpeg())) {
    addLog({ nivel: 'erro', texto: 'O ffmpeg que vem com o figsom não foi encontrado. Reinstale o figsom (às vezes o antivírus remove o arquivo).', hora: new Date() })
  }
  if (config.aceitouAviso) iniciarBot()
  // Versão nova: um pouco depois de abrir (pra não atrasar a conexão) e a cada 12 h
  setTimeout(() => atualizador.verificar(), 10_000)
  setInterval(() => atualizador.verificar(), 12 * 60 * 60 * 1000)
  // Ao acordar da suspensão a conexão antiga costuma estar morta sem saber: reconecta na hora
  powerMonitor.on('resume', () => { bot?.reconectarAgora('suspensao') })
})

app.on('window-all-closed', async () => {
  encerrarFilhos()
  await bot?.stop()
  app.quit()
})
app.on('will-quit', encerrarFilhos)
