// Leitura de planilhas no navegador, sem bibliotecas externas.
// .xlsx = arquivo ZIP com XML: lemos o índice do ZIP, descompactamos com DecompressionStream
// e montamos as linhas de cada aba. .csv também é aceito.

export type Abas = Record<string, string[][]>

async function inflar(dados: Uint8Array, metodo: number) {
  if (metodo === 0) return dados
  const fluxo = new Blob([dados as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(fluxo).arrayBuffer())
}

async function lerZip(buf: ArrayBuffer) {
  const v = new DataView(buf), u8 = new Uint8Array(buf), txt = new TextDecoder()
  let fimDir = -1
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { fimDir = i; break }
  if (fimDir < 0) throw new Error('Arquivo não parece um Excel (.xlsx) válido.')
  const total = v.getUint16(fimDir + 10, true)
  let p = v.getUint32(fimDir + 16, true)
  const arquivos = new Map<string, Uint8Array>()
  for (let n = 0; n < total; n++) {
    const metodo = v.getUint16(p + 10, true), tam = v.getUint32(p + 20, true)
    const lNome = v.getUint16(p + 28, true), lExtra = v.getUint16(p + 30, true), lCom = v.getUint16(p + 32, true)
    const local = v.getUint32(p + 42, true), nome = txt.decode(u8.subarray(p + 46, p + 46 + lNome))
    const ini = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
    if (/\.(xml|rels)$/.test(nome)) arquivos.set(nome, await inflar(u8.subarray(ini, ini + tam), metodo))
    p += 46 + lNome + lExtra + lCom
  }
  return arquivos
}

const coluna = (ref: string) => { let n = 0; for (const ch of ref.replace(/\d/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1 }

export async function lerXlsx(buf: ArrayBuffer): Promise<Abas> {
  const zip = await lerZip(buf), txt = new TextDecoder(), dom = new DOMParser()
  const xml = (nome: string) => { const b = zip.get(nome); return b ? dom.parseFromString(txt.decode(b), 'application/xml') : null }
  const compart = xml('xl/sharedStrings.xml')
  const textos = compart ? Array.from(compart.getElementsByTagName('si')).map((si) => Array.from(si.getElementsByTagName('t')).map((t) => t.textContent ?? '').join('')) : []
  const livro = xml('xl/workbook.xml'), rels = xml('xl/_rels/workbook.xml.rels')
  const alvo = new Map(Array.from(rels?.getElementsByTagName('Relationship') ?? []).map((r) => [r.getAttribute('Id'), r.getAttribute('Target') ?? '']))
  const abas: Abas = {}
  for (const s of Array.from(livro?.getElementsByTagName('sheet') ?? [])) {
    const rid = s.getAttribute('r:id') ?? s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id')
    const t = (alvo.get(rid) ?? '').replace(/^\/?xl\//, '')
    const doc = xml('xl/' + t)
    if (!doc) continue
    const linhas: string[][] = []
    for (const row of Array.from(doc.getElementsByTagName('row'))) {
      const l: string[] = []
      for (const c of Array.from(row.getElementsByTagName('c'))) {
        const tipo = c.getAttribute('t'), vEl = c.getElementsByTagName('v')[0]
        let val = vEl?.textContent ?? ''
        if (tipo === 's') val = textos[Number(val)] ?? ''
        else if (tipo === 'inlineStr') val = Array.from(c.getElementsByTagName('t')).map((x) => x.textContent ?? '').join('')
        l[coluna(c.getAttribute('r') ?? 'A')] = val
      }
      linhas[Number(row.getAttribute('r') ?? linhas.length + 1) - 1] = Array.from(l, (x) => x ?? '')
    }
    abas[s.getAttribute('name') ?? `Aba ${Object.keys(abas).length + 1}`] = Array.from(linhas, (x) => x ?? [])
  }
  return abas
}

export function lerCsv(texto: string): string[][] {
  const linhas = texto.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim())
  if (!linhas.length) return []
  const sep = (linhas[0].match(/;/g)?.length ?? 0) >= (linhas[0].match(/,/g)?.length ?? 0) ? ';' : ','
  return linhas.map((l) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, '')))
}

export async function lerArquivo(f: File): Promise<Abas> {
  if (/\.xlsx$/i.test(f.name)) return lerXlsx(await f.arrayBuffer())
  if (/\.xls$/i.test(f.name)) throw new Error('Salve a planilha como .xlsx (Excel atual) ou .csv antes de enviar.')
  return { Planilha: lerCsv(await f.text()) }
}

// Normaliza um título de coluna: "Início da escala" → "inicio da escala"
export const chave = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// Datas: serial do Excel (46000), 31/12/2026 ou 2026-12-31 → AAAA-MM-DD
export function dataIso(v: string) {
  const s = (v ?? '').trim()
  if (!s) return ''
  if (/^\d+(\.\d+)?$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 864e5).toISOString().slice(0, 10)
  const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
  if (br) { const a = br[3].length === 2 ? '20' + br[3] : br[3]; return `${a}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}` }
  return s.slice(0, 10)
}

// Valores: "3.200,50" → "3200.50"; "3200.5" fica igual
export function numero(v: string) {
  const s = (v ?? '').trim().replace(/R\$\s?/i, '').replace(/\s/g, '')
  if (!s) return ''
  return s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s
}

// Horas: "-3:15" → "-3.25"; "8,5" → "8.5"
export function horas(v: string) {
  const s = (v ?? '').trim().replace(/\s/g, '')
  if (!s) return ''
  if (s.includes(':')) { const neg = s.startsWith('-'); const [h, m] = s.replace('-', '').split(':').map(Number); return String((neg ? -1 : 1) * Math.round((h + (m || 0) / 60) * 100) / 100) }
  return numero(s)
}
