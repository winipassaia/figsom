// enviar.js — monta e envia figurinhas com som no formato descoberto:
//   Message.134 (FutureProofMessage) → .1 Message → .26 stickerMessage → .26 AudioMessage

import { proto, prepareWAMessageMedia, generateMessageIDV2 } from 'baileys'
import { randomBytes } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { decodeRaw, extrairFigSom } from './raw.js'
import { validarOggOpus } from './ogg.js'

const run = promisify(execFile)
let FFMPEG = 'ffmpeg'
export function definirFfmpeg(caminho) {
  if (caminho) FFMPEG = caminho
}
export const SOM = Symbol('figSom')
export const LIMITE_SEG = 10 // maior duração vista nas figurinhas oficiais
export const LIMITE_WEBP = 1_000_000 // as oficiais chegaram a ~950 KB
export const PRAZO_UPLOAD_MS = 120_000 // um envio travado não pode prender a fila
const LIMITE_TEMPO_MS = 120_000 // uma conversão nunca deveria passar disso

// Erro com mensagem já pronta pra mostrar ao usuário (sem caminhos nem saída crua do ffmpeg)
export class ErroFigsom extends Error {
  constructor(codigo, mensagem) {
    super(mensagem)
    this.codigo = codigo
  }
}

// Tira caminhos do computador de mensagens de erro (elas vão pra conversa no WhatsApp): a pasta do
// usuário vira "~" e qualquer outro caminho absoluto (D:\..., \\servidor\..., /mnt/...) fica só com o
// nome do arquivo.
export function limparCaminhos(texto) {
  return String(texto ?? '')
    .replace(/[A-Za-z]:[\\/]+Users[\\/]+[^\\/\n"':]+(?=[\\/])/gi, '~') // nome de usuário com espaço
    .replace(/[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s"']+/gi, '~')
    .replace(/\/(?:home|Users)\/[^/\s"']+/g, '~')
    .replace(/(?<![A-Za-z])[A-Za-z]:[\\/]+(?:[^\\/\n"'<>|:*?]+[\\/]+)*/g, '')
    .replace(/(^|[\s"'(=])\\\\(?:[^\\/\n"'<>|:*?]+[\\/]+)+/g, '$1')
    .replace(/(^|[\s"'(=])\/(?:[^/\n"'<>|:*?]+\/)+/g, '$1')
}

// ---------- gancho no encode: escreve o campo 134 que o Baileys não conhece ----------
function writer() {
  return proto.Message.FutureProofMessage.encode({}) // writer vazio
}

export function montarCampo134({ sticker, audio }) {
  const audioBytes = proto.Message.AudioMessage.encode(audio).finish()
  const stickerBytes = proto.Message.StickerMessage.encode(sticker).uint32((26 << 3) | 2).bytes(audioBytes).finish()
  const interna = writer().uint32((26 << 3) | 2).bytes(stickerBytes).finish() // Message{ stickerMessage }
  return writer().uint32((1 << 3) | 2).bytes(interna).finish() // FutureProofMessage{ message }
}

let ganchoInstalado = false
export function instalarGanchoEncode() {
  if (ganchoInstalado) return // instalar duas vezes escreveria o campo 134 em dobro
  ganchoInstalado = true
  const original = proto.Message.encode
  proto.Message.encode = function (m, w) {
    const out = original.call(this, m, w)
    if (m && m[SOM]) out.uint32((134 << 3) | 2).bytes(montarCampo134(m[SOM]))
    return out
  }
}

// O stickerMessage fica no PROTÓTIPO: o Baileys enxerga (marca a mensagem como mídia/sticker),
// mas o encode ignora (só codifica propriedades próprias) → não sai duplicado no topo.
// Atenção: qualquer cópia do objeto (fromObject, JSON, {...msg}) perde o formato. Por isso o
// cache de reenvio (getMessage, no bot.js) guarda e devolve o PRÓPRIO objeto.
export function montarMensagem(sticker, audio) {
  const msg = Object.create({ stickerMessage: sticker })
  msg.messageContextInfo = { messageSecret: randomBytes(32) }
  msg[SOM] = { sticker, audio }
  return msg
}

// Autoteste: confere se, com esta versão do Baileys, o gancho ainda gera o formato certo
// (no topo e dentro do deviceSentMessage que vai pros seus outros aparelhos).
// Devolve null se estiver tudo certo, ou o motivo do problema.
export function conferirFormato() {
  try {
    const sticker = { url: 'https://x', mimetype: 'image/webp', mediaKey: Buffer.alloc(32, 1), isAnimated: true }
    const audio = { url: 'https://y', mimetype: 'audio/ogg; codecs=opus', seconds: 1, mediaKey: Buffer.alloc(32, 2) }
    const msg = montarMensagem(sticker, audio)
    if (!msg.stickerMessage) return 'o stickerMessage não está visível no objeto'
    const topo = Buffer.from(proto.Message.encode(msg).finish())
    const campos = (decodeRaw(topo) || []).map((c) => c.num)
    if (!campos.includes(134)) return 'o campo 134 não foi escrito (o gancho no encode não pegou)'
    if (campos.includes(26)) return 'o stickerMessage saiu duplicado no topo da mensagem'
    if (!extrairFigSom(topo)?.audio) return 'o áudio não está dentro da figurinha'
    const dsm = Buffer.from(proto.Message.encode({ deviceSentMessage: { destinationJid: '0@s.whatsapp.net', message: msg } }).finish())
    if (!extrairFigSom(dsm)?.audio) return 'o formato some dentro do deviceSentMessage'
    return null
  } catch (e) {
    return e.message
  }
}

// ---------- mídia ----------
// Segundos de áudio de um OGG/Opus (0 se não tiver nenhum pacote de áudio)
export function segundosOgg(buf) {
  // última página Ogg → granule position; OpusHead → pre-skip; Opus usa clock de 48 kHz
  const head = buf.indexOf('OpusHead')
  const preSkip = head >= 0 && head + 12 <= buf.length ? buf.readUInt16LE(head + 10) : 0
  const ultima = buf.lastIndexOf('OggS')
  if (ultima < 0 || ultima + 14 > buf.length) return 0
  const granule = Number(buf.readBigUInt64LE(ultima + 6))
  return Math.max(0, (granule - preSkip) / 48000)
}

export function duracaoOgg(buf) {
  return Math.max(1, Math.round(segundosOgg(buf)))
}

export const ehWebp = (buf) => buf.length > 64 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP'

// Lê a lista de blocos (e não procura o texto "ANIM" no arquivo: ele pode aparecer no meio dos dados)
export function webpInfo(buf) {
  const blocos = lerBlocos(buf) ?? []
  const vp8x = blocos.find((b) => b.tipo === 'VP8X' && b.dados.length >= 10)?.dados
  return {
    animada: !!(vp8x && vp8x[0] & 0x02) || blocos.some((b) => b.tipo === 'ANMF'),
    w: vp8x ? 1 + vp8x.readUIntLE(4, 3) : 512,
    h: vp8x ? 1 + vp8x.readUIntLE(7, 3) : 512,
  }
}

// O ffmpeg grava cada quadro do WebP animado como "misturar com o anterior": numa figurinha com
// transparência (GIF, "ajustar") o quadro anterior aparece por trás. Marca "não misturar" (bit 0x02)
// nos quadros que ocupam a tela inteira.
export function semMistura(webp) {
  if (!ehWebp(webp)) return webp
  const copia = Buffer.from(webp)
  const blocos = lerBlocos(copia)
  const tela = blocos?.find((b) => b.tipo === 'VP8X')?.dados
  if (!tela) return webp
  for (const { tipo, dados } of blocos) {
    if (tipo !== 'ANMF' || dados.length < 16) continue
    const inteiro = dados.readUIntLE(0, 3) === 0 && dados.readUIntLE(3, 3) === 0 &&
      dados.readUIntLE(6, 3) === tela.readUIntLE(4, 3) && dados.readUIntLE(9, 3) === tela.readUIntLE(7, 3)
    if (inteiro) dados[15] |= 0x02
  }
  return copia
}

// Pasta temporária própria (nome imprevisível), sempre apagada no fim
export async function comPastaTemp(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'figsom-'))
  try {
    return await fn(dir)
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
  }
}

// ffmpeg em andamento: o app encerra todos ao sair (um deles vivo trava o instalador da atualização)
const emAndamento = new Set()
let encerrando = false
export function encerrarFfmpeg() {
  encerrando = true // ninguém começa outro enquanto o app fecha
  for (const filho of emAndamento) filho.kill('SIGKILL')
}
export function liberarFfmpeg() {
  encerrando = false
}

export async function ffmpeg(args) {
  if (encerrando) throw new ErroFigsom('ffmpeg', 'O figsom está fechando.')
  try {
    const execucao = run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
      maxBuffer: 1 << 26,
      windowsHide: true,
      timeout: LIMITE_TEMPO_MS,
      killSignal: 'SIGKILL',
    })
    emAndamento.add(execucao.child)
    try {
      await execucao
    } finally {
      emAndamento.delete(execucao.child)
    }
  } catch (e) {
    if (e.code === 'ENOENT') throw new ErroFigsom('ffmpeg-ausente', 'ffmpeg não encontrado.')
    if (e.killed) throw new ErroFigsom('ffmpeg-tempo', 'A conversão demorou demais e foi cancelada.')
    const stderr = String(e.stderr || '')
    if (/does not contain any stream|matches no streams/i.test(stderr)) throw new ErroFigsom('sem-stream', 'arquivo sem a faixa necessária')
    const linhas = stderr.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    const motivo = linhas.find((l) => /invalid|error|could not|no such|failed|unsupported/i.test(l)) || linhas.at(-1) || `código ${e.code}`
    throw new ErroFigsom('ffmpeg', `O ffmpeg não conseguiu converter: ${limparCaminhos(motivo)}`)
  }
}

// Entrada pro ffmpeg: só arquivos locais (nada de http, playlists apontando pra fora etc.)
// e, quando informado, o formato forçado (ex.: 'mov' pros vídeos baixados do WhatsApp).
export function argsEntrada(entrada, formato) {
  return ['-protocol_whitelist', 'file', ...(formato ? ['-f', formato] : []), '-i', entrada]
}

// Trecho do vídeo: { inicio, fim } em segundos (opcional). Sempre limitado a LIMITE_SEG.
export function argsTrecho({ inicio, fim } = {}) {
  const ini = inicio > 0 ? inicio : 0
  if (fim != null && !(fim > ini)) {
    throw new ErroFigsom('trecho', `Trecho inválido: o fim (${fim}s) precisa vir depois do início (${ini}s). Exemplo: !criar 2-6`)
  }
  const args = []
  if (ini > 0) args.push('-ss', String(ini))
  args.push('-t', String(fim != null ? Math.min(fim - ini, LIMITE_SEG) : LIMITE_SEG))
  return args
}

const FILTRO = {
  // padrão: preenche o quadrado e corta as sobras (centro do vídeo)
  cortar: 'fps=15,scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=rgba',
  // "ajustar": vídeo inteiro dentro do quadrado, sobras transparentes
  ajustar: 'fps=15,scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
}

export const foraDoVideo = ({ inicio, fim } = {}, oque) =>
  fim != null
    ? `Não sobrou nada no trecho ${inicio || 0}-${fim}s. Ele passa do fim do vídeo?`
    : `Não consegui gerar ${oque} a partir desse arquivo.`

export async function paraWebp(entrada, { modo = 'cortar', formato, limite = LIMITE_WEBP, ...trecho } = {}) {
  const argsT = argsTrecho(trecho)
  return comPastaTemp(async (dir) => {
    const saida = path.join(dir, 'fig.webp')
    let buf
    for (const q of [70, 50, 35, 20]) {
      try {
        await ffmpeg([
          ...argsT, ...argsEntrada(entrada, formato), '-an',
          '-vf', FILTRO[modo] || FILTRO.cortar,
          '-c:v', 'libwebp', '-lossless', '0', '-q:v', String(q), '-loop', '0', '-preset', 'picture',
          saida,
        ])
      } catch (e) {
        if (e.codigo === 'sem-stream') throw new ErroFigsom('sem-video', 'Esse arquivo não tem imagem de vídeo.')
        throw e
      }
      buf = await fs.readFile(saida).catch(() => Buffer.alloc(0))
      if (!ehWebp(buf)) throw new ErroFigsom('vazio', foraDoVideo(trecho, 'a figurinha'))
      if (buf.length <= limite) return semMistura(buf)
    }
    // nem na menor qualidade coube: melhor avisar do que mandar uma figurinha que o WhatsApp pode recusar
    throw new ErroFigsom('grande', `A figurinha ficou com ${(buf.length / 1024) | 0} KB, mais que o limite de ${(limite / 1000) | 0} KB, mesmo na menor qualidade. Use um trecho menor (ex.: 2-6) ou tire o "ajustar".`)
  })
}

export async function paraOgg(entrada, { formato, ...trecho } = {}) {
  const argsT = argsTrecho(trecho)
  return comPastaTemp(async (dir) => {
    const saida = path.join(dir, 'som.ogg')
    try {
      // asetpts=N/SR/TB: o tempo do áudio é contado pelas amostras, não pelo relógio do arquivo de origem.
      // Vídeos gravados no Android trazem quadros AAC de 1023 amostras (relógio em microssegundos) e o
      // granule do OGG sai 47999 pra 48000 amostras: leitores estritos (RFC 7845, 4.5) recusam e o
      // WhatsApp mostra "Não foi possível reproduzir o som".
      await ffmpeg([...argsT, ...argsEntrada(entrada, formato), '-vn', '-af', 'asetpts=N/SR/TB', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '64k', saida])
    } catch (e) {
      if (e.codigo === 'sem-stream') {
        throw new ErroFigsom('sem-audio', 'Esse vídeo não tem áudio. Use um vídeo com som, ou ponha na pasta de memes um áudio com o mesmo nome do arquivo.')
      }
      throw e
    }
    const buf = await fs.readFile(saida).catch(() => Buffer.alloc(0))
    if (segundosOgg(buf) < 0.05) throw new ErroFigsom('vazio', foraDoVideo(trecho, 'o áudio'))
    // rede de segurança: uma origem nova que escape da regra vira erro claro, não uma figurinha muda
    const { ok, problemas } = validarOggOpus(buf)
    if (!ok) throw new ErroFigsom('ogg', `O áudio saiu num formato que o WhatsApp não toca (${problemas[0]}).`)
    return buf
  })
}

// Miniatura pra biblioteca do app: um quadro pequeno (WebP parado, 192×192)
export async function gerarMiniatura(entrada) {
  return comPastaTemp(async (dir) => {
    const saida = path.join(dir, 'mini.webp')
    // 0,5 s costuma fugir da tela preta do começo; vídeos curtinhos não têm esse quadro
    for (const inicio of [['-ss', '0.5'], []]) {
      try {
        await ffmpeg([
          ...inicio, ...argsEntrada(entrada), '-an', '-frames:v', '1',
          '-vf', 'scale=192:192:force_original_aspect_ratio=increase,crop=192:192',
          '-c:v', 'libwebp', '-q:v', '70', saida,
        ])
      } catch (e) {
        if (!inicio.length) throw e
        continue
      }
      const buf = await fs.readFile(saida).catch(() => Buffer.alloc(0))
      if (ehWebp(buf)) return buf
    }
    throw new ErroFigsom('vazio', 'Não consegui gerar a miniatura desse arquivo.')
  })
}

// O que tem dentro do arquivo (lendo o cabeçalho que o ffmpeg mostra): { video, audio, duracao }
export async function inspecionar(entrada, formato) {
  let stderr = ''
  try {
    await run(FFMPEG, ['-hide_banner', ...argsEntrada(entrada, formato)], { windowsHide: true, timeout: 30_000, killSignal: 'SIGKILL' })
  } catch (e) {
    if (e.code === 'ENOENT') throw new ErroFigsom('ffmpeg-ausente', 'ffmpeg não encontrado.')
    stderr = String(e.stderr || '') // sem arquivo de saída o ffmpeg sempre "falha": o que interessa é o stderr
  }
  const d = stderr.match(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/)
  return {
    video: /Stream #.*: Video:/.test(stderr),
    audio: /Stream #.*: Audio:/.test(stderr),
    duracao: d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : null,
  }
}

// ---------- assinatura da figurinha ----------
// O WhatsApp lê o nome do pacote e o autor de um bloco EXIF dentro do WebP (o mesmo padrão
// dos apps de figurinha) e mostra quando alguém toca na figurinha: o nome em cima, o autor embaixo.
export const ASSINATURA = {
  id: 'io.github.winipassaia.figsom',
  pacote: 'Criado pelo APP figsom',
  autor: 'github @winipassaia',
}

export function exifFigurinha({ id, pacote, autor } = ASSINATURA) {
  const json = Buffer.from(JSON.stringify({
    'sticker-pack-id': id, 'sticker-pack-name': pacote, 'sticker-pack-publisher': autor, emojis: [],
  }), 'utf8')
  // TIFF little-endian com uma entrada só: tag 0x5741, tipo 7 (bytes), tamanho do JSON, dados logo depois (byte 22)
  const cabecalho = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0, 0, 0, 0, 0x16, 0x00, 0x00, 0x00])
  cabecalho.writeUInt32LE(json.length, 14)
  return Buffer.concat([cabecalho, json])
}

// Blocos do WebP: [{ tipo: 'VP8X', dados }...]
function lerBlocos(buf) {
  const blocos = []
  let pos = 12
  while (pos + 8 <= buf.length) {
    const tipo = buf.toString('ascii', pos, pos + 4)
    const tam = buf.readUInt32LE(pos + 4)
    if (pos + 8 + tam > buf.length) return null // arquivo cortado: melhor não mexer
    blocos.push({ tipo, dados: buf.subarray(pos + 8, pos + 8 + tam) })
    pos += 8 + tam + (tam & 1)
  }
  return blocos
}

function montarWebp(blocos) {
  const partes = []
  for (const { tipo, dados } of blocos) {
    const cab = Buffer.alloc(8)
    cab.write(tipo, 0, 'ascii')
    cab.writeUInt32LE(dados.length, 4)
    partes.push(cab, dados)
    if (dados.length & 1) partes.push(Buffer.alloc(1)) // blocos de tamanho ímpar ganham 1 byte de enchimento
  }
  const corpo = Buffer.concat(partes)
  const cab = Buffer.alloc(12)
  cab.write('RIFF', 0, 'ascii')
  cab.writeUInt32LE(corpo.length + 4, 4)
  cab.write('WEBP', 8, 'ascii')
  return Buffer.concat([cab, corpo])
}

// WebP simples (só VP8 ou VP8L) não tem onde marcar o EXIF: cria o VP8X com o tamanho da imagem
function criarVp8x(blocos) {
  const img = blocos.find((b) => b.tipo === 'VP8 ' || b.tipo === 'VP8L')
  if (!img) return null
  let w, h, alfa = false
  if (img.tipo === 'VP8L') {
    if (img.dados[0] !== 0x2f || img.dados.length < 5) return null
    const bits = img.dados.readUInt32LE(1)
    w = (bits & 0x3fff) + 1
    h = ((bits >>> 14) & 0x3fff) + 1
    alfa = !!((bits >>> 28) & 1)
  } else {
    if (img.dados.length < 10) return null
    w = img.dados.readUInt16LE(6) & 0x3fff
    h = img.dados.readUInt16LE(8) & 0x3fff
  }
  const dados = Buffer.alloc(10)
  dados[0] = alfa ? 0x10 : 0
  dados.writeUIntLE(w - 1, 4, 3)
  dados.writeUIntLE(h - 1, 7, 3)
  return { tipo: 'VP8X', dados }
}

// Grava a assinatura no WebP (troca a que já existir). Se o arquivo for estranho, devolve ele como veio.
export function comAssinatura(webp, assinatura = ASSINATURA) {
  if (!ehWebp(webp)) return webp
  let blocos = lerBlocos(webp)
  if (!blocos) return webp
  let vp8x = blocos.find((b) => b.tipo === 'VP8X')
  if (!vp8x) {
    vp8x = criarVp8x(blocos)
    if (!vp8x) return webp
    blocos = [vp8x, ...blocos]
  }
  const flags = Buffer.from(vp8x.dados)
  flags[0] |= 0x08 // "tem EXIF"
  vp8x.dados = flags
  blocos = blocos.filter((b) => b.tipo !== 'EXIF')
  blocos.push({ tipo: 'EXIF', dados: exifFigurinha(assinatura) })
  return montarWebp(blocos)
}

// Lê a assinatura de volta (pros testes e pra conferir figurinhas)
export function lerAssinatura(webp) {
  const exif = ehWebp(webp) && lerBlocos(webp)?.find((b) => b.tipo === 'EXIF')
  if (!exif) return null
  try {
    return JSON.parse(exif.dados.subarray(22, 22 + exif.dados.readUInt32LE(14)).toString('utf8'))
  } catch {
    return null
  }
}

// ---------- envio ----------
export async function enviarFigSom(sock, jid, webpOriginal, ogg, logger) {
  const webp = comAssinatura(webpOriginal) // "Criado pelo APP figsom" / "github @winipassaia"
  const { animada, w, h } = webpInfo(webp)
  const seconds = duracaoOgg(ogg)
  const up = { upload: sock.waUploadToServer, logger, mediaUploadTimeoutMs: PRAZO_UPLOAD_MS }

  const { stickerMessage } = await prepareWAMessageMedia(
    { sticker: webp, mimetype: 'image/webp', isAnimated: animada, width: w, height: h },
    up,
  )
  const { audioMessage } = await prepareWAMessageMedia(
    { audio: ogg, mimetype: 'audio/ogg; codecs=opus', seconds },
    up,
  )

  const mensagem = montarMensagem(stickerMessage, audioMessage)
  const messageId = generateMessageIDV2(sock.user?.id)
  await sock.relayMessage(jid, mensagem, { messageId })
  return { messageId, mensagem, seconds, kb: (webp.length / 1024) | 0 }
}
