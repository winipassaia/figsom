// Conexão sem WhatsApp de verdade: política de reconexão por código, escolha da versão do WhatsApp Web,
// "Reconectar agora" com socket falso e o registro de conexão.
import { test, mock, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  decidirQueda, estadoInicial, esperaCrescente, EscolhaVersao, limparSessoesSinal, ARQ_VERSAO,
  ZERAR_APOS_MS, AVISAR_APOS, MAX_515_SEGUIDOS, ESPERA_MAX_MS,
} from '../src/conexao.js'
import { RegistroConexao, formatarLinha, limparIds } from '../src/registro.js'
import { FigsomBot } from '../src/bot.js'
import { AuthFileCorruptError } from 'baileys'

let dir
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figsom-conexao-')) })
afterEach(() => {
  mock.timers.reset()
  fs.rmSync(dir, { recursive: true, force: true })
})

// Aplica uma sequência de quedas e devolve as decisões
const sequencia = (codigos, { aleatorio = () => 1, conectadoHaMs = 0 } = {}) => {
  let estado = estadoInicial()
  return codigos.map((codigo) => {
    const d = decidirQueda(estado, { codigo, aleatorio, conectadoHaMs })
    estado = d.estado
    return d
  })
}

// ---------- política ----------
test('515 reconecta na hora, sem contar tentativa', () => {
  const [d] = sequencia([515])
  assert.equal(d.acao, 'reconectar')
  assert.equal(d.esperaMs, 0)
  assert.equal(d.estado.tentativas, 0)
})

test('515 atrás de 515 não vira loop sem espera', () => {
  const ds = sequencia(Array(MAX_515_SEGUIDOS + 2).fill(515))
  assert.ok(ds.slice(0, MAX_515_SEGUIDOS).every((d) => d.esperaMs === 0))
  assert.ok(ds.slice(MAX_515_SEGUIDOS).every((d) => d.esperaMs > 0))
})

test('405 pede outra versão e espera', () => {
  const [d] = sequencia([405])
  assert.equal(d.trocarVersao, true)
  assert.ok(d.esperaMs > 0)
  assert.equal(d.estado.tentativas, 1)
})

test('500 reconecta; só na repetição limpa as sessões de sinal, e uma vez por sequência', () => {
  const ds = sequencia([500, 500, 500, 500])
  assert.deepEqual(ds.map((d) => d.limparSinal), [false, true, false, false])
  assert.ok(ds.every((d) => d.acao === 'reconectar'))
  // outra queda no meio quebra a sequência: um novo 500 repetido limpa de novo
  const ds2 = sequencia([500, 500, 428, 500, 500])
  assert.deepEqual(ds2.map((d) => d.limparSinal), [false, true, false, false, true])
})

test('408/428/503 e desconhecidos: espera crescente até 30 s', () => {
  for (const codigo of [408, 428, 503, 499, undefined]) {
    const ds = sequencia(Array(8).fill(codigo))
    const esperas = ds.map((d) => d.esperaMs)
    assert.deepEqual(esperas, [2000, 4000, 8000, 16000, 30000, 30000, 30000, 30000], `código ${codigo}`)
    assert.ok(ds.every((d) => !d.trocarVersao && !d.limparSinal))
  }
})

test('jitter: a espera fica entre metade e o total, nunca acima', () => {
  for (const n of [1, 2, 3, 6, 10]) {
    const base = Math.min(2 ** n * 1000, ESPERA_MAX_MS)
    assert.equal(esperaCrescente(n, () => 0), base / 2)
    assert.equal(esperaCrescente(n, () => 1), base)
    const meio = esperaCrescente(n, () => 0.5)
    assert.ok(meio > base / 2 && meio < base)
  }
})

test('401 desloga; 403 e 440 param (como antes); 411 também para (o Baileys trata como fatal)', () => {
  assert.equal(sequencia([401])[0].acao, 'deslogar')
  assert.equal(sequencia([403])[0].acao, 'parar')
  assert.equal(sequencia([440])[0].acao, 'parar')
  assert.equal(sequencia([411])[0].acao, 'parar')
})

test('conectado por mais de ~60 s: a próxima queda começa do zero', () => {
  let estado = estadoInicial()
  for (let i = 0; i < 5; i++) estado = decidirQueda(estado, { codigo: 428, aleatorio: () => 1 }).estado
  assert.equal(estado.tentativas, 5)
  const curta = decidirQueda(estado, { codigo: 428, aleatorio: () => 1, conectadoHaMs: 10_000 })
  assert.equal(curta.estado.tentativas, 6)
  const longa = decidirQueda(estado, { codigo: 428, aleatorio: () => 1, conectadoHaMs: ZERAR_APOS_MS })
  assert.equal(longa.estado.tentativas, 1)
  assert.equal(longa.esperaMs, 2000)
})

test('aviso depois de várias quedas seguidas pelo mesmo motivo, sem parar de tentar', () => {
  const ds = sequencia(Array(AVISAR_APOS + 25).fill(405))
  const avisos = ds.map((d, i) => (d.avisar ? i + 1 : 0)).filter(Boolean)
  assert.deepEqual(avisos, [AVISAR_APOS, AVISAR_APOS + 20])
  assert.ok(ds.every((d) => d.acao === 'reconectar'))
  // motivos alternados não contam como "o mesmo motivo"
  assert.ok(sequencia([408, 428, 408, 428, 408, 428]).every((d) => !d.avisar))
})

test('limparSessoesSinal apaga só as sessões de sinal (creds e chaves ficam)', async () => {
  const arquivos = ['creds.json', 'session-123_1.0.json', 'session-123_1.0.json.bak', 'pre-key-1.json', 'app-state-sync-key-x.json', 'figsom-versao.json']
  for (const f of arquivos) fs.writeFileSync(path.join(dir, f), '{}')
  assert.equal(await limparSessoesSinal(dir), 2)
  assert.deepEqual(fs.readdirSync(dir).sort(), ['app-state-sync-key-x.json', 'creds.json', 'figsom-versao.json', 'pre-key-1.json'])
  assert.equal(await limparSessoesSinal(path.join(dir, 'nao-existe')), 0)
})

// ---------- versão do WhatsApp Web ----------
const WEB = [2, 3000, 1057928458]
const BAILEYS = [2, 3000, 1057620564]
const EMBUTIDA = [2, 3000, 1043857760]
const ok = (version) => mock.fn(async () => ({ version, isLatest: true }))
const reserva = () => mock.fn(async () => ({ version: EMBUTIDA, isLatest: false, error: new Error('fetch failed') }))
const falha = () => mock.fn(async () => { throw new Error('ENOTFOUND') })
const nunca = () => mock.fn(() => new Promise(() => {}))
const escolha = (buscas, extra = {}) => new EscolhaVersao({ pasta: dir, buscas, embutida: EMBUTIDA, prazoMs: 50, ...extra })

test('versão: prefere a do WhatsApp Web, depois a do Baileys', async () => {
  assert.deepEqual(await escolha({ web: ok(WEB), baileys: ok(BAILEYS) }).escolher(), { versao: WEB, origem: 'web', buscou: true, falhas: [] })
  const r = await escolha({ web: falha(), baileys: ok(BAILEYS) }).escolher()
  assert.deepEqual([r.versao, r.origem], [BAILEYS, 'baileys'])
  assert.deepEqual(r.falhas.map((f) => f.origem), ['web'])
})

test('versão: isLatest false (a reserva calada do Baileys) não vale', async () => {
  const r = await escolha({ web: reserva(), baileys: reserva() }).escolher()
  assert.deepEqual([r.versao, r.origem], [EMBUTIDA, 'embutida'])
  assert.equal(r.falhas.length, 2)
})

test('versão: busca que falha ou trava usa a última que conectou antes da embutida', async () => {
  const v = escolha({ web: nunca(), baileys: falha() })
  await v.lembrarQueConectou(BAILEYS, 'baileys')
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, ARQ_VERSAO), 'utf8')).versao, BAILEYS)
  const r = await v.escolher()
  assert.deepEqual([r.versao, r.origem], [BAILEYS, 'salva'])
  assert.match(r.falhas[0].motivo, /tempo esgotado/)
})

test('versão: reconexões comuns reaproveitam a busca; buscarDeNovo busca outra vez', async () => {
  const web = ok(WEB)
  const v = escolha({ web, baileys: ok(BAILEYS) })
  await v.escolher()
  const r = await v.escolher()
  assert.equal(r.buscou, false)
  assert.equal(web.mock.callCount(), 1)
  await v.escolher({ buscarDeNovo: true })
  assert.equal(web.mock.callCount(), 2)
})

test('versão: a busca guardada vence depois de algumas horas', async () => {
  let agora = 0
  const web = ok(WEB)
  const v = escolha({ web, baileys: ok(BAILEYS) }, { agora: () => agora, validadeMs: 1000 })
  await v.escolher()
  agora = 2000
  await v.escolher()
  assert.equal(web.mock.callCount(), 2)
})

test('versão: se nenhuma fonte respondeu, tenta buscar de novo depois de poucos minutos', async () => {
  let agora = 0
  const web = falha()
  const v = escolha({ web, baileys: falha() }, { agora: () => agora })
  await v.escolher()
  agora = 4 * 60 * 1000
  await v.escolher()
  assert.equal(web.mock.callCount(), 1)
  agora = 6 * 60 * 1000
  await v.escolher()
  assert.equal(web.mock.callCount(), 2)
})

test('versão: sem busca, a embutida mais nova passa na frente de uma salva antiga', async () => {
  const v = escolha({ web: falha(), baileys: falha() }, { embutida: BAILEYS })
  await v.lembrarQueConectou(EMBUTIDA, 'web') // conectou numa versão antiga, antes de atualizar o figsom
  const r = await v.escolher()
  assert.deepEqual([r.versao, r.origem], [BAILEYS, 'embutida'])
})

test('versão: 405 repetido troca de versão em vez de repetir a mesma', async () => {
  const v = escolha({ web: ok(WEB), baileys: ok(BAILEYS) })
  await v.lembrarQueConectou([2, 3000, 1050000000], 'web')
  const usadas = []
  for (let i = 0; i < 4; i++) {
    const { versao, origem } = await v.escolher({ buscarDeNovo: true })
    usadas.push(origem)
    v.marcarRecusada(versao) // o WhatsApp respondeu 405
  }
  assert.deepEqual(usadas, ['web', 'baileys', 'salva', 'embutida'])
  // todas recusadas: tenta a melhor de novo, sem travar
  const r = await v.escolher({ buscarDeNovo: true })
  assert.deepEqual(r.versao, WEB)
  assert.match(r.origem, /todas recusadas/)
  // uma conectou: as recusas são esquecidas
  await v.lembrarQueConectou(WEB, 'web')
  assert.equal((await v.escolher()).origem, 'web')
})

// ---------- registro de conexão ----------
test('registro: uma linha por evento, sem número, conta ou pasta do usuário', () => {
  const linha = formatarLinha('queda', {
    codigo: 405, motivo: 'Connection Failure 5511999998888:12@s.whatsapp.net C:\\Users\\fulano\\figsom', versao: WEB, origem: 'web',
    nome: 'Ana', numero: '5511999998888', // campos desconhecidos são ignorados
  }, new Date('2026-12-09T12:00:00Z'))
  assert.equal(linha, '2026-12-09T12:00:00.000Z queda codigo=405 motivo="Connection Failure <id> ~\\\\figsom" versao=2.3000.1057928458 origem=web\n')
  assert.ok(!/5511|fulano|Ana/.test(linha))
  assert.equal(limparIds('ligou +55 11 99999-8888 e 123456789012345@lid'), 'ligou <numero> e <id>')
})

test('registro: gira em ~200 KB guardando 1 arquivo antigo', () => {
  const arq = path.join(dir, 'sub', 'figsom-conexao.log')
  const reg = new RegistroConexao(arq, { limite: 300 })
  for (let i = 0; i < 20; i++) reg.registrar('queda', { codigo: 428, detalhe: `tentativa ${i}` })
  assert.ok(fs.statSync(arq).size <= 300 + 100)
  assert.ok(fs.existsSync(arq + '.1'))
  assert.deepEqual(fs.readdirSync(path.dirname(arq)).sort(), ['figsom-conexao.log', 'figsom-conexao.log.1'])
  assert.match(fs.readFileSync(arq, 'utf8'), /tentativa 19/)
})

test('registro: rotação que falha (EPERM no Windows) não para o registro nem apaga o .1', () => {
  const arq = path.join(dir, 'figsom-conexao.log')
  fs.writeFileSync(arq + '.1', 'antigo\n')
  const reg = new RegistroConexao(arq, { limite: 100 })
  reg.renomear = () => { throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' }) }
  for (let i = 0; i < 10; i++) reg.registrar('queda', { detalhe: `linha ${i}` })
  assert.match(fs.readFileSync(arq, 'utf8'), /linha 9/)
  assert.equal(fs.readFileSync(arq + '.1', 'utf8'), 'antigo\n')
})

test('registro: pasta inacessível não derruba nada', () => {
  const arq = path.join(dir, 'arquivo')
  fs.writeFileSync(arq, 'x')
  assert.doesNotThrow(() => new RegistroConexao(path.join(arq, 'dentro', 'log')).registrar('queda'))
})

// ---------- bot com socket falso ----------
function botFalso({ creds = { me: { id: '5500000000000:7@s.whatsapp.net' } } } = {}) {
  const authDir = path.join(dir, 'auth')
  fs.mkdirSync(authDir, { recursive: true })
  fs.writeFileSync(path.join(authDir, 'creds.json'), JSON.stringify(creds))
  fs.writeFileSync(path.join(authDir, 'figsom-vinculo.json'), '{}')
  const bot = new FigsomBot({ authDir, memesDir: path.join(dir, 'memes'), registroConexao: path.join(dir, 'figsom-conexao.log') })
  bot.versoes = new EscolhaVersao({ pasta: authDir, buscas: { web: ok(WEB), baileys: ok(BAILEYS) }, embutida: EMBUTIDA, prazoMs: 50 })
  const sockets = []
  bot.criarSocket = mock.fn((config) => {
    const sock = {
      ev: new EventEmitter(), config, end: mock.fn(), logout: mock.fn(async () => {}),
      authState: { creds: config.auth.creds }, user: { id: '5500000000000:7@s.whatsapp.net', name: 'Ana' },
    }
    sockets.push(sock)
    return sock
  })
  const logs = []
  bot.on('log', (l) => logs.push(l))
  return { bot, sockets, logs }
}
// espera o bot terminar o que começou (leituras de arquivo etc.), sem depender de timers
const ate = async (condicao) => { for (let i = 0; i < 200 && !condicao(); i++) await new Promise((r) => setImmediate(r)) }
const abrir = async (sock) => { sock.ev.emit('connection.update', { connection: 'open' }); await new Promise((r) => setImmediate(r)) }
const fechar = async (sock, statusCode) => {
  sock.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { message: 'Connection Failure', output: { statusCode } } } })
  await new Promise((r) => setImmediate(r))
}

test('reconectar agora estando conectado: derruba o socket e conecta de novo com a sessão guardada', async () => {
  const { bot, sockets } = botFalso()
  await bot.start()
  await abrir(sockets[0])
  assert.equal(bot.status, 'conectado')
  assert.deepEqual(sockets[0].config.version, WEB)
  assert.equal(await bot.reconectarAgora(), true)
  assert.equal(sockets[0].end.mock.callCount(), 1)
  assert.equal(sockets.length, 2)
  assert.equal(sockets[1].config.auth.creds.me.id, '5500000000000:7@s.whatsapp.net') // mesma sessão: sem QR
  assert.ok(fs.existsSync(path.join(bot.authDir, 'creds.json')))
  // o socket antigo fechando depois não agenda reconexão nem muda o status
  await fechar(sockets[0], 428)
  assert.equal(bot.timerReconexao, null)
  await abrir(sockets[1])
  assert.equal(bot.status, 'conectado')
  assert.match(fs.readFileSync(path.join(dir, 'figsom-conexao.log'), 'utf8'), /reconectar-agora detalhe=usuario/)
})

test('reconectar agora enquanto reconecta pula a espera', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const { bot, sockets } = botFalso()
  await bot.start()
  await fechar(sockets[0], 428)
  for (let i = 0; i < 4; i++) {
    bot.conexao = decidirQueda(bot.conexao, { codigo: 428 }).estado // já tinha caído várias vezes
  }
  assert.equal(bot.status, 'reconectando')
  assert.ok(bot.timerReconexao)
  await bot.reconectarAgora()
  assert.equal(bot.timerReconexao, null)
  assert.equal(sockets.length, 2)
  assert.equal(bot.conexao.tentativas, 0) // a espera recomeça do começo
  mock.timers.tick(60_000)
  assert.equal(sockets.length, 2) // a reconexão agendada não roda mais
})

test('reconectar agora não faz nada pausado', async () => {
  const { bot, sockets } = botFalso()
  await bot.pausar()
  assert.equal(await bot.reconectarAgora(), false)
  assert.equal(sockets.length, 0)
})

test('reconectar agora não faz nada sem conta vinculada (primeira conexão: só geraria outro QR)', async () => {
  const { bot, sockets } = botFalso({ creds: {} })
  await bot.start()
  assert.equal(bot.status, 'iniciando')
  assert.equal(bot.vinculado, false)
  assert.equal(await bot.reconectarAgora(), false)
  assert.equal(sockets.length, 1)
})

test('reconectar agora fica recusado enquanto limpa as sessões de sinal', async () => {
  const { bot, sockets } = botFalso()
  await bot.start()
  await abrir(sockets[0])
  bot.limpandoSinal = true
  assert.equal(await bot.reconectarAgora(), false)
  bot.limpandoSinal = false
  assert.equal(await bot.reconectarAgora(), true)
})

test('voltando da suspensão reaproveita a versão; o botão busca de novo', async () => {
  const { bot, sockets } = botFalso()
  await bot.start()
  await abrir(sockets[0])
  await bot.reconectarAgora('suspensao')
  assert.equal(bot.versoes.buscas.web.mock.callCount(), 1)
  await bot.reconectarAgora('usuario')
  assert.equal(bot.versoes.buscas.web.mock.callCount(), 2)
  assert.equal(sockets.length, 3)
})

test('405 no bot: a próxima tentativa usa outra versão', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const { bot, sockets } = botFalso()
  await bot.start()
  await fechar(sockets[0], 405)
  mock.timers.tick(ESPERA_MAX_MS)
  await ate(() => sockets.length === 2)
  assert.equal(sockets.length, 2)
  assert.deepEqual(sockets[0].config.version, WEB)
  assert.deepEqual(sockets[1].config.version, BAILEYS)
  await abrir(sockets[1])
  const reg = fs.readFileSync(path.join(dir, 'figsom-conexao.log'), 'utf8')
  assert.match(reg, /queda codigo=405 motivo="Connection Failure" acao=reconectar espera=\d+ms tentativa=1 versao=2\.3000\.1057928458 origem=web/)
  assert.match(reg, /conectado versao=2\.3000\.1057620564 origem=baileys/)
})

test('500 repetido no bot limpa as sessões de sinal e avisa', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const { bot, sockets, logs } = botFalso()
  fs.writeFileSync(path.join(bot.authDir, 'session-1_1.0.json'), '{}')
  await bot.start()
  await fechar(sockets[0], 500)
  assert.ok(fs.existsSync(path.join(bot.authDir, 'session-1_1.0.json')))
  await bot.reconectarAgora()
  await fechar(sockets[1], 500)
  await ate(() => logs.some((l) => /sessões de criptografia/.test(l.texto)))
  assert.ok(!fs.existsSync(path.join(bot.authDir, 'session-1_1.0.json')))
  assert.ok(fs.existsSync(path.join(bot.authDir, 'creds.json')))
  assert.ok(logs.some((l) => /sessões de criptografia/.test(l.texto)))
})

test('várias quedas seguidas pelo mesmo motivo: aviso com o código e o significado', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const { bot, logs } = botFalso()
  bot.start = mock.fn(async () => {})
  for (let i = 0; i < AVISAR_APOS; i++) await bot.aoFechar({ error: { output: { statusCode: 503 } } }, bot.geracao)
  const aviso = logs.find((l) => l.nivel === 'erro')
  assert.match(aviso.texto, /4 vezes seguidas com o código 503: o serviço do WhatsApp está fora do ar/)
  assert.equal(bot.status, 'reconectando')
})

test('start que falha (EBUSY) vira mais uma tentativa com espera, sem ficar parado em "Conectando…"', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const { bot, sockets, logs } = botFalso()
  const original = bot.carregarSessao
  let chamadas = 0
  bot.carregarSessao = async (pasta) => {
    if (++chamadas === 1) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' })
    return original(pasta)
  }
  await bot.start() // não lança
  assert.equal(bot.status, 'reconectando')
  assert.ok(bot.timerReconexao)
  assert.ok(logs.some((l) => /Não consegui iniciar a conexão: EBUSY/.test(l.texto)))
  mock.timers.tick(ESPERA_MAX_MS)
  await ate(() => sockets.length === 1)
  assert.equal(chamadas, 2)
  assert.equal(sockets.length, 1)
})

// ---------- corridas e casos de parada ----------
const adiada = () => {
  let resolver, rejeitar
  const promessa = new Promise((r, j) => { resolver = r; rejeitar = j })
  return { promessa, resolver, rejeitar }
}

test('Desconectar: Reconectar agora e a volta da suspensão no meio do logout são recusados', async () => {
  const { bot, sockets } = botFalso()
  await bot.start()
  await abrir(sockets[0])
  const lento = adiada()
  sockets[0].logout = mock.fn(() => lento.promessa)
  const saindo = bot.logout()
  assert.equal(bot.status, 'desconectando') // antes do primeiro await
  assert.equal(await bot.reconectarAgora('usuario'), false)
  assert.equal(await bot.reconectarAgora('suspensao'), false)
  lento.resolver()
  await saindo
  assert.equal(bot.status, 'deslogado')
  assert.equal(sockets.length, 1) // nenhum socket novo subiu com a sessão que foi apagada
  assert.equal(fs.existsSync(bot.authDir), false)
})

test('401 (desconectado pelo celular): Reconectar agora no meio é recusado', async () => {
  const { bot, sockets } = botFalso()
  await bot.start()
  await abrir(sockets[0])
  const lento = adiada()
  const apagar = bot.apagarSessao.bind(bot)
  bot.apagarSessao = async () => { await lento.promessa; return apagar() }
  await fechar(sockets[0], 401)
  assert.equal(bot.status, 'desconectando')
  assert.equal(await bot.reconectarAgora(), false)
  lento.resolver()
  await ate(() => bot.status === 'deslogado')
  assert.equal(bot.status, 'deslogado')
  assert.equal(sockets.length, 1)
})

test('start velho que falha depois de um mais novo não mexe na conexão nova', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const { bot, sockets } = botFalso()
  const original = bot.carregarSessao
  const travado = adiada()
  let chamadas = 0
  bot.carregarSessao = async (pasta) => (++chamadas === 1 ? travado.promessa : original(pasta))
  const velho = bot.start()
  await bot.start()
  await abrir(sockets[0])
  travado.rejeitar(Object.assign(new Error('EPERM'), { code: 'EPERM' }))
  await velho
  assert.equal(bot.status, 'conectado')
  assert.equal(bot.sock, sockets[0])
  assert.equal(bot.timerReconexao, null)
  // queda atrasada de um socket velho também não zera o socket atual
  await bot.aoFechar({ error: { output: { statusCode: 428 } } }, bot.geracao - 1, { velho: true })
  assert.equal(bot.sock, sockets[0])
  assert.equal(bot.timerReconexao, null)
  assert.equal(sockets.length, 1)
})

test('sessão ilegível (AuthFileCorruptError): para e explica, sem apagar nem reagendar; Desconectar resolve', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const { bot, sockets, logs } = botFalso()
  bot.carregarSessao = async () => { throw new AuthFileCorruptError(path.join(bot.authDir, 'creds.json'), new SyntaxError('Unexpected end of JSON input')) }
  await bot.start()
  assert.equal(bot.status, 'sessao-ilegivel')
  assert.equal(bot.timerReconexao, null)
  assert.equal(sockets.length, 0)
  assert.ok(fs.existsSync(path.join(bot.authDir, 'creds.json'))) // nada apagado sozinho
  assert.match(logs.at(-1).texto, /Desconectar conta/)
  assert.equal(await bot.reconectarAgora(), false)
  mock.timers.tick(60_000)
  assert.equal(sockets.length, 0)
  await bot.logout()
  assert.equal(bot.status, 'deslogado')
  assert.equal(fs.existsSync(bot.authDir), false)
  assert.match(logs.at(-1).texto, /Aparelhos conectados/) // não dá pra saber se avisou o WhatsApp
  assert.match(fs.readFileSync(path.join(dir, 'figsom-conexao.log'), 'utf8'), /sessao-ilegivel motivo=creds\.json/)
})

test('515 dentro do bot: reconecta na hora, sem espera', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const { bot, sockets, logs } = botFalso()
  await bot.start()
  await abrir(sockets[0])
  await fechar(sockets[0], 515)
  assert.equal(bot.status, 'reconectando')
  assert.ok(logs.some((l) => /pediu pra reiniciar/.test(l.texto)))
  mock.timers.tick(0)
  await ate(() => sockets.length === 2)
  assert.equal(sockets.length, 2)
  assert.equal(bot.conexao.tentativas, 0)
})

test('411 dentro do bot: para, com mensagem própria', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  const { bot, sockets, logs } = botFalso()
  await bot.start()
  await fechar(sockets[0], 411)
  assert.equal(bot.status, 'parado')
  assert.equal(bot.timerReconexao, null)
  assert.match(logs.at(-1).texto, /\(411\)/)
})
