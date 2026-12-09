// figurinha.js: figurinha comum (sem som): imagem parada ou animada, dentro dos limites do WhatsApp.
//
//   parada  : WebP 512x512 de até ~100 KB
//   animada : WebP 512x512 de até ~500 KB (até 10 s)
//
// Quando passa do limite, o figsom reduz a qualidade, depois os quadros por segundo e depois a
// duração, até caber. Se nem assim couber, devolve um erro claro em vez de mandar uma figurinha
// que o WhatsApp pode recusar.

import fs from 'node:fs/promises'
import path from 'node:path'
import {
  ErroFigsom, ffmpeg, argsEntrada, argsTrecho, comPastaTemp, comAssinatura, ehWebp, webpInfo,
  foraDoVideo, inspecionar, semMistura, LIMITE_SEG, PRAZO_UPLOAD_MS,
} from './enviar.js'

export const LIMITE_PARADA = 100 * 1024
export const LIMITE_ANIMADA = 500 * 1024
const PRAZO_MS = 150_000 // tempo total pra achar uma versão que caiba

const QUALIDADES_PARADA = [80, 65, 50, 35, 20, 10]
const QUALIDADES_ANIMADA = [60, 35, 15]
const FPS = [15, 10, 6]
const FRACOES_DA_DURACAO = [1, 0.7, 0.5]

const GEOMETRIA = {
  // padrão: preenche o quadrado e corta as sobras (centro da imagem)
  cortar: 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=rgba',
  // "ajustar": imagem inteira dentro do quadrado, sobras transparentes
  ajustar: 'scale=512:512:force_original_aspect_ratio=decrease,format=rgba,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
}
const filtro = (modo, fps) => [fps ? `fps=${fps}` : '', GEOMETRIA[modo] || GEOMETRIA.cortar].filter(Boolean).join(',')

const kb = (n) => Math.round(n / 1024)

// Imagem parada → WebP 512x512 de até 100 KB. Devolve o WebP (sem a assinatura).
export async function paraFigurinhaParada(entrada, { modo = 'cortar', limite = LIMITE_PARADA } = {}) {
  return comPastaTemp(async (dir) => {
    const base = path.join(dir, 'base.png')
    const saida = path.join(dir, 'fig.webp')
    // reduz pra 512 uma vez só: uma foto enorme não é decodificada de novo a cada tentativa de qualidade
    try {
      await ffmpeg([...argsEntrada(entrada), '-an', '-frames:v', '1', '-vf', filtro(modo), base])
    } catch (e) {
      if (e.codigo === 'sem-stream') throw new ErroFigsom('sem-video', 'Esse arquivo não tem imagem.')
      throw e
    }
    let tamanho = 0
    for (const q of QUALIDADES_PARADA) {
      await ffmpeg([...argsEntrada(base), '-c:v', 'libwebp', '-lossless', '0', '-q:v', String(q), '-preset', 'picture', saida])
      const buf = await fs.readFile(saida).catch(() => Buffer.alloc(0))
      if (!ehWebp(buf)) throw new ErroFigsom('vazio', 'Não consegui gerar a figurinha a partir dessa imagem.')
      tamanho = comAssinatura(buf).length
      if (tamanho <= limite) return buf
    }
    throw new ErroFigsom('grande', `A figurinha ficou com ${kb(tamanho)} KB, mais que o limite de ${kb(limite)} KB do WhatsApp para figurinha parada, mesmo na menor qualidade.`)
  })
}

// Vídeo ou GIF (com ou sem áudio, o áudio é descartado) → WebP animado 512x512 de até 500 KB.
// Trecho em segundos opcional: { inicio, fim }. Devolve o WebP (sem a assinatura).
export async function paraFigurinhaAnimada(entrada, { modo = 'cortar', formato, limite = LIMITE_ANIMADA, prazoMs = PRAZO_MS, ...trecho } = {}) {
  argsTrecho(trecho) // só pra recusar trecho inválido com a mensagem de sempre
  const ini = trecho.inicio > 0 ? trecho.inicio : 0
  let duracao = trecho.fim != null ? Math.min(trecho.fim - ini, LIMITE_SEG) : LIMITE_SEG
  // vídeo curto: não adianta "reduzir a duração" de algo que já é mais curto que ela
  const { duracao: total } = await inspecionar(entrada, formato).catch(() => ({}))
  if (total && total - ini > 0.1) duracao = Math.min(duracao, total - ini)
  const duracoes = []
  for (const f of FRACOES_DA_DURACAO) {
    const d = Math.max(1, Math.round(duracao * f * 10) / 10)
    if (!duracoes.length || d < duracoes.at(-1)) duracoes.push(d)
  }
  const prazo = Date.now() + prazoMs
  // primeiro só a qualidade; esgotada, reduz quadros e depois duração já na menor qualidade (7 conversões no máximo)
  const minima = QUALIDADES_ANIMADA.at(-1)
  const tentativas = [
    ...QUALIDADES_ANIMADA.map((q) => ({ d: duracoes[0], fps: FPS[0], q })),
    ...FPS.slice(1).map((fps) => ({ d: duracoes[0], fps, q: minima })),
    ...duracoes.slice(1).map((d) => ({ d, fps: FPS.at(-1), q: minima })),
  ]

  return comPastaTemp(async (dir) => {
    const saida = path.join(dir, 'fig.webp')
    let menor = Infinity
    let faltouTempo = false
    for (const [i, { d, fps, q }] of tentativas.entries()) {
      if (i > 0 && Date.now() > prazo) {
        faltouTempo = true
        break
      }
      try {
        await ffmpeg([
          ...(ini > 0 ? ['-ss', String(ini)] : []), '-t', String(d),
          ...argsEntrada(entrada, formato), '-an', '-vf', filtro(modo, fps),
          '-c:v', 'libwebp', '-lossless', '0', '-q:v', String(q), '-loop', '0', '-preset', 'picture', saida,
        ])
      } catch (e) {
        if (e.codigo === 'sem-stream') throw new ErroFigsom('sem-video', 'Esse arquivo não tem imagem de vídeo.')
        throw e
      }
      const buf = await fs.readFile(saida).catch(() => Buffer.alloc(0))
      if (!ehWebp(buf)) throw new ErroFigsom('vazio', foraDoVideo(trecho, 'a figurinha'))
      const tamanho = comAssinatura(buf).length
      if (tamanho <= limite) return semMistura(buf)
      menor = Math.min(menor, tamanho)
    }
    const motivo = faltouTempo
      ? 'e parei de tentar porque a conversão estava demorando demais'
      : 'mesmo reduzindo qualidade, quadros e duração'
    throw new ErroFigsom('grande', `A figurinha ficou com ${kb(menor)} KB, mais que o limite de ${kb(limite)} KB do WhatsApp para figurinha animada, ${motivo}. Tente um trecho menor (ex.: 2-6) ou um vídeo mais simples.`)
  })
}

// Manda a figurinha comum (sem som) pela conversa. Devolve { messageId, mensagem, animada, kb }.
export async function enviarFigurinha(sock, jid, webpOriginal) {
  const webp = comAssinatura(webpOriginal) // "Criado pelo APP figsom" / "github @winipassaia"
  if (!ehWebp(webp)) throw new ErroFigsom('formato', 'Esse arquivo não é uma figurinha WebP válida.')
  const { animada, w, h } = webpInfo(webp)
  const limite = animada ? LIMITE_ANIMADA : LIMITE_PARADA
  if (webp.length > limite) {
    throw new ErroFigsom('grande', `Essa figurinha tem ${kb(webp.length)} KB e o limite do WhatsApp para figurinha ${animada ? 'animada' : 'parada'} é ${kb(limite)} KB.`)
  }
  // isAnimated vai junto: o Baileys não descobre sozinho, e sem ele o WhatsApp trata a figurinha como parada
  const r = await sock.sendMessage(jid, { sticker: webp, mimetype: 'image/webp', isAnimated: animada, width: w, height: h }, { mediaUploadTimeoutMs: PRAZO_UPLOAD_MS })
  return { messageId: r?.key?.id, mensagem: r?.message, animada, kb: kb(webp.length) }
}
