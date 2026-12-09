// Aviso de versão nova e atualização pelo GitHub. Nada é baixado nem instalado sem clique.
// Não importa o Electron: o main.js injeta a rede e o electron-updater, e os testes injetam falsos.

const REPO = 'winipassaia/figsom'
export const URL_API = `https://api.github.com/repos/${REPO}/releases/latest`
const LIMITE_RESPOSTA = 500_000
export const LIMITE_NOVIDADES = 5000

// "v1.2.0" → [1, 2, 0]; qualquer outra coisa (pré-lançamento inclusive) → null
export function lerVersao(texto) {
  const m = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(String(texto ?? ''))
  return m ? m.slice(1).map(Number) : null
}

export function versaoMaior(nova, atual) {
  const a = lerVersao(nova)
  const b = lerVersao(atual)
  if (!a || !b) return false
  const i = a.findIndex((n, k) => n !== b[k])
  return i >= 0 && a[i] > b[i]
}

// 'atualiza' (instalador do Windows e AppImage) ou só o aviso com o link da release
export function modoAtualizacao({ plataforma, empacotado, env }) {
  if (!empacotado) return 'so-aviso'
  if (plataforma === 'win32') return env.PORTABLE_EXECUTABLE_FILE ? 'portatil' : 'atualiza'
  if (plataforma === 'linux') return env.APPIMAGE ? 'atualiza' : 'deb'
  return 'so-aviso'
}

// Do corpo da release, só as novidades: sem a tabela de download, o rodapé e as tags soltas
export function recortarNovidades(corpo) {
  let t = String(corpo ?? '').replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '')
  const tabela = t.search(/^#{1,6}[ \t]*Qual arquivo\b/im)
  if (tabela >= 0) t = t.slice(0, tabela)
  t = t.replace(/<sub>[\s\S]*?<\/sub>/gi, '').replace(/<\/?(?:sub|sup|br|details|summary)\b[^>]*>/gi, '').trim()
  if (t.length <= LIMITE_NOVIDADES) return { texto: t, cortado: false }
  const fim = t.lastIndexOf('\n', LIMITE_NOVIDADES)
  return { texto: t.slice(0, fim > 0 ? fim : LIMITE_NOVIDADES).trim(), cortado: true }
}

// ---------- markdown ----------
// O texto vem da rede. Vira uma árvore de blocos (nunca HTML); a tela monta com createTextNode.
function linkDoGithub(url) {
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.hostname === 'github.com' && !u.username && !u.password ? u.href : null
  } catch {
    return null
  }
}

function lerTrechos(texto) {
  const partes = []
  const marcas = /`([^`]+)`|\*\*(.+?)\*\*|\[([^[\]]*)\]\(([^()\s]+)\)/g
  let fim = 0
  const solto = (t) => t && partes.push({ t: 'texto', v: t })
  for (const m of texto.matchAll(marcas)) {
    solto(texto.slice(fim, m.index))
    fim = m.index + m[0].length
    if (m[1] !== undefined) partes.push({ t: 'codigo', v: m[1] })
    else if (m[2] !== undefined) partes.push({ t: 'forte', partes: lerTrechos(m[2]) })
    else {
      const rotulo = m[3].replace(/\*\*|`/g, '')
      const url = linkDoGithub(m[4])
      if (url) partes.push({ t: 'link', v: rotulo, url })
      else solto(rotulo)
    }
  }
  solto(texto.slice(fim))
  return partes
}

export function lerMarkdown(texto) {
  const blocos = []
  let aberto = null // parágrafo ou lista que ainda recebe linhas
  for (const linha of String(texto ?? '').replace(/!\[[^[\]]*\]\([^()\s]*\)/g, '').split(/\r?\n/)) {
    const titulo = /^ {0,3}#{1,6}\s+(.*)$/.exec(linha)
    const item = /^\s*(?:[-*+]|\d{1,3}\.)\s+(.*)$/.exec(linha)
    if (!linha.trim() || /^\s*([-*_])(?:\s*\1){2,}\s*$/.test(linha)) {
      aberto = null
    } else if (titulo) {
      blocos.push({ tipo: 'titulo', texto: titulo[1] })
      aberto = null
    } else if (item) {
      if (aberto?.tipo !== 'lista') blocos.push((aberto = { tipo: 'lista', itens: [] }))
      aberto.itens.push(item[1])
    } else if (aberto?.tipo === 'lista' && /^\s/.test(linha)) {
      aberto.itens[aberto.itens.length - 1] += ` ${linha.trim()}`
    } else {
      const t = linha.replace(/^\s*>\s?/, '').trim()
      if (aberto?.tipo === 'paragrafo') aberto.texto += ` ${t}`
      else blocos.push((aberto = { tipo: 'paragrafo', texto: t }))
    }
  }
  return blocos.map((b) => (b.tipo === 'lista'
    ? { tipo: 'lista', itens: b.itens.map(lerTrechos) }
    : { tipo: b.tipo, partes: lerTrechos(b.texto) }))
}

export function lerRelease(dados) {
  const v = lerVersao(dados?.tag_name)
  if (!v || dados.draft || dados.prerelease) return null
  const versao = v.join('.')
  const { texto, cortado } = recortarNovidades(dados.body)
  // o endereço é montado aqui, não copiado da resposta
  return { versao, url: `https://github.com/${REPO}/releases/tag/v${versao}`, novidades: lerMarkdown(texto), cortado }
}

function motivoDoErro(e) {
  const texto = `${e?.code ?? ''} ${e?.message ?? ''}`
  if (/CHECKSUM|sha512/i.test(texto)) return 'O arquivo baixado não confere com o esperado, então não vou instalar. Baixe pela página da release.'
  if (/CHANNEL_FILE_NOT_FOUND|latest(-linux)?\.yml/i.test(texto)) return 'Essa release ainda não tem os arquivos da atualização. Tente mais tarde ou baixe pela página da release.'
  return 'Não consegui baixar a atualização. Confira a internet e tente de novo.'
}

// Estados: nenhuma → disponivel → baixando → pronta (ou erro)
export function criarAtualizador({ versaoAtual, modo, ativo, buscar, carregarUpdater, mudou, registrar, antesDeInstalar, falhouInstalar }) {
  const NADA = { estado: 'nenhuma', modo, versao: null, url: null, novidades: [], cortado: false, progresso: 0, motivo: null }
  let atual = NADA
  let updater = null
  let instalando = false
  const definir = (mudancas) => {
    atual = { ...atual, ...mudancas }
    mudou(atual)
  }
  const ocupado = () => ['baixando', 'pronta'].includes(atual.estado)

  async function verificar() {
    if (!ativo() || ocupado()) return
    let release
    try {
      const r = await buscar()
      if (!r.ok) return // sem release, limite do GitHub (403/429)...: tenta na próxima
      const texto = await r.text()
      if (texto.length > LIMITE_RESPOSTA) return
      release = lerRelease(JSON.parse(texto))
    } catch {
      return // sem internet: sem aviso e sem barulho
    }
    if (!ativo() || ocupado() || !release) return
    if (!versaoMaior(release.versao, versaoAtual)) {
      if (atual.estado !== 'nenhuma') definir(NADA)
    } else if (!(atual.estado === 'erro' && atual.versao === release.versao)) {
      definir({ ...NADA, estado: 'disponivel', ...release })
    }
  }

  function falhaAoInstalar(e) {
    if (!instalando) return
    instalando = false
    registrar(`Não consegui instalar a atualização: ${e?.message ?? e}`)
    definir({ estado: 'erro', motivo: 'Não consegui instalar a atualização. Baixe pela página da release.' })
    falhouInstalar()
  }

  async function prepararUpdater() {
    const u = await carregarUpdater()
    u.autoDownload = false
    u.autoInstallOnAppQuit = false // o padrão instalaria sozinho ao fechar o app
    u.allowDowngrade = false
    u.allowPrerelease = false
    u.on('error', falhaAoInstalar) // erros do download chegam pela promessa; sem ouvinte o 'error' derruba
    u.on('download-progress', (p) => {
      const progresso = Math.floor(p?.percent || 0)
      if (atual.estado === 'baixando' && progresso !== atual.progresso) definir({ progresso })
    })
    return u
  }

  async function baixar() {
    if (modo !== 'atualiza' || !['disponivel', 'erro'].includes(atual.estado)) return
    definir({ estado: 'baixando', progresso: 0, motivo: null })
    try {
      updater ??= await prepararUpdater()
      const versao = (await updater.checkForUpdates())?.updateInfo?.version
      if (!versaoMaior(versao, versaoAtual)) throw new Error('o updater não achou a versão nova')
      await updater.downloadUpdate()
      definir({ estado: 'pronta', progresso: 100 })
    } catch (e) {
      registrar(`Não consegui baixar a atualização: ${String(e?.message ?? e).split('\n')[0].slice(0, 200)}`)
      definir({ estado: 'erro', motivo: motivoDoErro(e) })
    }
  }

  async function instalar() {
    if (atual.estado !== 'pronta' || instalando) return
    instalando = true
    try {
      await antesDeInstalar()
      updater.quitAndInstall(true, true) // sem o assistente do instalador, e reabre o app
    } catch (e) {
      falhaAoInstalar(e)
    }
  }

  return {
    estado: () => atual,
    verificar,
    baixar,
    instalar,
    // a pessoa desligou o aviso
    esquecer: () => { if (!ocupado() && atual.estado !== 'nenhuma') definir(NADA) },
  }
}
