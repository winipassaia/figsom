// bot.js — núcleo do figsom: conecta no WhatsApp e atende os comandos (!criar, !salvar, !memes, !ajuda).
// Usado tanto pelo terminal (index.js) quanto pelo app com janela (app/).
//
// Eventos:
//   'log'      ({ nivel: 'info'|'ok'|'aviso'|'erro', texto })
//   'qr'       (string do QR)
//   'status'   ('iniciando'|'aguardando-qr'|'conectado'|'reconectando'|'pausado'|'parado'|'desconectando'|'deslogado'|'sessao-ilegivel')
//              pausado = desligado pelo usuário com a sessão guardada (volta sem QR)
//              sessao-ilegivel = o creds.json da sessão está corrompido: parado até o usuário desconectar
//   'conta'    ({ nome, numero })
//   'baixador' ({ estado: 'desligado'|'baixando'|'pronto'|'erro', progresso?, versao? })
//   'memes'    () a pasta de memes ganhou um vídeo novo

import makeWASocket, {
  proto,
  WAMessageStubType,
  jidNormalizedUser,
  useMultiFileAuthState,
  downloadContentFromMessage,
  normalizeMessageContent,
} from 'baileys'
import pino from 'pino'
import { EventEmitter } from 'node:events'
import { createWriteStream, readFileSync, constants as fsConst } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { instalarGancho } from './raw.js'
import { dissecar } from './captura.js'
import {
  instalarGanchoEncode, conferirFormato, enviarFigSom, paraWebp, paraOgg, definirFfmpeg, inspecionar,
  comPastaTemp, ErroFigsom, limparCaminhos, ehWebp, LIMITE_WEBP,
} from './enviar.js'
import { interpretarComando, textoAjuda, acharLink } from './comandos.js'
import { VIDEO, AUDIO, IMAGEM, nomeSeguro, separarExtensao, nomeAmbiguo, acharArquivo, listarBiblioteca, higienizarNome, nomeDoTitulo, nomeLivre } from './memes.js'
import { paraFigurinhaParada, paraFigurinhaAnimada, enviarFigurinha } from './figurinha.js'
import { ComponenteYtDlp, validarLink, baixarComYtDlp, acharNoPath, NOME_SITE } from './baixar.js'
import { decidirQueda, estadoInicial, significado, limparSessoesSinal, EscolhaVersao } from './conexao.js'
import { RegistroConexao } from './registro.js'

const MB = 1024 * 1024
// mídia respondida no WhatsApp, por tipo (do vídeo só os 10 primeiros segundos são usados mesmo)
const LIMITE_MIDIA = { video: 100 * MB, image: 15 * MB, audio: 16 * MB, sticker: LIMITE_WEBP }
const LIMITE_PIXELS = 40_000_000 // imagem maior que isso (ex.: 8000x5000) pesa demais pra converter
const PRAZO_DOWNLOAD_MS = 120_000
const PRAZO_TAREFA_MS = 6 * 60_000 // um pedido travado não pode prender a fila pra sempre
const MAX_NA_FILA = 5 // contando o que está rodando
const LIMITE_SEG = 10 // a figurinha usa no máximo 10 s
const LIMITE_SALVAR_SEG = 60 // o !salvar guarda até 60 s do vídeo
const ESPERA_LOGOUT_MS = 8000
const GUARDAR_ENVIADAS_MS = 60 * 60 * 1000 // pra reenviar se algum aparelho pedir (retry)

// OGG do áudio do arquivo, ou null se ele não tem áudio (aí vira figurinha comum)
const oggOuNada = (entrada, opcoes) => paraOgg(entrada, opcoes).catch((e) => {
  if (e.codigo === 'sem-audio') return null
  throw e
})

const espera = (ms) => new Promise((r) => setTimeout(r, ms))
const comPrazo = (promessa, ms) => Promise.race([promessa, espera(ms).then(() => { throw new Error('tempo esgotado') })])

// ---------- sincronização inicial ----------
// Ao vincular, o celular manda pro aparelho novo uma "sincronização": contatos, endereços (LID↔número)
// e conversas recentes. Até a 1.1.0 o figsom recusava TUDO, e o próprio Baileys avisa que isso deixa a
// sessão instável: na prática, depois de algumas horas os seus aparelhos paravam de repassar as SUAS
// mensagens pro figsom (o "!criar" sumia calado) e só um QR novo resolvia.
// Desde a 1.1.1: aceita só o mínimo (contatos e endereços), sem nenhuma conversa nem mensagem. Nada disso
// é guardado nem mostrado (o figsom nem escuta o evento messaging-history.set); os endereços vão pra
// sessão, como já iam. Testado: conexão mantida de um dia pro outro, com o PC reiniciado no meio.
// Diagnóstico: FIGSOM_SYNC=minima|padrao|nenhuma troca o modo sem recompilar.
const TIPO = proto.HistorySync.HistorySyncType
// Marca na pasta da sessão: "esta conexão foi vinculada já com a sincronização certa" (1.1.1+).
// Some junto com a sessão ao desconectar. Sem ela, a conexão veio da 1.1.0 e vale vincular de novo.
const MARCA_VINCULO = 'figsom-vinculo.json'
export const MODOS_SINCRONIZACAO = {
  // contatos (nomes) e dados auxiliares com os endereços LID; nenhuma conversa
  minima: new Set([TIPO.PUSH_NAME, TIPO.NON_BLOCKING_DATA]),
  // padrão do Baileys: tudo menos o histórico completo (inclui conversas recentes, descartadas na hora)
  padrao: new Set(Object.values(TIPO).filter((t) => typeof t === 'number' && t !== TIPO.FULL)),
  // comportamento da 1.1.0: recusa tudo
  nenhuma: new Set(),
}
export function politicaSincronizacao(modo) {
  const aceitos = MODOS_SINCRONIZACAO[modo] || MODOS_SINCRONIZACAO.minima
  return ({ syncType } = {}) => aceitos.has(syncType)
}

let ganchosInstalados = false

export class FigsomBot extends EventEmitter {
  constructor({
    authDir = 'auth',
    memesDir = 'memes',
    dumpDir = 'dumps',
    binDir = 'bin',
    ffmpeg = 'ffmpeg',
    dicaFfmpeg = 'Instale o ffmpeg (Windows: winget install ffmpeg; Ubuntu/Debian: sudo apt install ffmpeg).',
    baixarLinks = false,
    dicaBaixador = 'Pra ligar: mude baixarLinks pra true no topo do index.js e reinicie o figsom.',
    apagarPedido = false, // apagar o comando depois de enviar (a reação ✅ já confirma)
    soConversaComigo = true,
    capturar = false,
    sincronizacao = process.env.FIGSOM_SYNC || 'minima', // veja MODOS_SINCRONIZACAO
    registroConexao, // arquivo do registro de conexão (padrão: figsom-conexao.log ao lado da pasta auth)
  } = {}) {
    super()
    this.sincronizacao = MODOS_SINCRONIZACAO[sincronizacao] ? sincronizacao : 'minima'
    Object.assign(this, { authDir, memesDir, dumpDir, ffmpeg, dicaFfmpeg, dicaBaixador, apagarPedido, soConversaComigo, capturar })
    definirFfmpeg(ffmpeg)
    // FIGSOM_LOG=<arquivo>: grava o log do Baileys (conexão, criptografia, recibos) pra investigar problemas.
    // Fica só no seu computador e não tem o texto das mensagens. Desligado por padrão.
    this.logger = process.env.FIGSOM_LOG
      ? pino({ level: 'debug' }, pino.destination({ dest: process.env.FIGSOM_LOG, sync: false, mkdir: true }))
      : pino({ level: 'silent' })
    this.sock = null
    this.parando = false
    this.status = 'parado'
    this.jaVistos = new Set()
    this.geracao = 0 // muda a cada start/stop/logout: invalida sockets e timers antigos
    this.timerReconexao = null
    this.conexao = estadoInicial() // política de reconexão (src/conexao.js)
    this.versoes = new EscolhaVersao({ pasta: authDir })
    this.registro = new RegistroConexao(registroConexao || path.join(path.dirname(path.resolve(authDir)), 'figsom-conexao.log'))
    this.criarSocket = makeWASocket // os testes trocam por um socket falso
    this.carregarSessao = useMultiFileAuthState // idem
    this.vinculado = false // tem conta vinculada (creds.me.id): sem isso, "Reconectar agora" só geraria outro QR
    this.enviadas = new Map() // id → mensagem enviada (o PRÓPRIO objeto, pro reenvio funcionar)
    this.jidComigo = null // a conversa "Você" como ela chegou nos comandos (número ou LID)
    this.baixarLinks = !!baixarLinks
    this.baixador = { estado: 'desligado' }
    this.componente = new ComponenteYtDlp({
      pasta: binDir,
      log: (t, n) => this.log(t, n),
      aoMudar: (s) => this.mudarBaixador(s),
    })
    if (!ganchosInstalados) {
      instalarGanchoEncode()
      if (capturar) instalarGancho(dumpDir, (t) => this.log(t))
      ganchosInstalados = true
    }
    this.problemaFormato = conferirFormato()
  }

  log(texto, nivel = 'info') {
    this.emit('log', { nivel, texto, hora: new Date() })
  }

  setStatus(s) {
    this.status = s
    this.emit('status', s)
  }

  // ---------- conexão ----------
  cancelarReconexao() {
    clearTimeout(this.timerReconexao)
    this.timerReconexao = null
  }

  // Encerra o socket atual (se houver) e esquece ele: eventos dele passam a ser ignorados
  encerrarSocket() {
    const sock = this.sock
    this.sock = null
    try { sock?.end(undefined) } catch {}
  }

  // buscarVersao: busca a versão do WhatsApp Web de novo em vez de reaproveitar a última busca
  // (depois de um 405 e no "Reconectar agora")
  // Nunca lança: uma falha antes do socket existir vai pra falhaAoIniciar (nova tentativa, ou parar se a
  // sessão estiver ilegível), em vez de deixar o figsom parado em "Conectando…".
  async start({ buscarVersao = false } = {}) {
    this.cancelarReconexao()
    this.encerrarSocket()
    const geracao = ++this.geracao
    this.parando = false
    this.conectadoEm = null
    this.vinculado = this.lerVinculado()
    this.setStatus('iniciando')
    if (this.problemaFormato && geracao === 1) {
      this.log(`O formato da figurinha com som não está saindo certo com esta versão do Baileys (${this.problemaFormato}). O envio fica desligado.`, 'erro')
    }
    try {
      await this.abrirSocket(geracao, { buscarVersao })
    } catch (e) {
      this.falhaAoIniciar(e, geracao)
    }
  }

  async abrirSocket(geracao, { buscarVersao }) {
    await fs.mkdir(this.memesDir, { recursive: true })
    const { state, saveCreds } = await this.carregarSessao(this.authDir)
    const escolha = await this.versoes.escolher({ buscarDeNovo: buscarVersao })
    for (const f of escolha.falhas) this.registro.registrar('versao-falhou', f)
    // Enquanto esperávamos, alguém pode ter chamado stop/logout/start: aí este start morre aqui
    if (geracao !== this.geracao || this.parando) return
    if (escolha.buscou && /^(salva|embutida)/.test(escolha.origem)) {
      this.log(`Não consegui checar a versão do WhatsApp Web, usando ${escolha.origem.startsWith('salva') ? 'a última que funcionou' : 'a que vem com o figsom'}.`, 'aviso')
    }
    const { versao, origem } = escolha
    this.versaoAtual = { versao, origem }
    this.registro.registrar('conectando', { versao, origem })

    const sock = this.criarSocket({
      version: versao,
      auth: state,
      logger: this.logger,
      markOnlineOnConnect: false,
      syncFullHistory: false, // nunca pede o histórico completo
      shouldSyncHistoryMessage: politicaSincronizacao(this.sincronizacao),
      getMessage: async (key) => this.enviadas.get(key.id)?.mensagem,
    })
    this.sock = sock
    const atual = () => this.sock === sock

    sock.ev.on('creds.update', async () => {
      if (!atual()) return
      try { await saveCreds() } catch (e) { this.log(`Não consegui salvar a sessão: ${limparCaminhos(e.message)}`, 'erro') }
    })

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (!atual()) return // socket antigo: ignora tudo
      try {
        if (qr) {
          this.pareando = true // a próxima conexão aberta é um vínculo novo
          this.setStatus('aguardando-qr')
          this.emit('qr', qr)
        }
        if (connection === 'open') {
          this.conectadoEm = Date.now()
          this.vinculado = true
          this.registro.registrar('conectado', { versao, origem })
          this.versoes.lembrarQueConectou(versao, origem) // sem await: não atrasa o "Conectado!"
          this.setStatus('conectado')
          const numero = (sock.user?.id || '').split(':')[0].split('@')[0]
          this.emit('conta', { nome: sock.user?.name || '', numero })
          this.log(`Conectado${sock.user?.name ? ' como ' + sock.user.name : ''}! Agora é só usar o "!criar" na conversa com você mesmo ("!ajuda" mostra todos os comandos).`, 'ok')
          await this.conferirVinculo()
        }
        if (connection === 'close') await this.aoFechar(lastDisconnect, geracao, sock)
      } catch (e) {
        this.log(`Erro na conexão: ${limparCaminhos(e.message)}`, 'erro')
      }
    })

    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (!atual()) return
      // 'append' inclui o que chegou enquanto o figsom estava fechado
      if (type !== 'notify' && type !== 'append') return
      for (const msg of messages) {
        try {
          this.logger.debug({ figsom: 'upsert', type, id: msg.key?.id, fromMe: msg.key?.fromMe,
            servidor: msg.key?.remoteJid?.split('@')[1], temMensagem: !!msg.message,
            stub: msg.messageStubType, motivo: msg.messageStubParameters }, 'figsom: mensagem recebida')
          this.avisarSeIlegivel(sock, msg)
          await this.tratarComando(sock, msg)
          if (this.capturar) await dissecar(msg, this.dumpDir, (t) => this.log(t))
        } catch (e) {
          this.log(`Erro: ${limparCaminhos(e.message)}`, 'erro')
        }
      }
    })
  }

  // Vínculo novo: grava a marca. Vínculo antigo (feito na 1.1.0, sem sincronização): avisa uma vez por
  // conexão que vale desconectar e conectar de novo, senão o figsom pode parar de receber os comandos.
  async conferirVinculo() {
    const arq = path.join(this.authDir, MARCA_VINCULO)
    if (this.pareando) {
      this.pareando = false
      const marca = { sincronizacao: this.sincronizacao, vinculadoEm: new Date().toISOString() }
      await fs.writeFile(arq, JSON.stringify(marca, null, 2)).catch(() => {})
      return
    }
    try {
      await fs.access(arq)
    } catch {
      this.log('⚠️ Esta conexão foi feita numa versão antiga do figsom e pode parar de receber os seus comandos depois de algumas horas. Pra evitar, clique em Desconectar conta e conecte de novo pelo QR (só uma vez). No modo terminal: remova o figsom em "Aparelhos conectados" no celular, apague a pasta auth e rode de novo.', 'aviso')
    }
  }

  // Cada código de queda tem um tratamento (a decisão fica em decidirQueda, src/conexao.js)
  // sock: o socket que caiu (sem ele, a queda veio de um start que falhou antes de ter socket).
  // Depois de cada await, confere a geração: um start mais novo pode ter começado no meio.
  async aoFechar(lastDisconnect, geracao, sock) {
    if (sock && this.sock === sock) this.sock = null
    if (geracao !== this.geracao) return // queda de um start velho: o mais novo cuida da conexão
    const code = lastDisconnect?.error?.output?.statusCode
    const conectadoHaMs = this.conectadoEm ? Date.now() - this.conectadoEm : 0
    this.conectadoEm = null
    if (this.parando) {
      this.registro.registrar('parado')
      this.setStatus('parado')
      return
    }
    const d = decidirQueda(this.conexao, { codigo: code, conectadoHaMs })
    this.conexao = d.estado
    this.registro.registrar('queda', {
      codigo: code, motivo: lastDisconnect?.error?.message, acao: d.acao, espera: d.esperaMs != null ? `${d.esperaMs}ms` : '',
      tentativa: d.estado.tentativas || '', ...this.versaoAtual,
    })
    if (d.acao === 'deslogar') {
      // "desconectando" antes do await: nada de Reconectar agora enquanto a sessão é apagada
      this.parando = true
      this.setStatus('desconectando')
      this.log('A conta foi desconectada pelo celular. Conecte de novo pelo QR.', 'aviso')
      await this.apagarSessao()
      if (geracao !== this.geracao) return
      this.setStatus('deslogado')
    } else if (d.acao === 'parar' && code === 403) {
      // 403: não adianta insistir (conta bloqueada/banida ou aparelhos vinculados bloqueados)
      this.log('O WhatsApp recusou a conexão (403). Isso costuma indicar que a conta foi bloqueada ou que ela não pode usar aparelhos vinculados agora. Parei de tentar; confira o WhatsApp no celular.', 'erro')
      this.setStatus('parado')
    } else if (d.acao === 'parar' && code === 411) {
      // 411: o WhatsApp não aceita este aparelho vinculado; o próprio Baileys trata como fatal
      this.log('O WhatsApp não aceitou este aparelho vinculado (411). Parei de tentar. Confira o WhatsApp no celular; se o figsom não aparecer mais em "Aparelhos conectados", conecte de novo pelo QR.', 'erro')
      this.setStatus('parado')
    } else if (d.acao === 'parar') {
      // 440: a mesma sessão conectou em outro lugar; insistir faria um derrubar o outro sem parar
      this.log('Esta sessão foi aberta em outro lugar (outra janela do figsom, ou o modo terminal usando a mesma pasta). Parei por aqui pra um não ficar derrubando o outro.', 'erro')
      this.setStatus('parado')
    } else {
      this.setStatus('reconectando')
      if (d.trocarVersao) {
        this.versoes.marcarRecusada(this.versaoAtual?.versao)
        this.registro.registrar('versao-recusada', this.versaoAtual)
      }
      if (d.limparSinal) {
        // enquanto apaga, "Reconectar agora" fica recusado (não sobe socket com a pasta pela metade)
        this.limpandoSinal = true
        let n = 0
        try { n = await limparSessoesSinal(this.authDir) } finally { this.limpandoSinal = false }
        if (geracao !== this.geracao || this.parando) return
        this.registro.registrar('sinal-limpo', { detalhe: `${n} arquivos` })
        this.log('Limpei as sessões de criptografia guardadas pra destravar a conexão. A conta continua conectada (sem QR); o WhatsApp refaz essas sessões sozinho.', 'aviso')
      }
      if (d.avisar) {
        this.log(`A conexão já caiu ${d.estado.mesmoMotivo} vezes seguidas com o código ${code ?? '?'}: ${significado(code)}. Vou continuar tentando; se não voltar, clique em Reconectar agora.`, 'erro')
      }
      if (d.esperaMs === 0) this.log(`O WhatsApp pediu pra reiniciar a conexão (${code}). Reconectando...`)
      else this.log(`Conexão caiu (${code ?? '?'}), tentando de novo em ${Math.ceil(d.esperaMs / 1000)}s...`, 'aviso')
      this.agendarReconexao(d.esperaMs, geracao, { buscarVersao: d.trocarVersao })
    }
  }

  agendarReconexao(ms, geracao, opcoes) {
    this.cancelarReconexao()
    this.timerReconexao = setTimeout(() => {
      this.timerReconexao = null
      if (this.parando || geracao !== this.geracao) return
      this.start(opcoes)
    }, ms)
  }

  // Um start que falhou antes de ter socket. Sessão ilegível (creds.json corrompido sem .bak bom):
  // para e explica, sem apagar nada; quem decide é o usuário, desconectando. O resto (sem internet pra
  // buscar a versão, arquivo ocupado com EBUSY/EPERM...) conta como mais uma queda, com espera.
  falhaAoIniciar(e, geracao) {
    const texto = limparCaminhos(e?.message || e)
    if (geracao !== this.geracao || this.parando) return // um start mais novo (ou stop/logout) já assumiu
    if (e?.name === 'AuthFileCorruptError') {
      this.registro.registrar('sessao-ilegivel', { motivo: path.basename(e.path || '') || texto })
      this.log('Não consegui ler a sessão guardada neste computador: um arquivo dela está corrompido. Clique em Desconectar conta e conecte de novo pelo QR; depois, no celular, confira em "Aparelhos conectados" se sobrou um figsom antigo e remova.', 'erro')
      this.setStatus('sessao-ilegivel')
      return
    }
    this.log(`Não consegui iniciar a conexão: ${texto}`, 'erro')
    this.aoFechar({ error: { message: texto } }, geracao).catch(() => {})
  }

  // Lê o creds.json na hora (pequeno): tem conta vinculada? Ilegível conta como não.
  lerVinculado() {
    try {
      return !!JSON.parse(readFileSync(path.join(this.authDir, 'creds.json'), 'utf8'))?.me?.id
    } catch {
      return false
    }
  }

  // "Reconectar agora": derruba o socket e conecta de novo na hora, com a sessão guardada (sem QR).
  // Vale conectado (pra ver se a conexão volta a responder) e reconectando (pula a espera), sempre com
  // conta vinculada. Recusa enquanto desconecta (logout, 401) ou limpa as sessões de sinal.
  // motivo: 'usuario' (botão) ou 'suspensao' (o computador acordou). Devolve false se não se aplica.
  async reconectarAgora(motivo = 'usuario') {
    if (this.parando || this.limpandoSinal || !this.vinculado) return false
    if (!['conectado', 'reconectando', 'iniciando'].includes(this.status)) return false
    this.registro.registrar('reconectar-agora', { detalhe: motivo })
    this.log(motivo === 'suspensao'
      ? 'O computador voltou da suspensão: reconectando agora...'
      : '🔄 Reconectando agora, com a sessão guardada (sem QR)...')
    this.conexao = { ...this.conexao, tentativas: 0 } // a espera recomeça do começo
    await this.start({ buscarVersao: motivo === 'usuario' })
    return true
  }

  async stop(status = 'parado') {
    this.parando = true
    this.geracao++
    this.cancelarReconexao()
    this.encerrarSocket()
    this.registro.registrar(status)
    this.setStatus(status)
  }

  // Desliga a conexão mas MANTÉM a sessão (igual ao Ctrl+C do terminal ou a fechar o app):
  // pra voltar é só start(), sem QR. O figsom continua na lista de aparelhos conectados.
  async pausar() {
    await this.stop('pausado')
    this.log('⏸️  Pausado. O figsom parou de atender os comandos, mas a conta continua conectada: clique em Retomar pra voltar, sem QR.')
  }

  async temSessaoSalva() {
    try {
      const creds = JSON.parse(await fs.readFile(path.join(this.authDir, 'creds.json'), 'utf8'))
      return !!creds?.me?.id
    } catch {
      return false
    }
  }

  // Desconecta a conta (some de "Aparelhos conectados") e apaga a sessão local
  async logout() {
    // sessão ilegível: não dá pra saber se havia conta, então trata como vinculada (avisa pra conferir no celular)
    const ilegivel = this.status === 'sessao-ilegivel'
    this.parando = true
    this.geracao++
    this.cancelarReconexao()
    const sock = this.sock
    this.sock = null // a partir daqui, eventos desse socket são ignorados
    // antes do primeiro await: some o "Reconectar agora" e nada sobe um socket novo no meio
    this.setStatus('desconectando')
    // registrado = já tinha conta vinculada (pelo socket, ou pela sessão salva se estiver pausado)
    const registrado = ilegivel || !!sock?.authState?.creds?.me?.id || (await this.temSessaoSalva())
    let avisou = false
    if (sock && registrado) {
      try {
        await comPrazo(sock.logout(), ESPERA_LOGOUT_MS)
        avisou = true
      } catch {}
    }
    try { sock?.end(undefined) } catch {}
    await this.apagarSessao()
    this.registro.registrar('desconectado', { detalhe: avisou ? 'avisou o WhatsApp' : 'sem avisar o WhatsApp' })
    this.setStatus('deslogado')
    if (avisou || !registrado) {
      this.log('Conta desconectada e sessão apagada deste computador.', 'ok')
    } else {
      this.log('Apaguei a sessão deste computador, mas não consegui avisar o WhatsApp (sem conexão). No celular, abra "Aparelhos conectados" e remova o figsom se ele ainda aparecer lá.', 'aviso')
    }
  }

  async apagarSessao() {
    this.jidComigo = null
    this.vinculado = false
    try {
      await fs.rm(this.authDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    } catch (e) {
      this.log(`Não consegui apagar a pasta da sessão (${limparCaminhos(e.message)}). Apague ela à mão: ${limparCaminhos(this.authDir)}`, 'erro')
    }
  }

  // Mensagem sua, na conversa "Você", que o figsom não conseguiu decifrar: sem isso, o comando some calado.
  // O WhatsApp costuma reenviar sozinho; se não reenviar, a sessão de criptografia com o celular se perdeu.
  avisarSeIlegivel(sock, msg) {
    if (msg.messageStubType !== WAMessageStubType.CIPHERTEXT || !msg.key?.fromMe) return
    if (!this.ehConversaComigo(sock, msg.key.remoteJid)) return
    this.ilegiveis = (this.ilegiveis || 0) + 1
    this.log(`🔒 Chegou uma mensagem sua que o figsom não conseguiu abrir (${limparCaminhos(msg.messageStubParameters?.[0] || 'criptografia')}). O WhatsApp costuma reenviar sozinho em alguns segundos.`, 'aviso')
  }

  // ---------- quem sou eu ----------
  // A própria conta tem dois endereços: o número (PN, "55...@s.whatsapp.net") e o LID ("...@lid").
  // Compara número E servidor (o areJidsSameUser do Baileys compara só o número).
  idsProprios(sock) {
    const ids = [sock?.user?.id, sock?.user?.lid, sock?.authState?.creds?.me?.id, sock?.authState?.creds?.me?.lid]
    return new Set(ids.filter(Boolean).map(jidNormalizedUser).filter(Boolean))
  }

  ehConversaComigo(sock, jid) {
    return !!jid && this.idsProprios(sock).has(jidNormalizedUser(jid))
  }

  // Pra onde vai a figurinha criada pelo computador: a conversa "Você".
  // De preferência o mesmo endereço em que os comandos chegam (PN ou LID); senão, o número da conta,
  // sem o ":aparelho" ("5511...:12@s.whatsapp.net" → "5511...@s.whatsapp.net").
  destinoProprio(sock) {
    if (this.jidComigo && this.ehConversaComigo(sock, this.jidComigo)) return this.jidComigo
    const id = sock?.user?.id || sock?.authState?.creds?.me?.id
    const jid = id ? jidNormalizedUser(id) : ''
    return jid && this.ehConversaComigo(sock, jid) ? jid : null
  }

  // ---------- memes ----------
  // Acha os arquivos do meme "nome", sem diferenciar maiúsculas e aceitando a extensão ("Gato", "gato.mp4").
  // Só entra nome de arquivo: nada de pastas (nomeSeguro).
  async localizarMeme(nome) {
    if (!nomeSeguro(nome)) throw new ErroFigsom('nome', `Nome inválido: "${nome}". Use só o nome do arquivo que está na pasta de memes, sem pastas.`)
    const { base, ext } = separarExtensao(nome)
    const categoria = !ext ? null : AUDIO.includes(ext) ? 'audio' : ext === '.webp' ? 'webp' : IMAGEM.includes(ext) ? 'imagem' : 'video'
    const procurar = (tipo, lista) => {
      if (categoria === tipo) return acharArquivo(this.memesDir, base, [ext]) // a extensão digitada manda
      if (categoria && categoria !== 'audio' && tipo !== 'audio') return null // pediu um arquivo de imagem: ignora os outros
      return acharArquivo(this.memesDir, base, lista)
    }
    return {
      base,
      webp: await procurar('webp', ['.webp']),
      video: await procurar('video', VIDEO),
      imagem: await procurar('imagem', IMAGEM),
      audio: await procurar('audio', AUDIO),
    }
  }

  // Prepara um meme pro envio. Devolve { webp, ogg }: com ogg é figurinha com som; sem ogg, figurinha comum.
  //   semSom       força figurinha comum (!fig)
  //   figurinha    Buffer de uma figurinha recebida: ela é a imagem e o meme só empresta o som
  //   audioExterno caminho de um áudio recebido: ele é o som e o meme só empresta a imagem (o trecho vale pro áudio)
  async carregarMeme(nome, opcoes = {}, { semSom = false, figurinha, audioExterno } = {}) {
    const m = await this.localizarMeme(nome)
    const fonteAudio = m.audio || m.video
    if (figurinha) {
      if (!fonteAudio) throw new ErroFigsom('meme', `Não achei som pra "${nome}": preciso de um vídeo ou um áudio com esse nome na pasta de memes. Mande "!memes" pra ver a lista.`)
    } else if (!m.webp && !m.video && !m.imagem) {
      throw new ErroFigsom('meme', m.audio
        ? `"${nome}" tem só áudio na pasta de memes. Pra virar figurinha precisa de uma imagem, GIF ou vídeo com o mesmo nome.`
        : `Não achei "${nome}" na pasta de memes (imagem, GIF, vídeo ou .webp). Mande "!memes" pra ver a lista.`)
    }
    if (!semSom && (figurinha || audioExterno || m.audio)) this.exigirFormato()
    this.log('⚙️  Convertendo...')

    // som: vem do áudio recebido, do áudio da pasta ou do próprio vídeo. Sem nada disso, a figurinha é comum.
    let ogg = null
    if (!semSom) {
      if (audioExterno) ogg = await paraOgg(audioExterno, { inicio: opcoes.inicio, fim: opcoes.fim })
      else if (m.audio) ogg = await paraOgg(m.audio, opcoes)
      else if (m.video) {
        ogg = await oggOuNada(m.video, opcoes)
        if (!ogg && figurinha) throw new ErroFigsom('meme', `O vídeo "${nome}" não tem som. Ponha na pasta de memes um áudio com o mesmo nome.`)
      }
    }

    // imagem
    const visual = audioExterno ? { modo: opcoes.modo } : opcoes
    let webp
    if (figurinha) webp = figurinha
    else if (m.webp) webp = await fs.readFile(m.webp)
    else if (m.video) webp = ogg ? await paraWebp(m.video, visual) : await paraFigurinhaAnimada(m.video, visual)
    else webp = await paraFigurinhaParada(m.imagem, visual)
    return { webp, ogg: ogg || undefined }
  }

  // Memes que dá pra usar (imagem, GIF, vídeo ou figurinha pronta); áudio sozinho não vira figurinha
  async listarMemes() {
    const usaveis = (await listarBiblioteca(this.memesDir)).filter((i) => i.usavel)
    // "7-8" ou "ajustar" (postos à mão) seriam lidos como trecho ou opção: vão com a extensão, que a busca aceita
    const nomes = await Promise.all(usaveis.map(async ({ nome }) => {
      if (!nomeAmbiguo(nome)) return nome
      const m = await this.localizarMeme(nome)
      return path.basename(m.webp || m.video || m.imagem)
    }))
    return nomes.sort((a, b) => a.localeCompare(b, 'pt-BR'))
  }

  // Baixa a mídia direto pro disco (não pra memória), parando se passar do limite.
  // tipo: 'video' | 'image' | 'sticker' | 'audio' (os nomes do downloadContentFromMessage)
  async baixarMidia(midia, destino, tipo = 'video') {
    const nome = { video: 'vídeo', image: 'imagem', sticker: 'figurinha', audio: 'áudio' }[tipo] || 'arquivo'
    const tamanho = Number(midia.fileLength || 0)
    let total = 0
    const mb = (n) => Math.ceil(n / 1024 / 1024)
    const limite = LIMITE_MIDIA[tipo] ?? LIMITE_MIDIA.video
    const grande = () => new ErroFigsom('grande', `Esse ${nome} é grande demais (${mb(Math.max(tamanho, total))} MB). O limite é ${mb(limite)} MB.`)
    if (tamanho > limite) throw grande()
    const { width, height } = midia
    if (Number(width || 0) * Number(height || 0) > LIMITE_PIXELS) {
      throw new ErroFigsom('grande', `Esse ${nome} tem resolução grande demais (${width}x${height}). Mande uma versão menor.`)
    }
    const contador = new Transform({
      transform(parte, _enc, cb) {
        total += parte.length
        cb(total > limite ? grande() : null, parte)
      },
    })
    // o fetch do Baileys não aceita sinal de cancelamento: o prazo vale pra abrir a conexão e pra receber
    const sinal = AbortSignal.timeout(PRAZO_DOWNLOAD_MS)
    const venceu = new Promise((_, falhar) => sinal.addEventListener('abort', () => falhar(sinal.reason), { once: true }))
    try {
      const origem = await Promise.race([downloadContentFromMessage(midia, tipo), venceu])
      await pipeline(origem, contador, createWriteStream(destino), { signal: sinal })
    } catch (e) {
      if (sinal.aborted) throw new ErroFigsom('tempo', 'O download demorou demais e foi cancelado. Tente de novo.')
      throw e
    }
  }

  // ---------- baixar de links (X, TikTok e YouTube) ----------
  mudarBaixador(situacao) {
    this.baixador = this.baixarLinks ? situacao : { estado: 'desligado', versao: situacao.versao }
    this.emit('baixador', this.baixador)
  }

  // Liga/desliga a chave "Baixar de links". Ligar baixa o componente (yt-dlp) se ainda não tiver.
  async definirBaixarLinks(ligado) {
    this.baixarLinks = !!ligado
    if (!this.baixarLinks) return this.mudarBaixador({ estado: 'desligado' })
    return this.prepararBaixador()
  }

  // Na abertura: se já está instalado, só confere o arquivo (sem internet); senão, baixa
  async conferirBaixador() {
    if (!this.baixarLinks) return this.mudarBaixador({ estado: 'desligado' })
    const { instalado, estado } = await this.componente.situacao()
    if (instalado) return this.mudarBaixador({ estado: 'pronto', versao: estado.versao })
    return this.prepararBaixador()
  }

  async prepararBaixador() {
    try {
      await this.componente.garantir()
    } catch (e) {
      this.log(`✖ ${this.mensagemDeErro(e)}`, 'erro')
    }
  }

  // Baixa só o trecho necessário pra dentro de dir. Devolve { arquivo, info }
  async baixarDoLink(link, { inicio, fim } = {}, dir, maxSeg) {
    const { url, site } = validarLink(link) // antes da chave: link que não vale é recusado mesmo com ela desligada
    if (!this.baixarLinks) throw new ErroFigsom('baixador-desligado', `Baixar de links está desligado. ${this.dicaBaixador}`)
    const ffmpeg = acharNoPath(this.ffmpeg)
    if (!ffmpeg) throw new ErroFigsom('ffmpeg-ausente', 'ffmpeg não encontrado.')
    const { exe, impersonar } = await this.componente.garantir()
    const qjs = site === 'youtube' ? await this.componente.quickjs.garantir() : undefined
    this.log(`⬇️  Baixando do ${NOME_SITE[site]}...`)
    return baixarComYtDlp({
      exe, qjs, ffmpeg, url, site, inicio, fim, maxSeg, impersonar,
      pasta: path.join(dir, 'baixado'),
      timeout: maxSeg > LIMITE_SEG ? 240_000 : 150_000,
    })
  }

  // Baixa o vídeo do link e converte: figurinha com som se ele tiver som, comum se não tiver (ou com semSom)
  async criarDoLink(link, opcoes = {}, { semSom = false } = {}) {
    let webp, ogg
    await comPastaTemp(async (dir) => {
      const { arquivo } = await this.baixarDoLink(link, opcoes, dir, LIMITE_SEG)
      this.log('⚙️  Convertendo...')
      const conv = { modo: opcoes.modo } // o trecho já foi aplicado no download
      try {
        ogg = semSom ? null : await oggOuNada(arquivo, conv) // "GIF" do X é um vídeo sem áudio: vira figurinha comum
        webp = ogg ? await paraWebp(arquivo, conv) : await paraFigurinhaAnimada(arquivo, conv)
      } catch (e) {
        if (e.codigo === 'vazio' && opcoes.fim != null) {
          throw new ErroFigsom('vazio', `Não sobrou nada no trecho ${opcoes.inicio || 0}-${opcoes.fim}s. Ele passa do fim do vídeo?`)
        }
        throw e
      }
    })
    return { webp, ogg: ogg || undefined }
  }

  // Baixa (até 60 s) pra pasta de memes. Nome: o pedido, ou o título do post; nunca sobrescreve.
  // Devolve { nome, pedido, semAudio }
  async salvarDeLink(link, nome, opcoes = {}) {
    const pedido = nome ? higienizarNome(nome) : null
    return comPastaTemp(async (dir) => {
      const { arquivo, info } = await this.baixarDoLink(link, opcoes, dir, LIMITE_SALVAR_SEG)
      const ext = path.extname(arquivo).toLowerCase()
      if (!VIDEO.includes(ext)) throw new ErroFigsom('formato', `O vídeo veio num formato que a pasta de memes não usa (${ext}).`)
      const { audio } = await inspecionar(arquivo).catch(() => ({ audio: true }))
      await fs.mkdir(this.memesDir, { recursive: true })
      const base = pedido || nomeDoTitulo(info)
      for (let tentativa = 0; tentativa < 5; tentativa++) {
        const final = await nomeLivre(this.memesDir, base)
        try {
          // COPYFILE_EXCL: se aparecer um arquivo com esse nome no meio do caminho, não sobrescreve
          await fs.copyFile(arquivo, path.join(this.memesDir, final + ext), fsConst.COPYFILE_EXCL)
        } catch (e) {
          if (e.code === 'EEXIST') continue
          throw e
        }
        this.log(`💾 Salvo na pasta de memes como "${final}".`, 'ok')
        this.emit('memes')
        return { nome: final, pedido: base, semAudio: !audio }
      }
      throw new ErroFigsom('nome', 'Não consegui achar um nome livre na pasta de memes.')
    })
  }

  // ---------- envio ----------
  lembrarEnviada(id, mensagem) {
    const agora = Date.now()
    for (const [k, v] of this.enviadas) if (agora - v.quando > GUARDAR_ENVIADAS_MS || this.enviadas.size > 50) this.enviadas.delete(k)
    this.enviadas.set(id, { mensagem, quando: agora })
  }

  exigirFormato() {
    if (this.problemaFormato) throw new ErroFigsom('formato', `Envio da figurinha com som desligado: ${this.problemaFormato}. Atualize o figsom.`)
  }

  // Com ogg: figurinha com som. Sem ogg: figurinha comum.
  async enviarParaMim(sock, jid, webp, ogg) {
    if (!ogg) {
      this.log('⬆️  Enviando...')
      const r = await enviarFigurinha(sock, jid, webp)
      if (r.messageId && r.mensagem) this.lembrarEnviada(r.messageId, r.mensagem)
      this.log(`✅ Figurinha ${r.animada ? 'animada' : 'parada'} enviada (sem som)! (${r.kb} KB) Toque nela e salve nas figurinhas.`, 'ok')
      return
    }
    this.exigirFormato()
    this.log('⬆️  Enviando...')
    const r = await enviarFigSom(sock, jid, webp, ogg, this.logger)
    this.lembrarEnviada(r.messageId, r.mensagem)
    this.log(`✅ Figurinha com som enviada! (${r.kb} KB, ${r.seconds}s) Toque nela e salve nas figurinhas.`, 'ok')
  }

  // Fila simples: os pedidos (do WhatsApp e do botão do computador) rodam um por vez.
  // Vários "!criar <link>" seguidos disparariam vários ffmpeg e yt-dlp juntos e travariam um PC fraco.
  async naFila(tarefa) {
    this.naFilaN ??= 0 // (criados aqui pra não mexer no construtor)
    if (this.naFilaN >= MAX_NA_FILA) throw new ErroFigsom('fila', `A fila está cheia (${MAX_NA_FILA} pedidos). Espere um pouco e mande de novo.`)
    const anterior = this.fila ?? Promise.resolve()
    let liberar
    this.fila = new Promise((r) => { liberar = r })
    if (this.naFilaN > 0) this.log(`⏳ Na fila: ${this.naFilaN} pedido(s) na frente.`)
    this.naFilaN++
    let relogio
    try {
      await anterior
      // o prazo começa quando chega a vez; vencido, a fila anda (a tarefa antiga fica por conta própria)
      const prazo = new Promise((_, falhar) => {
        relogio = setTimeout(() => falhar(new ErroFigsom('tempo', 'Esse pedido demorou demais e a fila andou sem ele. Se a figurinha não chegar, mande de novo.')), this.prazoTarefaMs ?? PRAZO_TAREFA_MS)
      })
      return await Promise.race([tarefa(), prazo])
    } finally {
      clearTimeout(relogio)
      this.naFilaN--
      liberar()
    }
  }

  // Pedido vindo do WhatsApp: roda na fila, com o socket de agora (o do comando pode ter caído na espera).
  // Devolve true/false (deu certo ou não), ou null se a conexão caiu antes da vez dele.
  async pedirNaFila(sock, jid, tarefa) {
    try {
      return await this.naFila(() => {
        if (this.status !== 'conectado' || !this.sock) {
          this.log('✖ A conexão caiu antes da vez desse pedido. Mande de novo quando o WhatsApp voltar.', 'erro')
          return null
        }
        return tarefa(this.sock)
      })
    } catch (e) {
      const texto = this.mensagemDeErro(e) // fila cheia ou prazo vencido
      this.log(`✖ ${texto}`, 'erro')
      await this.responder(this.sock || sock, jid, `⚠️ ${texto}`)
      return false
    }
  }

  // Botão "Criar e enviar" do app: meme da pasta → figurinha na conversa "Você"
  // (com som se o meme tiver som, comum se não tiver)
  async enviarDoPC(nome, opcoes = {}) {
    const conectado = () => {
      if (this.status !== 'conectado' || !this.sock) throw new ErroFigsom('desconectado', 'Conecte o WhatsApp antes de enviar.')
      return this.sock
    }
    if (!this.destinoProprio(conectado())) throw new ErroFigsom('destino', 'Não consegui achar a conversa com você mesmo. Mande qualquer mensagem nela e tente de novo.')
    return this.naFila(async () => {
      this.log(`🎬 Pedido do computador: ${this.descrever(nome, opcoes)}`)
      try {
        conectado() // a conexão pode ter caído enquanto o pedido esperava
        const { webp, ogg } = await this.carregarMeme(nome, opcoes)
        const sock = conectado()
        await this.enviarParaMim(sock, this.destinoProprio(sock), webp, ogg)
      } catch (e) {
        this.log(`✖ ${this.mensagemDeErro(e)}`, 'erro')
        throw e
      }
    })
  }

  mensagemDeErro(e) {
    if (e?.codigo === 'ffmpeg-ausente') return `ffmpeg não encontrado. ${this.dicaFfmpeg}`
    if (e instanceof ErroFigsom) return e.message
    const texto = String(e?.message || e)
    if (/Failed to fetch stream/i.test(texto) || [403, 404, 410].includes(e?.output?.statusCode)) {
      return 'Não consegui baixar o vídeo. Se ele for antigo, mande de novo e responda com "!criar".'
    }
    return limparCaminhos(texto)
  }

  // ---------- comandos ----------
  async responder(sock, jid, texto) {
    try {
      await sock.sendMessage(jid, { text: texto })
    } catch (e) {
      this.log(`Não consegui responder na conversa (${limparCaminhos(e.message)}).`, 'aviso')
    }
  }

  descreverLink(link) {
    try {
      return `link do ${NOME_SITE[validarLink(link).site]}`
    } catch {
      return 'link'
    }
  }

  descrever(origem, { modo, inicio, fim } = {}) {
    const trecho = fim != null ? `${inicio || 0}-${fim}s` : inicio > 0 ? `a partir de ${inicio}s` : ''
    return [origem, modo === 'ajustar' ? 'ajustar' : '', trecho].filter(Boolean).join(', ')
  }

  async tratarComando(sock, msg) {
    if (!msg.key.fromMe || this.jaVistos.has(msg.key.id)) return
    const jid = msg.key.remoteJid
    const comigo = this.ehConversaComigo(sock, jid)
    if (this.soConversaComigo && !comigo) return
    if (comigo) this.jidComigo = jidNormalizedUser(jid)
    // Com "mensagens temporárias" ligadas, o WhatsApp entrega o texto embrulhado (ephemeralMessage)
    const m = normalizeMessageContent(msg.message)
    const cmd = interpretarComando(m?.conversation || m?.extendedTextMessage?.text || '')
    if (!cmd) return
    this.jaVistos.add(msg.key.id)
    if (this.jaVistos.size > 500) this.jaVistos.delete(this.jaVistos.values().next().value)

    if (cmd.comando === 'ajuda') {
      await this.responder(sock, jid, textoAjuda({ links: this.baixarLinks, dicaLinks: this.dicaBaixador }))
      this.log('📋 Lista de comandos enviada.')
      return this.reagir(sock, msg, '✅')
    }
    if (cmd.comando === 'memes') {
      try {
        const nomes = await this.listarMemes()
        await this.responder(sock, jid, nomes.length
          ? `🔊 memes:\n${nomes.join('\n')}\n\nPra usar: !criar nome`
          : 'A pasta de memes está vazia. Ponha imagens, GIFs ou vídeos nela, ou guarde um com "!salvar <link> nome".')
        this.log(`📋 Lista de memes enviada (${nomes.length}).`)
        return this.reagir(sock, msg, '✅')
      } catch (e) {
        const texto = this.mensagemDeErro(e)
        this.log(`✖ ${texto}`, 'erro')
        await this.responder(sock, jid, `⚠️ ${texto}`)
        return this.reagir(sock, msg, '❌')
      }
    }
    // ⏳ enquanto trabalha (ou espera na fila); depois ✅ ou ❌ na própria mensagem do comando
    await this.reagir(sock, msg, '⏳')
    const salvar = cmd.comando === 'salvar'
    const ok = await this.pedirNaFila(sock, jid, (atual) => (salvar ? this.atenderSalvar(atual, jid, cmd) : this.atenderCriar(atual, msg, jid, cmd)))
    if (ok === null) return
    const atual = this.sock || sock
    if (ok && !salvar && (await this.apagarPedidoSePreciso(atual, msg))) return
    return this.reagir(atual, msg, ok ? '✅' : '❌')
  }

  // Reage à mensagem do comando (aparece na conversa "Você", em todos os aparelhos)
  async reagir(sock, msg, emoji) {
    try {
      await sock.sendMessage(msg.key.remoteJid, { react: { text: emoji, key: msg.key } })
    } catch (e) {
      this.log(`Não consegui reagir à mensagem (${limparCaminhos(e.message)}).`, 'aviso')
    }
  }

  async atenderSalvar(sock, jid, cmd) {
    this.log(`🎬 Pedido recebido: !salvar (${cmd.link ? this.descreverLink(cmd.link) : 'sem link'})`)
    try {
      if (cmd.erro) throw new ErroFigsom('uso', cmd.erro)
      const r = await this.salvarDeLink(cmd.link, cmd.nome, cmd.opcoes)
      const linhas = [`✅ Salvei na pasta de memes como *${r.nome}*.`]
      if (r.nome !== r.pedido) linhas.push(`(já tinha um "${r.pedido}", então usei outro nome)`)
      linhas.push(`Pra virar figurinha: !criar ${r.nome}`)
      if (r.semAudio) linhas.push(`ℹ️ Esse vídeo não tem som: o !criar faz figurinha comum com ele. Pra figurinha com som, ponha na pasta de memes um áudio com o mesmo nome (ex.: ${r.nome}.mp3).`)
      await this.responder(sock, jid, linhas.join('\n'))
      return true
    } catch (e) {
      const texto = this.mensagemDeErro(e)
      this.log(`✖ ${texto}`, 'erro')
      await this.responder(sock, jid, `⚠️ ${texto}`)
      return false
    }
  }

  // !criar e !fig. Decide pelo conteúdo: vídeo com som vira figurinha com som; imagem, GIF e vídeo sem som
  // viram figurinha comum (!fig força a comum, mesmo com som).
  async atenderCriar(sock, msg, jid, cmd) {
    const opcoes = cmd.opcoes || {}
    const semSom = !!cmd.semSom
    // O que foi respondido (normalizado: a mensagem citada também pode vir embrulhada)
    const respondida = normalizeMessageContent(msg.message)?.extendedTextMessage?.contextInfo?.quotedMessage
    const citada = normalizeMessageContent(respondida)
    const videoCitado = citada?.videoMessage || citada?.ptvMessage
    const imagemCitada = citada?.imageMessage
    const figurinhaCitada = citada?.stickerMessage
    const audioCitado = citada?.audioMessage
    const haMidiaCitada = !!(videoCitado || imagemCitada || figurinhaCitada || audioCitado)
    // respondeu algo que não é mídia nem texto: figurinha com som, por exemplo, não chega como figurinha
    const citadaIlegivel = !!respondida && !haMidiaCitada && !citada?.conversation && !citada?.extendedTextMessage
    // De onde vem: link no comando > nome > mídia respondida > link na mensagem respondida
    const linkCitado = !cmd.link && !cmd.nome && !haMidiaCitada
      ? acharLink(citada?.conversation || citada?.extendedTextMessage?.text || citada?.extendedTextMessage?.matchedText)
      : undefined
    const link = cmd.link || linkCitado
    const origem = cmd.link ? this.descreverLink(cmd.link)
      : cmd.nome ? (semSom ? cmd.nome : figurinhaCitada ? `${cmd.nome} + figurinha respondida` : audioCitado ? `${cmd.nome} + áudio respondido` : cmd.nome)
        : linkCitado ? `${this.descreverLink(linkCitado)} respondido`
          : videoCitado ? 'vídeo respondido'
            : imagemCitada ? 'imagem respondida'
              : figurinhaCitada ? 'figurinha respondida'
                : audioCitado ? 'áudio respondido'
                  : 'nada respondido'
    this.log(`🎬 Pedido recebido: !${cmd.palavra} (${this.descrever(origem, opcoes)})`)
    if (cmd.ignorado) this.log(`Ignorei "${cmd.ignorado}": o !${cmd.palavra} com link não usa nome. Pra guardar com nome, use !salvar <link> nome.`, 'aviso')
    try {
      if (cmd.erro) throw new ErroFigsom('uso', cmd.erro)
      let webp, ogg
      if (cmd.nome && !semSom && citadaIlegivel) {
        throw new ErroFigsom('uso', `Não consigo usar o que você respondeu (figurinha com som, por exemplo, não chega como figurinha). Pra usar só o meme, mande "!${cmd.palavra} ${cmd.nome}" sem responder nada.`)
      }
      if (cmd.nome && !semSom && (figurinhaCitada || audioCitado)) this.exigirFormato() // só pode sair com som
      if (link && !cmd.nome) {
        ;({ webp, ogg } = await this.criarDoLink(link, opcoes, { semSom }))
      } else if (cmd.nome && !semSom && figurinhaCitada) {
        // figurinha recebida + som do meme
        const { isLottie, mimetype } = figurinhaCitada
        if (isLottie || (mimetype && mimetype !== 'image/webp')) {
          throw new ErroFigsom('formato', 'Essa figurinha é de um tipo que o figsom não consegue usar (só WebP). Tente com outra.')
        }
        await comPastaTemp(async (dir) => {
          const arq = path.join(dir, 'figurinha.webp')
          this.log('⬇️  Baixando a figurinha...')
          await this.baixarMidia(figurinhaCitada, arq, 'sticker')
          const figurinha = await fs.readFile(arq)
          if (!ehWebp(figurinha) || figurinha.length > LIMITE_WEBP) {
            throw new ErroFigsom('formato', 'Não consegui usar essa figurinha: o arquivo não é um WebP válido ou passa de 1 MB.')
          }
          ;({ webp, ogg } = await this.carregarMeme(cmd.nome, opcoes, { figurinha }))
        })
      } else if (cmd.nome && !semSom && audioCitado) {
        // áudio recebido + imagem do meme
        await comPastaTemp(async (dir) => {
          const arq = path.join(dir, 'audio.bin') // o ffmpeg reconhece pelo conteúdo
          this.log('⬇️  Baixando o áudio...')
          await this.baixarMidia(audioCitado, arq, 'audio')
          ;({ webp, ogg } = await this.carregarMeme(cmd.nome, opcoes, { audioExterno: arq }))
        })
      } else if (cmd.nome) {
        ;({ webp, ogg } = await this.carregarMeme(cmd.nome, opcoes, { semSom }))
      } else if (videoCitado) {
        await comPastaTemp(async (dir) => {
          const tmp = path.join(dir, 'video.mp4')
          this.log('⬇️  Baixando o vídeo...')
          await this.baixarMidia(videoCitado, tmp, 'video')
          this.log('⚙️  Convertendo...')
          // vídeos do WhatsApp são sempre MP4/MOV: força o formato em vez de deixar o ffmpeg adivinhar
          const conv = { ...opcoes, formato: 'mov' }
          // GIF do WhatsApp chega como vídeo marcado "gifPlayback": sem som
          ogg = semSom || videoCitado.gifPlayback ? null : await oggOuNada(tmp, conv)
          webp = ogg ? await paraWebp(tmp, conv) : await paraFigurinhaAnimada(tmp, conv)
        })
      } else if (imagemCitada) {
        await comPastaTemp(async (dir) => {
          const tmp = path.join(dir, 'imagem')
          this.log('⬇️  Baixando a imagem...')
          await this.baixarMidia(imagemCitada, tmp, 'image')
          this.log('⚙️  Convertendo...')
          webp = await paraFigurinhaParada(tmp, opcoes)
        })
      } else if (figurinhaCitada) {
        throw new ErroFigsom('uso', 'Pra pôr som numa figurinha, responda ela com "!criar nome" (o nome de um meme da pasta; "!memes" mostra a lista).')
      } else if (audioCitado) {
        throw new ErroFigsom('uso', 'Pra usar esse áudio, responda ele com "!criar nome" (o nome de um meme da pasta, com a imagem ou o vídeo; "!memes" mostra a lista).')
      } else if (citadaIlegivel) {
        throw new ErroFigsom('uso', 'Não consigo usar o que você respondeu. Responda uma imagem, GIF ou vídeo (ou uma mensagem com link do X, TikTok ou YouTube).')
      } else {
        throw new ErroFigsom('uso', 'Responda uma imagem, GIF ou vídeo (ou uma mensagem com link do X, TikTok ou YouTube) com "!criar", ou use "!criar <link>" ou "!criar nome".')
      }
      await this.enviarParaMim(sock, jid, webp, ogg || undefined)
      return true
    } catch (e) {
      const texto = this.mensagemDeErro(e)
      this.log(`✖ ${texto}`, 'erro')
      // quem pede pelo celular não olha a Atividade no computador: o motivo vai na conversa também
      await this.responder(sock, jid, `⚠️ ${texto}`)
      return false
    }
  }

  // Apagar o comando é opcional (desligado por padrão): a reação ✅ já confirma
  async apagarPedidoSePreciso(sock, msg) {
    if (!this.apagarPedido) return false
    try {
      await sock.sendMessage(msg.key.remoteJid, { delete: msg.key })
      return true
    } catch (e) {
      this.log(`A figurinha foi enviada, mas não consegui apagar o comando (${limparCaminhos(e.message)}).`, 'aviso')
      return false
    }
  }
}
