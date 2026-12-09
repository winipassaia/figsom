// Conversão com o ffmpeg de verdade (pula se não houver ffmpeg).
// Use FIGSOM_FFMPEG=/caminho/do/ffmpeg pra escolher qual testar.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { paraWebp, paraOgg, definirFfmpeg, segundosOgg, gerarMiniatura, inspecionar, comAssinatura, lerAssinatura, webpInfo } from '../src/enviar.js'
import { miniaturaComCache } from '../src/memes.js'
import { validarOggOpus } from '../src/ogg.js'
import { paraFigurinhaParada, paraFigurinhaAnimada, enviarFigurinha, LIMITE_PARADA, LIMITE_ANIMADA } from '../src/figurinha.js'
import { FigsomBot } from '../src/bot.js'
import { interpretarComando } from '../src/comandos.js'

const FFMPEG = process.env.FIGSOM_FFMPEG || 'ffmpeg'
let temFfmpeg = true
try { execFileSync(FFMPEG, ['-hide_banner', '-version'], { stdio: 'ignore' }) } catch { temFfmpeg = false }
const opcoes = { skip: temFfmpeg ? false : 'ffmpeg não encontrado (defina FIGSOM_FFMPEG)' }
// pros testes que geram arquivos de várias origens: pula (com o motivo) se o ffmpeg não tiver algum encoder
const ENCODERS = temFfmpeg ? String(execFileSync(FFMPEG, ['-hide_banner', '-encoders'], { stdio: ['ignore', 'pipe', 'ignore'] })) : ''
const precisa = (...nomes) => {
  const faltam = temFfmpeg ? nomes.filter((n) => !new RegExp(`\\s${n}\\s`).test(ENCODERS)) : []
  return !temFfmpeg ? opcoes : { skip: faltam.length ? `o ffmpeg não tem o encoder ${faltam.join(', ')}` : false }
}

let dir, comAudio, semAudio
const gerar = (args) => execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args])

before(() => {
  if (!temFfmpeg) return
  definirFfmpeg(FFMPEG)
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figsom-teste-'))
  comAudio = path.join(dir, 'com-audio.mp4')
  semAudio = path.join(dir, 'sem-audio.mp4')
  // encoders nativos do ffmpeg (mpeg4/aac): funcionam no build LGPL que vai no app
  gerar(['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '6', '-c:v', 'mpeg4', '-c:a', 'aac', '-shortest', comAudio])
  gerar(['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30', '-t', '4', '-c:v', 'mpeg4', semAudio])
})
after(() => dir && fs.rmSync(dir, { recursive: true, force: true }))

test('vídeo comum vira WebP animado + OGG com a duração do vídeo', opcoes, async () => {
  const webp = await paraWebp(comAudio)
  assert.equal(webp.toString('ascii', 8, 12), 'WEBP')
  assert.ok(webp.includes(Buffer.from('ANIM')))
  const ogg = await paraOgg(comAudio)
  assert.ok(Math.abs(segundosOgg(ogg) - 6) < 0.5, `duração ${segundosOgg(ogg)}`)
})

test('formato forçado (mov), como nos vídeos baixados do WhatsApp', opcoes, async () => {
  const ogg = await paraOgg(comAudio, { formato: 'mov' })
  assert.ok(segundosOgg(ogg) > 5)
})

test('trecho 2-4 usa só 2 segundos', opcoes, async () => {
  const ogg = await paraOgg(comAudio, { inicio: 2, fim: 4 })
  assert.ok(Math.abs(segundosOgg(ogg) - 2) < 0.3, `duração ${segundosOgg(ogg)}`)
})

test('vídeo sem áudio dá erro claro', opcoes, async () => {
  await assert.rejects(paraOgg(semAudio), { codigo: 'sem-audio' })
})

test('trecho depois do fim do vídeo não gera figurinha vazia', opcoes, async () => {
  await assert.rejects(paraWebp(comAudio, { inicio: 50, fim: 55 }), { codigo: 'vazio' })
  await assert.rejects(paraOgg(comAudio, { inicio: 50, fim: 55 }), { codigo: 'vazio' })
})

test('trecho invertido é recusado', opcoes, async () => {
  await assert.rejects(paraOgg(comAudio, { inicio: 5, fim: 2 }), { codigo: 'trecho' })
  await assert.rejects(paraWebp(comAudio, { inicio: 3, fim: 3 }), { codigo: 'trecho' })
})

test('não deixa arquivos temporários pra trás (nem quando dá erro)', opcoes, async () => {
  const privada = fs.mkdtempSync(path.join(dir, 'tmp-'))
  const antes = { TMPDIR: process.env.TMPDIR, TEMP: process.env.TEMP, TMP: process.env.TMP }
  process.env.TMPDIR = process.env.TEMP = process.env.TMP = privada // o os.tmpdir() passa a apontar pra cá
  try {
    await paraWebp(comAudio, { inicio: 1, fim: 2 })
    await paraOgg(semAudio).catch(() => {})
    await paraWebp(comAudio, { inicio: 50, fim: 55 }).catch(() => {})
    await paraFigurinhaAnimada(comAudio, { inicio: 1, fim: 2 })
    await paraFigurinhaAnimada(comAudio, { inicio: 50, fim: 55 }).catch(() => {})
    await paraFigurinhaParada(path.join(dir, 'nao-existe.png')).catch(() => {})
    assert.deepEqual(fs.readdirSync(privada), [])
  } finally {
    for (const [k, v] of Object.entries(antes)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
  }
})

test('erro do ffmpeg não mostra a pasta do usuário', opcoes, async () => {
  const inexistente = path.join(os.homedir(), 'figsom-nao-existe.mp4')
  const erro = await paraOgg(inexistente).catch((e) => e)
  assert.equal(erro.codigo, 'ffmpeg')
  assert.ok(!erro.message.includes(os.homedir()), erro.message)
})

test('miniatura: um quadro pequeno em WebP (parado)', opcoes, async () => {
  const mini = await gerarMiniatura(comAudio)
  assert.equal(mini.toString('ascii', 8, 12), 'WEBP')
  assert.ok(!mini.includes(Buffer.from('ANIM')))
  assert.ok(mini.length < 30_000, `${mini.length} bytes`)
})

test('miniatura com cache: a segunda vez não chama o ffmpeg', opcoes, async () => {
  const memesDir = path.join(dir, 'memes')
  const cacheDir = path.join(dir, 'cache')
  fs.mkdirSync(memesDir, { recursive: true })
  fs.copyFileSync(comAudio, path.join(memesDir, 'tome.mp4'))
  const a = await miniaturaComCache({ memesDir, cacheDir, nome: 'tome' })
  assert.equal(fs.readdirSync(cacheDir).length, 1)
  definirFfmpeg(path.join(dir, 'sem-ffmpeg'))
  try {
    const b = await miniaturaComCache({ memesDir, cacheDir, nome: 'tome' })
    assert.deepEqual(a, b)
  } finally {
    definirFfmpeg(FFMPEG)
  }
  assert.equal(await miniaturaComCache({ memesDir, cacheDir, nome: '../tome' }), null)
})

test('inspecionar: diz se o vídeo tem som', opcoes, async () => {
  const com = await inspecionar(comAudio)
  assert.deepEqual([com.video, com.audio], [true, true])
  assert.ok(Math.abs(com.duracao - 6) < 0.5)
  const sem = await inspecionar(semAudio)
  assert.deepEqual([sem.video, sem.audio], [true, false])
})

test('figurinha assinada decodifica igualzinho à original (mesmos quadros)', opcoes, async () => {
  const original = await paraWebp(comAudio, { inicio: 0, fim: 2 })
  const assinada = comAssinatura(original)
  assert.equal(lerAssinatura(assinada)['sticker-pack-name'], 'Criado pelo APP figsom')
  assert.ok(assinada.length - original.length < 400, 'a assinatura ocupa poucos bytes')
  const quadros = (buf, nome) => {
    const arq = path.join(dir, nome)
    fs.writeFileSync(arq, buf)
    return execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', arq, '-map', '0:v', '-f', 'framemd5', '-'], { encoding: 'utf8' })
      .split('\n').filter((l) => /^\s*0,/.test(l))
  }
  const a = quadros(original, 'original.webp')
  const b = quadros(assinada, 'assinada.webp')
  assert.ok(a.length > 0)
  assert.deepEqual(b, a)
})

test('ffmpeg ausente vira erro próprio', opcoes, async () => {
  definirFfmpeg(path.join(dir, 'ffmpeg-que-nao-existe'))
  try {
    await assert.rejects(paraOgg(comAudio), { codigo: 'ffmpeg-ausente' })
  } finally {
    definirFfmpeg(FFMPEG)
  }
})

// ---------- 1.2: áudio que toca em qualquer origem (RFC 7845) ----------
// Cada caso imita uma origem real com o próprio ffmpeg (encoders do build LGPL) e reescreve os
// timestamps do áudio com o filtro de bitstream setts quando a origem tem relógio torto.
const V = ['-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=30']
const A = (sr) => ['-f', 'lavfi', '-i', `sine=frequency=440:beep_factor=4:sample_rate=${sr}`]
const BASE = ['-t', '12', '-c:v', 'mpeg4', '-shortest'] // maior que o limite de 10 s do figsom
const arq = (nome) => path.join(dir, `${nome}.mp4`)
// copia o vídeo trocando só os timestamps do áudio (N = número do pacote)
const relogio = (de, para, expr) => gerar(['-i', arq(de), '-map', '0', '-c', 'copy', '-bsf:a', `setts=ts=${expr}`, arq(para)])

// nome: de onde vem na vida real
const ORIGENS = {
  controle: 'MP4 limpo (AAC 48 kHz com edit list de priming)',
  android48: 'Android MediaMuxer: Snaptube, WhatsApp Android, câmera, gravação de tela (AAC com quadros de 1023)',
  android44: 'Android MediaMuxer com AAC 44,1 kHz',
  milissegundos: 'timestamps em ms (passou por FLV/RTMP/live)',
  retrocesso: 'timestamp volta 10 ms (vídeo emendado)',
  buraco: 'buraco de 200 ms no áudio',
  atrasado: 'áudio começa 0,5 s depois do vídeo',
  adiantado: 'áudio começa 0,3 s antes do vídeo (edit list corta o começo)',
  opus: 'Opus dentro de MP4',
  mp3: 'MP3 dentro de MP4',
  mono22k: 'AAC mono 22,05 kHz',
  surround: 'AAC 5.1',
}

let origensGeradas = false
function gerarOrigens() {
  if (origensGeradas) return
  gerar([...V, ...A(48000), ...BASE, '-c:a', 'aac', '-ac', '2', arq('controle')])
  gerar([...V, ...A(44100), ...BASE, '-c:a', 'aac', '-ac', '2', arq('base44')])
  // relógio em µs inteiros (21333 por quadro) arredondado pra 48 kHz: o mesmo padrão 31x1024, 1x1023, 61x1024...
  relogio('controle', 'android48', 'round(N*1023.984)')
  relogio('base44', 'android44', 'round(N*1023.9579)')
  relogio('base44', 'milissegundos', 'round(floor(N*1024000/44100)*44.1)')
  relogio('controle', 'retrocesso', 'N*1024-gte(N\\,20)*480')
  relogio('controle', 'buraco', 'N*1024+gte(N\\,150)*9600')
  gerar([...V, '-itsoffset', '0.5', ...A(48000), '-map', '0:v', '-map', '1:a', ...BASE, '-c:a', 'aac', arq('atrasado')])
  gerar([...V, '-itsoffset', '-0.3', ...A(48000), '-map', '0:v', '-map', '1:a', ...BASE, '-c:a', 'aac', arq('adiantado')])
  gerar([...V, ...A(48000), ...BASE, '-c:a', 'libopus', arq('opus')])
  gerar([...V, ...A(44100), ...BASE, '-c:a', 'libmp3lame', arq('mp3')])
  gerar([...V, ...A(22050), ...BASE, '-c:a', 'aac', '-ac', '1', '-b:a', '32k', arq('mono22k')])
  gerar([...V, ...A(48000), ...BASE, '-af', 'aformat=channel_layouts=5.1', '-c:a', 'aac', arq('surround')])
  origensGeradas = true // só depois que os arquivos existem: se um falhar, o próximo teste mostra o erro de verdade
}

for (const [nome, origem] of Object.entries(ORIGENS)) {
  test(`OGG válido (RFC 7845, granule = amostras): ${origem}`, precisa('mpeg4', 'aac', 'libopus', 'libmp3lame', 'libwebp'), async () => {
    gerarOrigens()
    for (const trecho of [{}, { inicio: 2, fim: 5 }]) {
      const ogg = await paraOgg(arq(nome), { ...trecho, formato: 'mov' })
      const { ok, problemas, info } = validarOggOpus(ogg)
      assert.ok(ok, `${nome} ${JSON.stringify(trecho)}: ${problemas.join(' | ')}`)
      assert.equal(info.canais, 1)
      assert.equal(info.desvioPrimeira, 0, `${nome}: a 1ª página deveria bater com as amostras`)
      // folga: o buraco encolhe 0,2 s e, com edit list cortando o começo, o -ss do ffmpeg perde ~0,28 s
      const esperado = trecho.fim ? 3 : 10
      assert.ok(Math.abs(info.segundos - esperado) < 0.35, `${nome} ${JSON.stringify(trecho)}: ${info.segundos}s`)
    }
  })
}

test('validador de OGG: recusa o granule 47999 pra 48000 amostras (o defeito dos vídeos do Android)', precisa('mpeg4', 'aac', 'libopus', 'libmp3lame', 'libwebp'), async () => {
  gerarOrigens()
  const bom = await paraOgg(arq('controle'), { formato: 'mov' })
  assert.equal(validarOggOpus(bom).ok, true)
  // acha a 1ª página com áudio (a 3ª) e diminui o granule em 1
  const ruim = Buffer.from(bom)
  let pos = 0
  for (let pagina = 0; pagina < 2; pagina++) pos += 27 + ruim[pos + 26] + ruim.subarray(pos + 27, pos + 27 + ruim[pos + 26]).reduce((a, b) => a + b, 0)
  assert.equal(ruim.toString('ascii', pos, pos + 4), 'OggS')
  ruim.writeBigInt64LE(ruim.readBigInt64LE(pos + 6) - 1n, pos + 6)
  const r = validarOggOpus(ruim)
  assert.equal(r.ok, false)
  assert.match(r.problemas[0], /RFC 7845/)
  assert.equal(r.info.desvioPrimeira, -1)
  assert.equal(validarOggOpus(Buffer.from('lixo')).ok, false)
  assert.equal(validarOggOpus(bom.subarray(0, bom.length - 40)).ok, false) // cortado no meio
})

test('paraOgg usa o relógio das amostras (asetpts): o vídeo do Android sai válido, e sem a correção o OGG sairia inválido', precisa('mpeg4', 'aac', 'libopus', 'libmp3lame', 'libwebp'), async () => {
  gerarOrigens()
  const comCorrecao = await paraOgg(arq('android48'), { formato: 'mov' })
  assert.equal(validarOggOpus(comCorrecao).info.granulePrimeira, 48000)
  // o mesmo comando SEM o asetpts (como era na 1.1.1): é o que o WhatsApp recusava
  const saida = path.join(dir, 'sem-correcao.ogg')
  gerar(['-t', '10', '-f', 'mov', '-i', arq('android48'), '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '64k', saida])
  const antes = validarOggOpus(fs.readFileSync(saida))
  assert.equal(antes.ok, false)
  assert.equal(antes.info.granulePrimeira, 47999)
})

// Vídeos reais do usuário (não vão pro repositório): FIGSOM_VIDEOS_REAIS=<pasta com .mp4>
const pastaReais = process.env.FIGSOM_VIDEOS_REAIS
test('vídeos reais (FIGSOM_VIDEOS_REAIS): o OGG sai válido, com e sem trecho', { skip: !pastaReais || !temFfmpeg ? 'defina FIGSOM_VIDEOS_REAIS=<pasta>' : false }, async () => {
  const videos = fs.readdirSync(pastaReais).filter((f) => /\.mp4$/i.test(f))
  assert.ok(videos.length > 0)
  for (const v of videos) {
    for (const trecho of [{}, { inicio: 2, fim: 6 }]) {
      const { ok, problemas } = validarOggOpus(await paraOgg(path.join(pastaReais, v), { ...trecho, formato: 'mov' }))
      assert.ok(ok, `${v} ${JSON.stringify(trecho)}: ${problemas.join(' | ')}`)
    }
  }
})

// ---------- 1.2: figurinha comum ----------
let imagem, gif, pesado
const dimensoes = (buf) => webpInfo(buf)
function gerarMidias() {
  if (imagem) return
  const foto = path.join(dir, 'foto.png')
  gif = path.join(dir, 'animado.gif')
  pesado = path.join(dir, 'pesado.mp4')
  gerar(['-f', 'lavfi', '-i', 'testsrc2=size=800x300:rate=1', '-frames:v', '1', foto])
  gerar(['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10', '-t', '2', gif])
  gerar(['-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30', '-t', '3', '-c:v', 'mpeg4', pesado])
  imagem = foto
}

test('imagem vira figurinha parada 512x512 de até 100 KB (cortar e ajustar)', precisa('mpeg4', 'aac', 'libopus', 'libwebp'), async () => {
  gerarMidias()
  for (const modo of ['cortar', 'ajustar']) {
    const webp = await paraFigurinhaParada(imagem, { modo })
    assert.ok(!webp.includes(Buffer.from('ANIM')), modo)
    assert.deepEqual(dimensoes(comAssinatura(webp)), { animada: false, w: 512, h: 512 }, modo)
    assert.ok(comAssinatura(webp).length <= LIMITE_PARADA, `${modo}: ${webp.length}`)
  }
})

test('GIF vira figurinha animada 512x512 de até 500 KB', precisa('mpeg4', 'aac', 'libopus', 'libwebp'), async () => {
  gerarMidias()
  const webp = await paraFigurinhaAnimada(gif)
  const final = comAssinatura(webp)
  assert.deepEqual(dimensoes(final), { animada: true, w: 512, h: 512 })
  assert.ok(final.length <= LIMITE_ANIMADA)
  assert.equal(lerAssinatura(final)['sticker-pack-name'], 'Criado pelo APP figsom')
})

test('vídeo sem áudio e vídeo com áudio viram figurinha animada (o áudio é descartado)', opcoes, async () => {
  const a = await paraFigurinhaAnimada(semAudio)
  const b = await paraFigurinhaAnimada(comAudio, { inicio: 1, fim: 3 })
  for (const webp of [a, b]) assert.deepEqual(dimensoes(comAssinatura(webp)), { animada: true, w: 512, h: 512 })
})

test('acima do limite: reduz qualidade, depois quadros, depois duração, até caber', precisa('mpeg4', 'aac', 'libopus', 'libwebp'), async () => {
  gerarMidias()
  const livre = comAssinatura(await paraFigurinhaAnimada(pesado, { fim: 2, limite: 10_000_000 })).length
  const limite = Math.round(livre / 4)
  const webp = comAssinatura(await paraFigurinhaAnimada(pesado, { fim: 2, limite }))
  assert.ok(webp.length <= limite, `${webp.length} > ${limite}`)
  assert.ok(webp.length < livre)
})

test('se nem reduzindo tudo couber, erro claro em vez de mandar acima do limite', precisa('mpeg4', 'aac', 'libopus', 'libwebp'), async () => {
  gerarMidias()
  await assert.rejects(paraFigurinhaAnimada(pesado, { fim: 1, limite: 1000 }), (e) => e.codigo === 'grande' && /mais que o limite de 1 KB/.test(e.message) && /trecho menor/.test(e.message))
  await assert.rejects(paraFigurinhaParada(imagem, { limite: 100 }), { codigo: 'grande' })
})

test('figurinha comum: arquivo sem imagem, trecho inválido e trecho depois do fim', opcoes, async () => {
  await assert.rejects(paraFigurinhaAnimada(comAudio, { inicio: 50, fim: 55 }), { codigo: 'vazio' })
  await assert.rejects(paraFigurinhaAnimada(comAudio, { inicio: 5, fim: 2 }), { codigo: 'trecho' })
  const soAudio = path.join(dir, 'so-audio.mp3')
  gerar(['-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '1', soAudio])
  await assert.rejects(paraFigurinhaAnimada(soAudio), { codigo: 'sem-video' })
})

test('paraWebp (figurinha com som): acima do limite vira erro claro, não é mandado', opcoes, async () => {
  await assert.rejects(paraWebp(comAudio, { inicio: 0, fim: 2, limite: 1000 }), { codigo: 'grande' })
  const ok = await paraWebp(comAudio, { inicio: 0, fim: 2 })
  assert.ok(ok.length < 1_000_000)
})

test('enviarFigurinha: manda o sticker com isAnimated, medidas e a assinatura', precisa('mpeg4', 'aac', 'libopus', 'libwebp'), async () => {
  gerarMidias()
  const chamadas = []
  const sock = { sendMessage: async (jid, conteudo) => { chamadas.push([jid, conteudo]); return { key: { id: 'ABC' }, message: { stickerMessage: {} } } } }
  const parada = await enviarFigurinha(sock, '55@s.whatsapp.net', await paraFigurinhaParada(imagem))
  const animada = await enviarFigurinha(sock, '55@s.whatsapp.net', await paraFigurinhaAnimada(gif))
  assert.deepEqual([parada.animada, animada.animada], [false, true])
  assert.equal(parada.messageId, 'ABC')
  const [[jid, p], [, a]] = chamadas
  assert.equal(jid, '55@s.whatsapp.net')
  assert.deepEqual([p.mimetype, p.isAnimated, p.width, p.height], ['image/webp', false, 512, 512])
  assert.deepEqual([a.isAnimated, a.width, a.height], [true, 512, 512])
  assert.equal(lerAssinatura(p.sticker)['sticker-pack-publisher'], 'github @winipassaia')
  // acima do limite (um bloco extra de 200 KB numa figurinha parada) ou não sendo WebP: não é enviada
  const extra = Buffer.alloc(8 + 200_000)
  extra.write('JUNK', 0, 'ascii')
  extra.writeUInt32LE(200_000, 4)
  const grande = Buffer.concat([await paraFigurinhaParada(imagem), extra])
  grande.writeUInt32LE(grande.length - 8, 4)
  await assert.rejects(enviarFigurinha(sock, 'x', grande), { codigo: 'grande' })
  await assert.rejects(enviarFigurinha(sock, 'x', Buffer.from('nao e webp')), { codigo: 'formato' })
  assert.equal(chamadas.length, 2)
})

// ---------- 1.2: o bot decide pelo conteúdo ----------
const sockFalso = () => ({
  user: { id: '5500000000000:7@s.whatsapp.net' },
  authState: { creds: { me: { id: '5500000000000:7@s.whatsapp.net' } } },
  sendMessage: async () => ({}),
})
const EU = '5500000000000@s.whatsapp.net'
let seq = 0
const pedido = (texto, citada) => ({
  key: { fromMe: true, id: `PED${++seq}`, remoteJid: EU },
  message: { extendedTextMessage: { text: texto, contextInfo: citada ? { quotedMessage: citada } : undefined } },
})
const novoBot = () => {
  const b = new FigsomBot({ authDir: path.join(dir, 'auth'), memesDir: path.join(dir, 'memes'), ffmpeg: FFMPEG })
  b.enviados = []
  b.enviarParaMim = async (_sock, _jid, webp, ogg) => { b.enviados.push({ webp, ogg }) }
  b.on('log', () => {})
  const tratar = b.tratarComando.bind(b)
  b.tratarComando = (sock, msg) => { b.sock = sock; b.status = 'conectado'; return tratar(sock, msg) } // chega pelo socket ligado
  fs.mkdirSync(b.memesDir, { recursive: true })
  return b
}
// finge o download do WhatsApp: copia um arquivo local pro destino
const baixaDe = (arquivo) => async (_midia, destino) => { fs.copyFileSync(arquivo, destino) }
const ehAnimada = (buf) => buf.includes(Buffer.from('ANIM'))

test('!criar respondendo uma imagem: figurinha parada, sem som', precisa('mpeg4', 'aac', 'libopus', 'libwebp'), async () => {
  gerarMidias()
  const b = novoBot()
  b.baixarMidia = baixaDe(imagem)
  const ok = await b.atenderCriar(sockFalso(), pedido('!criar', { imageMessage: {} }), EU, interpretarComando('!criar'))
  assert.equal(ok, true)
  assert.equal(b.enviados.length, 1)
  assert.equal(b.enviados[0].ogg, undefined)
  assert.equal(ehAnimada(b.enviados[0].webp), false)
})

test('!criar respondendo GIF do WhatsApp (gifPlayback) ou vídeo sem som: figurinha animada, sem som', opcoes, async () => {
  const b = novoBot()
  b.baixarMidia = baixaDe(semAudio)
  await b.atenderCriar(sockFalso(), pedido('!criar', { videoMessage: { gifPlayback: true } }), EU, interpretarComando('!criar'))
  await b.atenderCriar(sockFalso(), pedido('!criar 1-3', { videoMessage: {} }), EU, interpretarComando('!criar 1-3'))
  b.baixarMidia = baixaDe(comAudio)
  await b.atenderCriar(sockFalso(), pedido('!criar', { videoMessage: { gifPlayback: true } }), EU, interpretarComando('!criar')) // "GIF" que traz trilha: ainda é GIF
  assert.equal(b.enviados.length, 3)
  for (const e of b.enviados) {
    assert.equal(e.ogg, undefined)
    assert.equal(ehAnimada(e.webp), true)
  }
})

test('!criar respondendo vídeo com som continua figurinha com som; !fig no mesmo vídeo faz a comum', opcoes, async () => {
  const b = novoBot()
  b.baixarMidia = baixaDe(comAudio)
  await b.atenderCriar(sockFalso(), pedido('!criar', { videoMessage: {} }), EU, interpretarComando('!criar'))
  await b.atenderCriar(sockFalso(), pedido('!fig', { videoMessage: {} }), EU, interpretarComando('!fig'))
  const [comSom, comum] = b.enviados
  assert.ok(comSom.ogg && validarOggOpus(comSom.ogg).ok)
  assert.ok(Math.abs(segundosOgg(comSom.ogg) - 6) < 0.5)
  assert.equal(comum.ogg, undefined)
  assert.equal(ehAnimada(comum.webp), true)
})

test('!criar <link> com vídeo sem áudio (GIF do X) vira figurinha comum; com áudio, com som', opcoes, async () => {
  const b = novoBot()
  b.baixarLinks = true
  let origem = semAudio
  b.baixarDoLink = async () => ({ arquivo: origem, info: {} })
  const semSomX = await b.criarDoLink('https://x.com/a/status/1', {})
  origem = comAudio
  const comSomX = await b.criarDoLink('https://x.com/a/status/1', { modo: 'ajustar' })
  const forcada = await b.criarDoLink('https://x.com/a/status/1', {}, { semSom: true })
  assert.equal(semSomX.ogg, undefined)
  assert.equal(ehAnimada(semSomX.webp), true)
  assert.ok(comSomX.ogg)
  assert.equal(forcada.ogg, undefined)
})

test('meme: vídeo com som, vídeo sem som, imagem, imagem com áudio e figurinha pronta', precisa('mpeg4', 'aac', 'libopus', 'libwebp'), async () => {
  gerarMidias()
  const b = novoBot()
  const pasta = b.memesDir
  fs.copyFileSync(comAudio, path.join(pasta, 'comsom.mp4'))
  fs.copyFileSync(semAudio, path.join(pasta, 'mudo.mp4'))
  fs.copyFileSync(gif, path.join(pasta, 'gif.gif'))
  fs.copyFileSync(imagem, path.join(pasta, 'Foto.png'))
  fs.copyFileSync(imagem, path.join(pasta, 'fotosom.png'))
  gerar(['-f', 'lavfi', '-i', 'sine=frequency=330', '-t', '2', path.join(pasta, 'fotosom.mp3')])
  fs.writeFileSync(path.join(pasta, 'pronta.webp'), await paraFigurinhaAnimada(gif))

  const a = await b.carregarMeme('comsom', {})
  assert.ok(a.ogg && ehAnimada(a.webp))
  const m = await b.carregarMeme('mudo', {})
  assert.equal(m.ogg, undefined)
  assert.equal(ehAnimada(m.webp), true)
  const g = await b.carregarMeme('GIF.gif', {})
  assert.equal(g.ogg, undefined)
  assert.equal(ehAnimada(g.webp), true)
  const f = await b.carregarMeme('foto', {})
  assert.equal(f.ogg, undefined)
  assert.equal(ehAnimada(f.webp), false)
  const fs2 = await b.carregarMeme('fotosom', {})
  assert.ok(fs2.ogg)
  assert.equal(ehAnimada(fs2.webp), false)
  const p = await b.carregarMeme('pronta', {})
  assert.equal(p.ogg, undefined)
  assert.equal(ehAnimada(p.webp), true)
  // !fig: sempre comum, mesmo com som
  const sem = await b.carregarMeme('comsom', {}, { semSom: true })
  assert.equal(sem.ogg, undefined)
  assert.equal(ehAnimada(sem.webp), true)
})

test('responder uma figurinha com !criar nome: a figurinha ganha o som do meme', precisa('mpeg4', 'aac', 'libopus', 'libwebp'), async () => {
  gerarMidias()
  const b = novoBot()
  fs.copyFileSync(comAudio, path.join(b.memesDir, 'comsom.mp4'))
  fs.copyFileSync(semAudio, path.join(b.memesDir, 'mudo.mp4'))
  const recebida = await paraFigurinhaParada(imagem)
  const arquivoFig = path.join(dir, 'recebida.webp')
  fs.writeFileSync(arquivoFig, recebida)
  b.baixarMidia = baixaDe(arquivoFig)
  const sock = sockFalso()
  const respostas = []
  sock.sendMessage = async (_j, c) => { if (c.text) respostas.push(c.text); return {} }
  assert.equal(await b.atenderCriar(sock, pedido('!criar comsom 1-4', { stickerMessage: {} }), EU, interpretarComando('!criar comsom 1-4')), true)
  const { webp, ogg } = b.enviados[0]
  assert.deepEqual(webp, recebida) // a imagem é a figurinha recebida, intacta
  assert.ok(Math.abs(segundosOgg(ogg) - 3) < 0.3) // o trecho vale pro som do meme
  // meme sem som nenhum: erro claro na conversa
  assert.equal(await b.atenderCriar(sock, pedido('!criar mudo', { stickerMessage: {} }), EU, interpretarComando('!criar mudo')), false)
  assert.match(respostas.at(-1), /não tem som/)
  assert.equal(b.enviados.length, 1)
})

test('responder uma mensagem de voz com !criar nome: o vídeo do meme com aquele áudio', precisa('mpeg4', 'aac', 'libopus', 'libwebp'), async () => {
  gerarMidias()
  const b = novoBot()
  fs.copyFileSync(semAudio, path.join(b.memesDir, 'mudo.mp4')) // o meme nem precisa ter som
  fs.copyFileSync(imagem, path.join(b.memesDir, 'foto.png'))
  const voz = path.join(dir, 'voz.ogg')
  gerar(['-f', 'lavfi', '-i', 'sine=frequency=500', '-t', '3', '-c:a', 'libopus', '-ac', '1', voz])
  b.baixarMidia = baixaDe(voz)
  assert.equal(await b.atenderCriar(sockFalso(), pedido('!criar mudo', { audioMessage: { ptt: true } }), EU, interpretarComando('!criar mudo')), true)
  assert.equal(await b.atenderCriar(sockFalso(), pedido('!criar foto', { audioMessage: {} }), EU, interpretarComando('!criar foto')), true)
  const [video, foto] = b.enviados
  assert.ok(Math.abs(segundosOgg(video.ogg) - 3) < 0.4)
  assert.equal(ehAnimada(video.webp), true)
  assert.equal(validarOggOpus(video.ogg).ok, true)
  assert.equal(ehAnimada(foto.webp), false)
  assert.ok(foto.ogg)
})

test('"Criar e enviar" do computador: meme sem áudio sai como figurinha comum (sticker), com áudio como figurinha com som', precisa('mpeg4', 'aac', 'libopus', 'libwebp'), async () => {
  gerarMidias()
  const b = novoBot()
  delete b.enviarParaMim // volta o envio de verdade, contra um socket de mentira
  fs.copyFileSync(imagem, path.join(b.memesDir, 'foto.png'))
  const chamadas = []
  b.sock = { ...sockFalso(), sendMessage: async (jid, c) => { chamadas.push([jid, c]); return { key: { id: 'ID1' }, message: { stickerMessage: {} } } } }
  b.status = 'conectado'
  await b.enviarDoPC('foto', {})
  assert.equal(chamadas.length, 1)
  assert.equal(chamadas[0][0], EU)
  assert.equal(chamadas[0][1].isAnimated, false)
  assert.ok(Buffer.isBuffer(chamadas[0][1].sticker))
  assert.ok(b.enviadas.has('ID1')) // guardada pro reenvio, como as outras
})

// flags de cada quadro (ANMF) do WebP animado: o bit 0x02 é "não misturar com o anterior"
const flagsDosQuadros = (buf) => {
  const flags = []
  for (let p = 12; p + 8 <= buf.length;) {
    const tam = buf.readUInt32LE(p + 4)
    if (buf.toString('ascii', p, p + 4) === 'ANMF') flags.push(buf[p + 8 + 15])
    p += 8 + tam + (tam % 2)
  }
  return flags
}

test('GIF transparente: nenhum quadro se mistura com o anterior (senão deixa rastro)', precisa('libwebp'), async () => {
  const gifTransparente = path.join(dir, 'transparente.gif')
  // d=1: a fonte precisa acabar, o palettegen só solta a paleta no fim
  gerar(['-f', 'lavfi', '-i', 'color=c=black@0:size=120x120:rate=10:d=1,format=rgba,drawbox=x=0:y=0:w=30:h=30:c=red@1:t=fill:replace=1',
    '-vf', 'scroll=h=0.05,split[a][b];[a]palettegen=reserve_transparent=1[p];[b][p]paletteuse', gifTransparente])
  for (const webp of [await paraFigurinhaAnimada(gifTransparente), await paraWebp(gifTransparente)]) {
    const flags = flagsDosQuadros(webp)
    assert.ok(flags.length > 1)
    assert.ok(flags.every((f) => f & 0x02), `flags dos quadros: ${flags.join()}`)
    assert.ok(flagsDosQuadros(comAssinatura(webp)).every((f) => f & 0x02))
  }
})

test('webpInfo lê os blocos: o texto "ANIM" dentro dos dados não faz a figurinha virar animada', () => {
  const dados = Buffer.alloc(80)
  dados.write('ANIM', 20)
  const cab = Buffer.alloc(8)
  cab.write('VP8 ', 0)
  cab.writeUInt32LE(dados.length, 4)
  const riff = Buffer.alloc(12)
  riff.write('RIFF', 0)
  riff.writeUInt32LE(4 + cab.length + dados.length, 4)
  riff.write('WEBP', 8)
  assert.equal(webpInfo(Buffer.concat([riff, cab, dados])).animada, false)
})

test('sem tempo, a mensagem diz que parou por demora', precisa('mpeg4', 'aac', 'libopus', 'libwebp'), async () => {
  gerarMidias()
  await assert.rejects(paraFigurinhaAnimada(pesado, { limite: 1000, prazoMs: 0 }), /demorando demais/)
})
