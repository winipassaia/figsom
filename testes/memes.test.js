// Pasta de memes: nomes que o comando consegue chamar, busca sem diferenciar maiúsculas e a lista da biblioteca.
import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  higienizarNome, nomeDoTitulo, nomeLivre, nomeAmbiguo, separarExtensao, acharArquivo, listarBiblioteca,
  IMAGEM, VIDEO,
} from '../src/memes.js'
import { interpretarComando } from '../src/comandos.js'

let dir
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figsom-teste-')) })
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))
const criar = (...nomes) => nomes.forEach((n) => fs.writeFileSync(path.join(dir, n), ''))

test('nome que o comando leria como trecho ou opção ganha o prefixo "video-"', () => {
  assert.equal(higienizarNome('7 8'), 'video-7-8')
  assert.equal(higienizarNome('2024-05'), 'video-2024-05')
  assert.equal(higienizarNome('Ajustar'), 'video-ajustar')
  assert.equal(higienizarNome('inteiro'), 'video-inteiro')
  assert.equal(nomeDoTitulo({ title: '7 8' }), 'video-7-8')
  assert.equal(nomeDoTitulo({ title: '10 9' }), 'video-10-9')
  // nomes comuns não mudam (só um número, ou número com palavra)
  assert.equal(higienizarNome('7'), '7')
  assert.equal(higienizarNome('7 8 gatos'), '7-8-gatos')
  assert.equal(higienizarNome('Gato Bravo!'), 'gato-bravo')
})

test('todo nome gerado pode ser chamado com !criar (o comando devolve o nome inteiro, sem trecho nem opção)', () => {
  for (const titulo of ['7 8', '10 9', '2024-05', 'ajustar', 'Inteiro', '1,5 4', '3']) {
    const nome = nomeDoTitulo({ title: titulo })
    assert.ok(!nomeAmbiguo(nome), nome)
    const cmd = interpretarComando(`!criar ${nome}`)
    assert.equal(cmd.nome, nome, titulo)
    assert.equal(cmd.opcoes.inicio, undefined, titulo)
    assert.equal(cmd.erro, undefined, titulo)
  }
})

test('nomeLivre não gera "7-2" (que o comando leria como trecho)', async () => {
  criar('7.mp4', 'gato.mp4')
  assert.equal(await nomeLivre(dir, '7'), 'video-7-2')
  assert.equal(await nomeLivre(dir, 'gato'), 'gato-2')
  criar('gato-2.gif')
  assert.equal(await nomeLivre(dir, 'GATO'), 'GATO-3')
  assert.equal(await nomeLivre(dir, 'novo'), 'novo')
})

test('separarExtensao: só tira extensão de tipo conhecido', () => {
  assert.deepEqual(separarExtensao('Gato.MP4'), { base: 'Gato', ext: '.mp4' })
  assert.deepEqual(separarExtensao('foto.jpeg'), { base: 'foto', ext: '.jpeg' })
  assert.deepEqual(separarExtensao('gato'), { base: 'gato', ext: null })
  assert.deepEqual(separarExtensao('v1.2'), { base: 'v1.2', ext: null })
  assert.deepEqual(separarExtensao('v1.2.mp3'), { base: 'v1.2', ext: '.mp3' })
})

test('acharArquivo: sem diferenciar maiúsculas; o nome exato ganha de um que só difere na caixa', async () => {
  criar('Gato.mp4', 'gato.mp4', 'Cão.PNG')
  // no Windows e no macOS os dois nomes são o mesmo arquivo; só em sistemas que diferenciam a caixa sobram dois
  const doisArquivos = fs.readdirSync(dir).filter((f) => f.toLowerCase() === 'gato.mp4').length === 2
  assert.equal(path.basename(await acharArquivo(dir, 'gato', VIDEO)).toLowerCase(), 'gato.mp4')
  if (doisArquivos) {
    assert.equal(path.basename(await acharArquivo(dir, 'gato', VIDEO)), 'gato.mp4')
    assert.equal(path.basename(await acharArquivo(dir, 'Gato', VIDEO)), 'Gato.mp4')
  }
  assert.ok(await acharArquivo(dir, 'GATO', VIDEO)) // nenhum exato: acha o que tiver
  assert.equal(path.basename(await acharArquivo(dir, 'cão', IMAGEM)), 'Cão.PNG')
  assert.equal(await acharArquivo(dir, 'gato', IMAGEM), null)
  assert.equal(await acharArquivo(path.join(dir, 'nao-existe'), 'gato', VIDEO), null)
})

test('listarBiblioteca: imagem e GIF entram e são usáveis; áudio sozinho não', async () => {
  criar('a.mp4', 'b.gif', 'c.png', 'd.JPG', 'e.jpeg', 'f.webp', 'g.mp3', 'c.mp3', '.h.png', 'nota.txt')
  const lista = Object.fromEntries((await listarBiblioteca(dir)).map((i) => [i.nome, i]))
  assert.deepEqual(Object.keys(lista).sort(), ['a', 'b', 'c', 'd', 'e', 'f', 'g'])
  assert.deepEqual([lista.a.tipo, lista.b.tipo, lista.c.tipo, lista.d.tipo, lista.f.tipo, lista.g.tipo], ['video', 'video', 'imagem', 'imagem', 'webp', 'audio'])
  assert.deepEqual(['a', 'b', 'c', 'd', 'e', 'f'].map((n) => lista[n].usavel), [true, true, true, true, true, true])
  assert.equal(lista.g.usavel, false)
  assert.equal(lista.c.audioSeparado, true) // imagem com áudio do mesmo nome: figurinha parada com som
  assert.equal(lista.a.audioSeparado, false)
  // o formato do retorno que a tela usa continua o mesmo
  for (const i of Object.values(lista)) assert.deepEqual(Object.keys(i).sort(), ['audioSeparado', 'mtimeMs', 'nome', 'tipo', 'usavel'])
})
