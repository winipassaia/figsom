// conexao.js: o que fazer quando a conexão com o WhatsApp cai, e qual versão do WhatsApp Web usar.
// Tudo aqui é testável sem WhatsApp: o bot.js só chama.
//
// Por que existe: até a 1.1.1 toda queda virava "tenta de novo em 2 s ... 30 s", para sempre, com a
// mesma versão do WhatsApp Web. Se o WhatsApp recusava essa versão (405), o figsom ficava preso num
// loop de conecta/reconecta até alguém atualizar o app.

import { DEFAULT_CONNECTION_CONFIG, fetchLatestWaWebVersion, fetchLatestBaileysVersion } from 'baileys'
import fs from 'node:fs/promises'
import path from 'node:path'

// ---------- política de reconexão ----------
export const ESPERA_MAX_MS = 30_000
export const ZERAR_APOS_MS = 60_000 // conectado por mais que isso: a próxima queda começa do zero
export const AVISAR_APOS = 4 // quedas seguidas pelo mesmo motivo antes do aviso na Atividade
export const MAX_515_SEGUIDOS = 3 // 515 é normal, mas um 515 atrás do outro não pode virar loop sem espera

// O que cada código costuma significar (para o aviso na Atividade e o registro de conexão)
export const SIGNIFICADO = {
  405: 'o WhatsApp recusou a versão do WhatsApp Web que o figsom usou; vou buscar outra versão a cada tentativa',
  408: 'a conexão ficou sem resposta (internet instável, ou o computador acabou de acordar)',
  428: 'a conexão foi fechada antes de terminar (costuma ser internet instável)',
  500: 'o WhatsApp encerrou a conexão sem dizer o motivo; já limpei as sessões de criptografia guardadas, sem precisar de QR',
  503: 'o serviço do WhatsApp está fora do ar agora; costuma voltar sozinho',
  515: 'o WhatsApp pediu pra reiniciar a conexão',
}
const SEM_CODIGO = 'não houve resposta do WhatsApp; confira a sua internet'
export const significado = (codigo) => SIGNIFICADO[codigo] || (codigo == null ? SEM_CODIGO : 'motivo desconhecido')

export function estadoInicial() {
  return { tentativas: 0, ultimoCodigo: undefined, mesmoMotivo: 0, limpouSinal: false }
}

// Espera crescente com jitter "para baixo": entre metade e o total de 2 s, 4 s, 8 s ... até 30 s.
// Assim duas instâncias (ou vários usuários) não batem no servidor no mesmo instante.
export function esperaCrescente(tentativa, aleatorio = Math.random) {
  const base = Math.min(2 ** Math.max(tentativa, 1) * 1000, ESPERA_MAX_MS)
  return Math.round(base / 2 + aleatorio() * (base / 2))
}

// Decide o que fazer com uma queda. Função pura: recebe o estado e devolve o próximo.
// acao: 'reconectar' | 'deslogar' (401: sessão morreu) | 'parar' (403/411/440: insistir não ajuda)
export function decidirQueda(estadoAnterior, { codigo, conectadoHaMs = 0, aleatorio = Math.random } = {}) {
  const antes = conectadoHaMs >= ZERAR_APOS_MS ? estadoInicial() : { ...estadoInicial(), ...estadoAnterior }
  if (codigo === 401) return { estado: estadoInicial(), acao: 'deslogar' }
  // 403 (bloqueio), 440 (sessão aberta em outro lugar) e 411 (aparelho vinculado não aceito, que o
  // próprio Baileys trata como fatal): insistir não ajuda
  if (codigo === 403 || codigo === 440 || codigo === 411) return { estado: estadoInicial(), acao: 'parar' }

  const mesmoMotivo = antes.ultimoCodigo === codigo && antes.mesmoMotivo > 0 ? antes.mesmoMotivo + 1 : 1
  const estado = { ...antes, ultimoCodigo: codigo, mesmoMotivo }
  if (codigo !== 500) estado.limpouSinal = false
  const decisao = { estado, acao: 'reconectar', esperaMs: 0, trocarVersao: false, limparSinal: false, avisar: false }

  // 515: reinício normal (depois do QR, por exemplo). Na hora e sem contar tentativa, a não ser que se repita.
  if (codigo === 515 && mesmoMotivo <= MAX_515_SEGUIDOS) return decisao

  estado.tentativas = antes.tentativas + 1
  decisao.esperaMs = esperaCrescente(estado.tentativas, aleatorio)
  if (codigo === 405) decisao.trocarVersao = true
  // 500: reconecta; só se repetir, limpa as sessões de sinal (uma vez por sequência)
  if (codigo === 500 && mesmoMotivo >= 2 && !antes.limpouSinal) {
    decisao.limparSinal = true
    estado.limpouSinal = true
  }
  decisao.avisar = mesmoMotivo === AVISAR_APOS || (mesmoMotivo > AVISAR_APOS && (mesmoMotivo - AVISAR_APOS) % 20 === 0)
  return decisao
}

// Apaga as sessões de criptografia (sinal) guardadas na pasta da sessão. A conta continua vinculada
// (creds.json fica): o WhatsApp refaz essas sessões sozinho na próxima mensagem. Devolve quantas apagou.
export async function limparSessoesSinal(authDir) {
  const arquivos = (await fs.readdir(authDir).catch(() => [])).filter((f) => /^session-.+\.json(\.bak|\.tmp)?$/.test(f))
  await Promise.all(arquivos.map((f) => fs.rm(path.join(authDir, f), { force: true })))
  return arquivos.length
}

// ---------- versão do WhatsApp Web ----------
// Ordem: a versão atual do WhatsApp Web (web.whatsapp.com) > a que o Baileys publica no GitHub > a última
// que conectou (guardada na pasta da sessão) > a que vem embutida no Baileys. As buscas só valem com
// isLatest: true (quando falham, o Baileys devolve a embutida dizendo isLatest: false, sem erro).
// Uma versão recusada com 405 fica de fora até alguma conectar.
export const ARQ_VERSAO = 'figsom-versao.json'
export const VALIDADE_BUSCA_MS = 6 * 60 * 60 * 1000 // reconexões comuns reaproveitam a busca por 6 h
export const VALIDADE_FALHA_MS = 5 * 60 * 1000 // nenhuma fonte respondeu (ex.: acordou sem rede): tenta de novo logo
const PRAZO_BUSCA_MS = 8000

export const versaoValida = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => Number.isInteger(n) && n >= 0)
export const textoVersao = (v) => (versaoValida(v) ? v.join('.') : '?')
const mesma = (a, b) => textoVersao(a) === textoVersao(b)
// a > b? Compara número por número (2.3000.1057620564 > 2.3000.1043857760)
export const maisNova = (a, b) => {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}

const comPrazo = (promessa, ms) => {
  let timer
  const prazo = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('tempo esgotado')), ms) })
  return Promise.race([promessa, prazo]).finally(() => clearTimeout(timer))
}

export class EscolhaVersao {
  constructor({
    pasta,
    buscas = { web: fetchLatestWaWebVersion, baileys: fetchLatestBaileysVersion },
    embutida = DEFAULT_CONNECTION_CONFIG.version,
    prazoMs = PRAZO_BUSCA_MS,
    validadeMs = VALIDADE_BUSCA_MS,
    validadeFalhaMs = VALIDADE_FALHA_MS,
    agora = Date.now,
  } = {}) {
    Object.assign(this, { pasta, buscas, embutida, prazoMs, validadeMs, validadeFalhaMs, agora })
    this.buscadas = null // { quando, web, baileys }: o resultado da última busca
    this.recusadas = new Set()
  }

  // Busca as duas fontes ao mesmo tempo. Devolve { web, baileys, falhas: [{ origem, motivo }] }
  async buscar() {
    const nomes = Object.keys(this.buscas)
    const resultados = await Promise.allSettled(nomes.map((n) => comPrazo(Promise.resolve().then(() => this.buscas[n]()), this.prazoMs)))
    const achadas = { quando: this.agora(), falhas: [] }
    resultados.forEach((r, i) => {
      const origem = nomes[i]
      if (r.status === 'fulfilled' && r.value?.isLatest === true && versaoValida(r.value.version)) {
        achadas[origem] = r.value.version
      } else {
        const motivo = r.status === 'rejected' ? r.reason?.message
          : r.value?.error?.message || (r.value?.isLatest === false ? 'isLatest: false' : 'versão inválida')
        achadas.falhas.push({ origem, motivo: String(motivo || 'falhou') })
      }
    })
    return achadas
  }

  async lerSalva() {
    try {
      const { versao } = JSON.parse(await fs.readFile(path.join(this.pasta, ARQ_VERSAO), 'utf8'))
      return versaoValida(versao) ? versao : null
    } catch {
      return null
    }
  }

  // Devolve { versao, origem, buscou, falhas }. buscarDeNovo: ignora a busca guardada (405, "Reconectar agora").
  async escolher({ buscarDeNovo = false } = {}) {
    let falhas = []
    let buscou = false
    const achou = this.buscadas && (this.buscadas.web || this.buscadas.baileys)
    const vencida = !this.buscadas || this.agora() - this.buscadas.quando > (achou ? this.validadeMs : this.validadeFalhaMs)
    if (buscarDeNovo || vencida) {
      this.buscadas = await this.buscar()
      falhas = this.buscadas.falhas
      buscou = true
    }
    // Reservas: entre a salva e a embutida, a mais nova primeiro (depois de atualizar o figsom, a
    // embutida nova pode ser mais recente que a última que conectou)
    const reservas = [
      { origem: 'salva', versao: await this.lerSalva() },
      { origem: 'embutida', versao: this.embutida },
    ].filter((c) => versaoValida(c.versao))
    if (reservas.length === 2 && maisNova(reservas[1].versao, reservas[0].versao)) reservas.reverse()
    const candidatas = [
      { origem: 'web', versao: this.buscadas.web },
      { origem: 'baileys', versao: this.buscadas.baileys },
    ].filter((c) => versaoValida(c.versao)).concat(reservas)
    const aceita = candidatas.find((c) => !this.recusadas.has(textoVersao(c.versao)))
    // Todas recusadas: tenta a melhor mesmo assim (o WhatsApp pode ter só oscilado)
    const escolhida = aceita || { ...candidatas[0], origem: `${candidatas[0].origem} (todas recusadas)` }
    return { versao: escolhida.versao, origem: escolhida.origem, buscou, falhas }
  }

  marcarRecusada(versao) {
    if (versaoValida(versao)) this.recusadas.add(textoVersao(versao))
  }

  // Conectou: essa versão vira a reserva para as próximas vezes (mesmo sem internet pra buscar)
  async lembrarQueConectou(versao, origem) {
    if (!versaoValida(versao)) return
    this.recusadas.clear()
    if (mesma(versao, await this.lerSalva())) return
    const dados = { versao, origem, conectouEm: new Date(this.agora()).toISOString() }
    await fs.writeFile(path.join(this.pasta, ARQ_VERSAO), JSON.stringify(dados, null, 2)).catch(() => {})
  }
}
