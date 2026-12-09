// registro.js: registro de conexão, sempre ligado e leve (separado do FIGSOM_LOG, que é o log
// completo do Baileys e fica desligado por padrão).
//
// Uma linha por evento: hora, evento, código, motivo, versão do WhatsApp Web e de onde ela veio.
// Nunca entra conteúdo de mensagem, número de telefone ou nome da conta: o motivo passa por
// limparCaminhos e por limparIds. Quando passa de ~200 KB, o arquivo vira ".1" (só 1 antigo).

import fs from 'node:fs'
import path from 'node:path'
import { limparCaminhos } from './enviar.js'

export const LIMITE_REGISTRO = 200 * 1024

// Tira endereços do WhatsApp (número@s.whatsapp.net, 123@lid, número:aparelho@...) e números
// compridos soltos (telefone) do texto.
export function limparIds(texto) {
  return String(texto ?? '')
    .replace(/[\w.+-]*\d[\w.+:-]*@[\w.-]+/g, '<id>')
    .replace(/\+?\d[\d\s-]{8,}\d/g, '<numero>')
}

const compactar = (v) => limparCaminhos(v).replace(/\s+/g, ' ').trim().slice(0, 200)
const limpar = (v) => compactar(limparIds(v))

// Campos conhecidos, nesta ordem. Qualquer outro é ignorado (nada entra por acidente).
const CAMPOS = ['codigo', 'motivo', 'acao', 'espera', 'tentativa', 'versao', 'origem', 'detalhe']
// Texto que vem de fora (mensagem de erro do Baileys etc.) passa também por limparIds.
// A versão (2.3000.1057928458) não: o número dela pareceria um telefone.
const TEXTO_LIVRE = new Set(['motivo', 'detalhe'])

export function formatarLinha(evento, dados = {}, hora = new Date()) {
  const partes = [hora.toISOString(), limpar(evento) || '?']
  for (const campo of CAMPOS) {
    let v = dados[campo]
    if (v == null || v === '') continue
    if (campo === 'versao' && Array.isArray(v)) v = v.join('.')
    v = TEXTO_LIVRE.has(campo) ? limpar(v) : compactar(v)
    partes.push(`${campo}=${/[\s"=]/.test(v) ? JSON.stringify(v) : v}`)
  }
  return partes.join(' ') + '\n'
}

export class RegistroConexao {
  constructor(arquivo, { limite = LIMITE_REGISTRO } = {}) {
    this.arquivo = arquivo
    this.limite = limite
  }

  // Nunca lança: o registro não pode derrubar a conexão. A rotação tem o try dela: se falhar
  // (no Windows, EPERM/EBUSY com o arquivo aberto em outro programa), a linha é gravada assim mesmo.
  registrar(evento, dados = {}) {
    if (!this.arquivo) return
    try {
      const linha = formatarLinha(evento, dados)
      fs.mkdirSync(path.dirname(this.arquivo), { recursive: true })
      try { this.girarSePreciso() } catch {}
      fs.appendFileSync(this.arquivo, linha)
    } catch {}
  }

  // O rename substitui o ".1" antigo de uma vez (no Windows também): se falhar, nada foi apagado
  // e o arquivo atual continua crescendo até a próxima tentativa.
  girarSePreciso() {
    let tamanho = 0
    try { tamanho = fs.statSync(this.arquivo).size } catch { return }
    if (tamanho < this.limite) return
    this.renomear(this.arquivo, this.arquivo + '.1')
  }

  renomear(de, para) {
    fs.renameSync(de, para) // separado pra os testes simularem EPERM
  }
}
