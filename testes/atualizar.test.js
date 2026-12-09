// Aviso de versão nova: comparar versões, ler as notas (sem HTML), escolher o modo e os estados. Sem rede.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import {
  versaoMaior, modoAtualizacao, recortarNovidades, lerMarkdown, lerRelease, criarAtualizador, LIMITE_NOVIDADES,
} from '../app/atualizar.js'

test('só versão estritamente maior conta', () => {
  assert.equal(versaoMaior('v1.2.0', '1.1.1'), true)
  assert.equal(versaoMaior('1.10.0', '1.9.9'), true)
  assert.equal(versaoMaior('2.0.0', '1.9.9'), true)
  for (const nao of ['1.1.1', '1.1.0', '0.9.0', '1.2.0-beta.1', 'v1.2', 'lixo', undefined]) {
    assert.equal(versaoMaior(nao, '1.1.1'), false, String(nao))
  }
})

test('só o instalador do Windows e o AppImage se atualizam', () => {
  const modo = (plataforma, env = {}, empacotado = true) => modoAtualizacao({ plataforma, env, empacotado })
  assert.equal(modo('win32'), 'atualiza')
  assert.equal(modo('win32', { PORTABLE_EXECUTABLE_FILE: 'C:\\figsom.exe' }), 'portatil')
  assert.equal(modo('linux', { APPIMAGE: '/tmp/figsom.AppImage' }), 'atualiza')
  assert.equal(modo('linux'), 'deb')
  assert.equal(modo('darwin'), 'so-aviso')
  assert.equal(modo('win32', {}, false), 'so-aviso')
})

test('das notas ficam só as novidades, com tamanho limitado', () => {
  const { texto, cortado } = recortarNovidades('## Novidades\r\n\r\n- uma<br>\r\n<!-- x -->\r\n## Qual arquivo baixar?\r\n| a |\r\n<sub>FFmpeg</sub>')
  assert.equal(texto, '## Novidades\n\n- uma')
  assert.equal(cortado, false)
  const longo = recortarNovidades('- item\n'.repeat(2000))
  assert.equal(longo.cortado, true)
  assert.ok(longo.texto.length <= LIMITE_NOVIDADES && longo.texto.endsWith('- item'))
  assert.equal(recortarNovidades(null).texto, '')
})

test('markdown vira blocos: título, lista, parágrafo, negrito e código', () => {
  const [titulo, lista, paragrafo] = lerMarkdown('## Novidades\n\n- **Novo: `!fig`** funciona\n  em duas linhas\n- outro\n\n> aviso')
  assert.deepEqual(titulo, { tipo: 'titulo', partes: [{ t: 'texto', v: 'Novidades' }] })
  assert.equal(lista.itens.length, 2)
  assert.deepEqual(lista.itens[0][0], { t: 'forte', partes: [{ t: 'texto', v: 'Novo: ' }, { t: 'codigo', v: '!fig' }] })
  assert.deepEqual(lista.itens[0][1], { t: 'texto', v: ' funciona em duas linhas' })
  assert.deepEqual(paragrafo, { tipo: 'paragrafo', partes: [{ t: 'texto', v: 'aviso' }] })
})

test('link só do GitHub; HTML nunca vira outra coisa além de texto', () => {
  const [p] = lerMarkdown('[ok](https://github.com/a/b) [fora](https://github.com.mal.com/x) [js](javascript:alert) [http](http://github.com/x) <img src=x onerror=alert>')
  assert.deepEqual(p.partes.filter((x) => x.t === 'link'), [{ t: 'link', v: 'ok', url: 'https://github.com/a/b' }])
  assert.ok(p.partes.every((x) => ['texto', 'link'].includes(x.t)))
  assert.match(p.partes.map((x) => x.v).join(''), /fora js http <img src=x onerror=alert>/)
  const [semImagem] = lerMarkdown('antes ![foto](https://exemplo.com/x.png)depois')
  assert.deepEqual(semImagem.partes, [{ t: 'texto', v: 'antes depois' }])
})

test('release: endereço montado aqui; rascunho e pré-lançamento ficam de fora', () => {
  const r = lerRelease({ tag_name: 'v1.2.0', html_url: 'https://mal.com', body: 'oi' })
  assert.equal(r.url, 'https://github.com/winipassaia/figsom/releases/tag/v1.2.0')
  assert.equal(lerRelease({ tag_name: 'v1.2.0', draft: true }), null)
  assert.equal(lerRelease({ tag_name: 'v1.2.0', prerelease: true }), null)
  assert.equal(lerRelease({ tag_name: 'nightly' }), null)
})

function montar({ modo = 'atualiza', ligado = true, tag = 'v1.2.0', falhaDownload } = {}) {
  const chamadas = []
  const updater = Object.assign(new EventEmitter(), {
    checkForUpdates: async () => ({ updateInfo: { version: '1.2.0' } }),
    downloadUpdate: async () => {
      chamadas.push('baixou')
      if (falhaDownload) throw Object.assign(new Error('x'), { code: falhaDownload })
      updater.emit('download-progress', { percent: 42.7 })
    },
    quitAndInstall: (...a) => chamadas.push(['instalou', ...a]),
  })
  const progresso = []
  const atualizador = criarAtualizador({
    versaoAtual: '1.1.1',
    modo,
    ativo: () => ligado,
    buscar: async () => {
      chamadas.push('buscou')
      return { ok: true, text: async () => JSON.stringify({ tag_name: tag, body: '- a' }) }
    },
    carregarUpdater: async () => updater,
    mudou: (a) => progresso.push(a.progresso),
    registrar: () => {},
    antesDeInstalar: async () => { chamadas.push('encerrou') },
    falhouInstalar: () => chamadas.push('religou'),
  })
  return { atualizador, updater, chamadas, progresso }
}

test('achar a versão nova não baixa nada; baixar e instalar só a pedido', async () => {
  const { atualizador, updater, chamadas, progresso } = montar()
  await atualizador.instalar()
  await atualizador.verificar()
  assert.equal(atualizador.estado().estado, 'disponivel')
  assert.deepEqual(chamadas, ['buscou'])
  await atualizador.baixar()
  assert.equal(atualizador.estado().estado, 'pronta')
  assert.ok(progresso.includes(42))
  assert.equal(updater.autoDownload, false)
  assert.equal(updater.autoInstallOnAppQuit, false)
  await atualizador.instalar()
  assert.deepEqual(chamadas.slice(1), ['baixou', 'encerrou', ['instalou', true, true]])
  updater.emit('error', new Error('instalador sumiu'))
  assert.equal(atualizador.estado().estado, 'erro')
  assert.equal(chamadas.at(-1), 'religou')
})

test('portátil e deb só avisam; aviso desligado não usa a rede; versão igual não avisa', async () => {
  const portatil = montar({ modo: 'portatil' })
  await portatil.atualizador.verificar()
  await portatil.atualizador.baixar()
  assert.equal(portatil.atualizador.estado().estado, 'disponivel')
  assert.deepEqual(portatil.chamadas, ['buscou'])
  const desligado = montar({ ligado: false })
  await desligado.atualizador.verificar()
  assert.deepEqual(desligado.chamadas, [])
  const igual = montar({ tag: 'v1.1.1' })
  await igual.atualizador.verificar()
  assert.equal(igual.atualizador.estado().estado, 'nenhuma')
})

test('arquivo que não confere vira erro com motivo', async () => {
  const { atualizador } = montar({ falhaDownload: 'ERR_CHECKSUM_MISMATCH' })
  await atualizador.verificar()
  await atualizador.baixar()
  assert.equal(atualizador.estado().estado, 'erro')
  assert.match(atualizador.estado().motivo, /não confere/)
  await atualizador.verificar() // a checagem de 12 h não apaga o erro da mesma versão
  assert.equal(atualizador.estado().estado, 'erro')
})
