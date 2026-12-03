// @req FR-019 — a readable rendering of the OpenAPI document produced by
// buildOpenApiDocument(). Pure function: no runtime dependency, no script and
// no external asset, so it renders identically offline and under any CSP.
// @spec SEC-006 — served behind the same auth rule as the JSON document.
// @tested tests/unit/api-reference-page.test.js

const METHODS = ['get', 'post', 'put', 'patch', 'delete']

const LABELS = {
  en: {
    title: 'Zuri API reference',
    intro: 'Generated live from the same document as /api/docs. Request fields come from the schemas the handlers validate against.',
    detailed: 'Documented operations',
    inventory: 'Route inventory (path and method only — fields not yet documented)',
    auth: 'Authentication', none: 'none (public)', session: 'session cookie', other: 'service credential',
    params: 'Parameters', body: 'Request body', responses: 'Responses', example: 'Example',
    name: 'Name', in: 'In', type: 'Type', required: 'Required', notes: 'Notes', status: 'Status', meaning: 'Meaning',
    yes: 'yes', no: 'no', coverage: 'Coverage', paths: 'paths', operations: 'operations', withSchemas: 'with documented schemas',
    requirements: 'Requirements', otherLang: 'ภาษาไทย', jsonDoc: 'OpenAPI JSON',
    errors: 'Errors share one shape: {"error": string, "issues"?: string[]}. A 500 returns {"error", "code": "INTERNAL_ERROR", "requestId"}; quote the requestId (also the X-Request-ID header) when reporting it.',
    writes: 'Writes from a browser session must send an Origin header equal to the configured application origin, otherwise 403 CSRF_INVALID.',
  },
  th: {
    title: 'เอกสารอ้างอิง Zuri API',
    intro: 'สร้างสดจากเอกสารเดียวกับ /api/docs — ฟิลด์ของคำขอมาจาก schema ที่ handler ใช้ตรวจสอบจริง',
    detailed: 'Operation ที่มีเอกสารครบ',
    inventory: 'รายการ route (มีเฉพาะ path และ method — ยังไม่มีรายละเอียดฟิลด์)',
    auth: 'การยืนยันตัวตน', none: 'ไม่ต้อง (สาธารณะ)', session: 'session cookie', other: 'credential ของบริการ',
    params: 'พารามิเตอร์', body: 'เนื้อหาคำขอ (body)', responses: 'การตอบกลับ', example: 'ตัวอย่าง',
    name: 'ชื่อ', in: 'ตำแหน่ง', type: 'ชนิด', required: 'จำเป็น', notes: 'หมายเหตุ', status: 'สถานะ', meaning: 'ความหมาย',
    yes: 'ใช่', no: 'ไม่', coverage: 'ความครอบคลุม', paths: 'path', operations: 'operation', withSchemas: 'ที่มี schema ครบ',
    requirements: 'ข้อกำหนด', otherLang: 'English', jsonDoc: 'OpenAPI JSON',
    errors: 'ข้อผิดพลาดใช้รูปแบบเดียวกัน: {"error": string, "issues"?: string[]} ส่วน 500 ตอบ {"error", "code": "INTERNAL_ERROR", "requestId"} — แจ้ง requestId (อยู่ใน header X-Request-ID ด้วย) เมื่อรายงานปัญหา',
    writes: 'การเขียนจากเซสชันเบราว์เซอร์ต้องส่ง header Origin ตรงกับ origin ของแอปที่ตั้งค่าไว้ มิฉะนั้นได้ 403 CSRF_INVALID',
  },
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

function resolve(schema, doc, seen = new Set()) {
  if (!schema || typeof schema !== 'object') return schema || {}
  if (schema.$ref) {
    const name = schema.$ref.replace('#/components/schemas/', '')
    if (seen.has(name)) return { type: 'object', description: `(recursive ${name})` }
    seen.add(name)
    return resolve(doc.components?.schemas?.[name], doc, seen)
  }
  if (Array.isArray(schema.allOf)) {
    return schema.allOf.map(part => resolve(part, doc, new Set(seen))).reduce((merged, part) => ({
      ...merged, ...part,
      properties: { ...(merged.properties || {}), ...(part.properties || {}) },
      required: [...(merged.required || []), ...(part.required || [])],
    }), {})
  }
  return schema
}

function typeLabel(schema) {
  if (schema.enum) return schema.type ? `${schema.type} (enum)` : 'enum'
  if (schema.type === 'array') return `array<${typeLabel(schema.items || {})}>`
  if (schema.oneOf || schema.anyOf) return 'one of'
  return [schema.type, schema.format].filter(Boolean).join(':') || 'any'
}

function noteLabel(schema) {
  const notes = []
  if (schema.enum) notes.push(schema.enum.map(value => JSON.stringify(value)).join(' | '))
  for (const key of ['minLength', 'maxLength', 'minimum', 'maximum', 'pattern']) {
    if (schema[key] !== undefined) notes.push(`${key}=${schema[key]}`)
  }
  if (schema.nullable) notes.push('nullable')
  if (schema.default !== undefined) notes.push(`default ${JSON.stringify(schema.default)}`)
  if (schema.description) notes.push(schema.description)
  return notes.join(' · ')
}

/** Flatten an object schema into dotted-path rows; bounded depth and row count. */
export function schemaRows(schema, doc, { prefix = '', depth = 0, rows = [], max = 80 } = {}) {
  const resolved = resolve(schema, doc)
  if (resolved.type === 'array') {
    const item = resolve(resolved.items || {}, doc)
    if (item.properties && depth < 3) schemaRows(item, doc, { prefix: `${prefix}[]`, depth: depth + 1, rows, max })
    return rows
  }
  const properties = resolved.properties || {}
  const required = new Set(resolved.required || [])
  for (const [name, raw] of Object.entries(properties)) {
    if (rows.length >= max) break
    const child = resolve(raw, doc)
    const path = prefix ? `${prefix}.${name}` : name
    rows.push({ name: path, type: typeLabel(child), required: required.has(name), notes: noteLabel(child) })
    if ((child.properties || child.type === 'array') && depth < 2) {
      schemaRows(child, doc, { prefix: path, depth: depth + 1, rows, max })
    }
  }
  return rows
}

function table(headers, rows) {
  if (!rows.length) return ''
  return `<table><thead><tr>${headers.map(header => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${
    rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')
  }</tbody></table>`
}

function jsonExample(operation) {
  const body = operation.requestBody?.content?.['application/json']
  return body?.example
}

function responseExample(response) {
  return response?.content?.['application/json']?.example
}

function isGeneric(operation) {
  return operation['x-zuri-contract'] === 'route-inventory'
}

function anchor(method, path) {
  return `${method}-${path}`.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()
}

/** Coverage counts the page and the PR report share. */
export function documentCoverage(doc) {
  let operations = 0
  let documented = 0
  for (const item of Object.values(doc.paths || {})) {
    for (const method of METHODS) {
      if (!item[method]) continue
      operations += 1
      if (!isGeneric(item[method])) documented += 1
    }
  }
  const paths = Object.keys(doc.paths || {})
  const documentedPaths = paths.filter(path => METHODS.some(method => doc.paths[path][method] && !isGeneric(doc.paths[path][method])))
  return { paths: paths.length, documentedPaths: documentedPaths.length, operations, documentedOperations: documented }
}

function renderOperation(method, path, operation, doc, t, lang) {
  const security = operation.security
  const authLabel = Array.isArray(security) && security.length === 0
    ? t.none
    : (security || []).some(entry => entry.SessionAuth) ? t.session : t.other
  const summary = lang === 'th' && operation['x-summary-th'] ? operation['x-summary-th'] : operation.summary
  const parameters = (operation.parameters || []).map(parameter => [
    `<code>${escapeHtml(parameter.name)}</code>`, escapeHtml(parameter.in),
    escapeHtml(typeLabel(resolve(parameter.schema || {}, doc))),
    parameter.required ? t.yes : t.no,
    escapeHtml([noteLabel(resolve(parameter.schema || {}, doc)), parameter.description].filter(Boolean).join(' · ')),
  ])
  const content = operation.requestBody?.content || {}
  const mediaType = Object.keys(content)[0]
  const bodyRows = mediaType
    ? schemaRows(content[mediaType].schema, doc).map(row => [
      `<code>${escapeHtml(row.name)}</code>`, escapeHtml(row.type), row.required ? t.yes : t.no, escapeHtml(row.notes),
    ])
    : []
  const requestExample = jsonExample(operation)
  const responses = Object.entries(operation.responses || {}).map(([status, response]) => [
    `<code>${escapeHtml(status)}</code>`, escapeHtml(response.description || ''),
  ])
  const successStatus = Object.keys(operation.responses || {}).find(status => /^2/.test(status))
  const successExample = successStatus ? responseExample(operation.responses[successStatus]) : undefined
  const requirements = operation['x-zuri-requirements']
  return `<article id="${anchor(method, path)}">
<h3><span class="m m-${method}">${method.toUpperCase()}</span> <code>${escapeHtml(path)}</code></h3>
<p class="sum">${escapeHtml(summary)}</p>
<p>${escapeHtml(operation.description || '').replace(/\n\n/g, '</p><p>')}</p>
<p class="meta"><b>${t.auth}:</b> ${escapeHtml(authLabel)}${requirements ? ` · <b>${t.requirements}:</b> ${escapeHtml(requirements.join(', '))}` : ''}</p>
${parameters.length ? `<h4>${t.params}</h4>${table([t.name, t.in, t.type, t.required, t.notes], parameters)}` : ''}
${mediaType ? `<h4>${t.body} <small>${escapeHtml(mediaType)}</small></h4>${table([t.name, t.type, t.required, t.notes], bodyRows)}` : ''}
${requestExample !== undefined ? `<h4>${t.example}</h4><pre>${escapeHtml(JSON.stringify(requestExample, null, 2))}</pre>` : ''}
<h4>${t.responses}</h4>${table([t.status, t.meaning], responses)}
${successExample !== undefined ? `<pre>${escapeHtml(JSON.stringify(successExample, null, 2))}</pre>` : ''}
</article>`
}

const STYLE = `
:root{color-scheme:light dark;--fg:#1c2330;--muted:#5b6678;--bg:#fff;--line:#d9dee7;--code:#f3f5f9;--accent:#0b57d0}
@media(prefers-color-scheme:dark){:root{--fg:#e6e9ef;--muted:#9aa5b6;--bg:#151a22;--line:#2b3340;--code:#1d2430;--accent:#8ab4f8}}
body{margin:0;font:15px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Thai",sans-serif;color:var(--fg);background:var(--bg)}
header,main{max-width:1000px;margin:0 auto;padding:0 20px}
header{padding-top:24px;padding-bottom:8px;border-bottom:1px solid var(--line)}
h1{margin:0 0 4px;font-size:1.6rem}h2{margin-top:2rem;border-bottom:1px solid var(--line);padding-bottom:4px}
h3{margin:0 0 4px;font-size:1.05rem}h4{margin:14px 0 4px;font-size:.85rem;text-transform:uppercase;color:var(--muted)}
article{border:1px solid var(--line);border-radius:8px;padding:12px 16px;margin:14px 0}
code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.85rem}
code{background:var(--code);padding:1px 5px;border-radius:4px}
pre{background:var(--code);padding:10px 12px;border-radius:6px;overflow:auto}
table{border-collapse:collapse;width:100%;font-size:.88rem}th,td{border:1px solid var(--line);padding:4px 8px;text-align:left;vertical-align:top}
th{background:var(--code)}.m{display:inline-block;min-width:3.6em;text-align:center;font-size:.72rem;font-weight:700;color:#fff;border-radius:4px;padding:2px 6px}
.m-get{background:#1a7f4b}.m-post{background:#0b57d0}.m-put,.m-patch{background:#a35b00}.m-delete{background:#b3261e}
.sum{font-weight:600;margin:2px 0}.meta,.note,small{color:var(--muted)}a{color:var(--accent)}
nav ul{columns:2;padding-left:18px}details{margin:10px 0}summary{cursor:pointer;font-weight:600}
.inv li{font-family:ui-monospace,Consolas,monospace;font-size:.82rem;list-style:none}
`

/**
 * @param {object} doc a document from buildOpenApiDocument()
 * @param {{lang?: 'en'|'th', docsHref?: string}} [options]
 * @returns {string} a complete HTML document
 */
export function renderApiReferenceHtml(doc, { lang = 'en', docsHref = '/api/docs' } = {}) {
  const language = lang === 'th' ? 'th' : 'en'
  const t = LABELS[language]
  const other = language === 'th' ? 'en' : 'th'
  const coverage = documentCoverage(doc)
  const detailed = []
  const inventory = []
  for (const [path, item] of Object.entries(doc.paths || {})) {
    for (const method of METHODS) {
      const operation = item[method]
      if (!operation) continue
      if (isGeneric(operation)) inventory.push({ method, path })
      else detailed.push({ method, path, operation, tag: operation.tags?.[0] || 'Other' })
    }
  }
  const tagOrder = (doc.tags || []).map(tag => tag.name)
  const groups = new Map()
  for (const entry of detailed) {
    if (!groups.has(entry.tag)) groups.set(entry.tag, [])
    groups.get(entry.tag).push(entry)
  }
  const orderedTags = [...groups.keys()].sort((left, right) => {
    const a = tagOrder.indexOf(left); const b = tagOrder.indexOf(right)
    return (a < 0 ? 999 : a) - (b < 0 ? 999 : b) || left.localeCompare(right)
  })
  const tagDescription = Object.fromEntries((doc.tags || []).map(tag => [tag.name, tag.description]))
  const toc = orderedTags.map(tag => `<li><a href="#tag-${anchor('t', tag)}">${escapeHtml(tag)}</a> (${groups.get(tag).length})</li>`).join('')
  const sections = orderedTags.map(tag => `<section><h2 id="tag-${anchor('t', tag)}">${escapeHtml(tag)}</h2>${
    tagDescription[tag] ? `<p class="note">${escapeHtml(tagDescription[tag])}</p>` : ''
  }${groups.get(tag).map(({ method, path, operation }) => renderOperation(method, path, operation, doc, t, language)).join('')}</section>`).join('')
  return `<!doctype html>
<html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(t.title)}</title><style>${STYLE}</style></head><body>
<header><h1>${escapeHtml(t.title)}</h1>
<p>${escapeHtml(t.intro)} <a href="?lang=${other}">${escapeHtml(t.otherLang)}</a> · <a href="${escapeHtml(docsHref)}">${escapeHtml(t.jsonDoc)}</a></p>
<p class="meta"><b>${t.coverage}:</b> ${coverage.documentedOperations}/${coverage.operations} ${t.operations} ${t.withSchemas} · ${coverage.documentedPaths}/${coverage.paths} ${t.paths}</p>
<p class="note">${escapeHtml(t.errors)}</p><p class="note">${escapeHtml(t.writes)}</p></header>
<main><nav><h2>${escapeHtml(t.detailed)}</h2><ul>${toc}</ul></nav>${sections}
<h2>${escapeHtml(t.inventory)}</h2><details><summary>${inventory.length}</summary><ul class="inv">${
    inventory.map(({ method, path }) => `<li>${method.toUpperCase()} ${escapeHtml(path)}</li>`).join('')
  }</ul></details></main></body></html>`
}
