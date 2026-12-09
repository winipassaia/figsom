// ogg.js: confere um Ogg/Opus pelas regras do RFC 7845 que os leitores estritos cobram
// (libopusfile, libsndfile). O WhatsApp mostra "Não foi possível reproduzir o som" quando o
// áudio da figurinha não passa nelas. Devolve { ok, problemas, avisos, info }.

// Amostras (48 kHz) de um pacote Opus, pelo byte TOC (RFC 6716, seção 3.1)
export function amostrasOpus(pkt) {
  if (!pkt.length) return 0
  const config = pkt[0] >> 3
  const c = pkt[0] & 3
  let ms10 // duração do quadro em décimos de ms
  if (config < 12) ms10 = [100, 200, 400, 600][config & 3] // SILK
  else if (config < 16) ms10 = [100, 200][config & 1] // híbrido
  else ms10 = [25, 50, 100, 200][config & 3] // CELT
  const quadros = c === 0 ? 1 : c < 3 ? 2 : (pkt[1] ?? 0) & 0x3f
  return (ms10 * 48 * quadros) / 10
}

export function validarOggOpus(buf) {
  const problemas = []
  const avisos = [] // não derrubam a reprodução (os próprios áudios do WhatsApp vêm sem EOS)
  const info = { paginas: 0, pacotesAudio: 0, amostras: 0 }
  let pos = 0
  let pedaco = []
  let pacotes = 0
  let ultimoGranule = -1n
  let primeiraVerificada = false
  let eos = false
  while (pos < buf.length) {
    if (pos + 27 > buf.length || buf.toString('ascii', pos, pos + 4) !== 'OggS') {
      problemas.push(`página quebrada no byte ${pos}`)
      break
    }
    const tipo = buf[pos + 5]
    const granule = buf.readBigInt64LE(pos + 6)
    const nseg = buf[pos + 26]
    let p = pos + 27 + nseg
    if (info.paginas === 0 && !(tipo & 2)) problemas.push('primeira página sem a marca de início (BOS)')
    let amostrasPagina = 0
    let completos = 0
    for (let i = 0; i < nseg; i++) {
      const l = buf[pos + 27 + i]
      pedaco.push(buf.subarray(p, p + l))
      p += l
      if (l === 255) continue // pacote continua no próximo segmento
      const pkt = Buffer.concat(pedaco)
      pedaco = []
      if (pacotes === 0) {
        if (pkt.toString('ascii', 0, 8) !== 'OpusHead') problemas.push('primeiro pacote não é OpusHead')
        else {
          info.canais = pkt[9]
          info.preSkip = pkt.readUInt16LE(10)
          info.taxaOriginal = pkt.readUInt32LE(12)
        }
      } else if (pacotes === 1) {
        if (pkt.toString('ascii', 0, 8) !== 'OpusTags') problemas.push('segundo pacote não é OpusTags')
      } else {
        amostrasPagina += amostrasOpus(pkt)
        completos++
      }
      pacotes++
    }
    if (p > buf.length) problemas.push(`página ${info.paginas} cortada`)
    eos = !!(tipo & 4)
    if (pacotes > 2 && completos > 0 && !primeiraVerificada) {
      primeiraVerificada = true
      info.granulePrimeira = Number(granule)
      info.amostrasPrimeira = amostrasPagina
      if (granule < BigInt(amostrasPagina) && !eos) {
        problemas.push(`granule da 1ª página de áudio (${granule}) menor que as amostras nela (${amostrasPagina}): RFC 7845 4.5`)
      }
    }
    if (granule !== -1n) {
      if (granule < ultimoGranule) problemas.push(`granule voltou na página ${info.paginas} (${ultimoGranule} -> ${granule})`)
      ultimoGranule = granule
    }
    info.amostras += amostrasPagina
    info.pacotesAudio += completos
    info.paginas++
    pos = p
  }
  if (!eos) avisos.push('última página sem a marca de fim (EOS)')
  if (info.pacotesAudio === 0) problemas.push('sem pacotes de áudio')
  info.ultimoGranule = Number(ultimoGranule)
  if (info.preSkip != null && ultimoGranule >= 0n) {
    info.segundos = (Number(ultimoGranule) - info.preSkip) / 48000
    if (Number(ultimoGranule) < info.preSkip) problemas.push('último granule menor que o pre-skip')
  }
  info.desvioPrimeira = info.granulePrimeira - info.amostrasPrimeira
  return { ok: problemas.length === 0, problemas, avisos, info }
}
