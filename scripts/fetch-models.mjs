// scripts/fetch-models.mjs
//
// Downloads a GLB model for every species in species.json from Poly Pizza
// (models are CC0 / CC-BY). Saves to public/models/{speciesId}.glb and rewrites
// src/data/modelMap.ts with everything it found.
//
//   node scripts/fetch-models.mjs            # all species (resumable)
//   node scripts/fetch-models.mjs --limit 6  # only the first 6 (quick test)
//   node scripts/fetch-models.mjs --only tyrannosaurus-rex,triceratops-horridus
//
// Poly Pizza's JSON API requires a key ("You need an API key to do that
// dingus"). If you have one (free at https://poly.pizza/api), set it and the
// script uses the official API; otherwise it falls back to scraping the public
// search + model pages, which need no key:
//   POLY_PIZZA_API_KEY=xxxx node scripts/fetch-models.mjs
import {
  writeFileSync,
  mkdirSync,
  existsSync,
  createWriteStream,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  openSync,
  readSync,
  closeSync,
} from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import https from 'https'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = join(__dirname, '..')
const OUTPUT_DIR = join(ROOT, 'public/models')
const MODEL_MAP_PATH = join(ROOT, 'src/data/modelMap.ts')
const SPECIES_JSON = join(ROOT, 'src/data/species.json')

const API_KEY = process.env.POLY_PIZZA_API_KEY || ''
const RATE_MS = 500 // be polite between requests
const UA = 'Mozilla/5.0 (compatible; DinoWorld/1.0)'

// --- CLI args ---------------------------------------------------------------
const args = process.argv.slice(2)
const getArg = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const LIMIT = getArg('--limit') ? parseInt(getArg('--limit'), 10) : null
const ONLY = getArg('--only') ? getArg('--only').split(',').map((s) => s.trim()) : null

// --- Curated search terms (first match wins, later terms are fallbacks) ------
const SPECIES_SEARCH = {
  // Australia
  'australotitan-cooperensis': ['australotitan', 'sauropod dinosaur', 'brachiosaurus'],
  'diamantinasaurus-matildae': ['diamantinasaurus', 'sauropod', 'brachiosaurus'],
  'savannasaurus-elliottorum': ['sauropod dinosaur large', 'brachiosaurus'],
  'muttaburrasaurus-langdoni': ['iguanodon dinosaur', 'hadrosaur'],
  'australovenator-wintonensis': ['allosaur', 'carnivore dinosaur', 'allosaurus'],
  'kunbarrasaurus-ieversi': ['ankylosaur', 'ankylosaurus'],
  'leaellynasaura-amicagraphica': ['small dinosaur', 'hypsilophodon'],
  'qantassaurus-intrepidus': ['small bipedal dinosaur', 'raptor small'],
  'weewarrasaurus-pobeni': ['small dinosaur bipedal'],
  'diluvicursor-pickeringi': ['small dinosaur running'],
  // North America
  'tyrannosaurus-rex': ['t-rex', 'tyrannosaurus'],
  'triceratops-horridus': ['triceratops'],
  'brachiosaurus-altithorax': ['brachiosaurus'],
  'stegosaurus-stenops': ['stegosaurus'],
  'ankylosaurus-magniventris': ['ankylosaurus'],
  'diplodocus-carnegii': ['diplodocus', 'apatosaurus'],
  'allosaurus-fragilis': ['allosaurus'],
  'parasaurolophus-walkeri': ['parasaurolophus'],
  'pachycephalosaurus-wyomingensis': ['pachycephalosaurus', 'dome head dinosaur'],
  'pteranodon': ['pteranodon', 'pterosaur'],
  // Mongolia
  'velociraptor-mongoliensis': ['velociraptor', 'raptor'],
  'protoceratops-andrewsi': ['protoceratops', 'ceratopsian small'],
  'tarbosaurus-bataar': ['tarbosaurus', 't-rex'],
  'gallimimus-bullatus': ['gallimimus', 'ornithomimus'],
  'therizinosaurus-cheloniformis': ['therizinosaurus'],
  'oviraptor-philoceratops': ['oviraptor'],
  'saurolophus-angustirostris': ['saurolophus', 'hadrosaur'],
  'mamenchisaurus-constructus': ['mamenchisaurus', 'sauropod long neck'],
  'psittacosaurus-mongoliensis': ['psittacosaurus', 'small ceratopsian'],
  'shantungosaurus-giganteus': ['shantungosaurus', 'hadrosaur large'],
  // South America
  'argentinosaurus-huinculensis': ['argentinosaurus', 'titanosaur'],
  'giganotosaurus-carolinii': ['giganotosaurus', 'carcharodontosaurus'],
  'carnotaurus-sastrei': ['carnotaurus'],
  'saltasaurus-loricatus': ['saltasaurus', 'titanosaur'],
  'amargasaurus-cazaui': ['amargasaurus', 'sauropod spines'],
  'mapusaurus-roseae': ['mapusaurus', 'carcharodontosaurus'],
  'patagotitan-mayorum': ['patagotitan', 'titanosaur giant'],
  'abelisaurus-comahuiensis': ['abelisaurus', 'abelisaur'],
  'irritator-challengeri': ['irritator', 'spinosaurus'],
  'eoraptor-lunensis': ['eoraptor', 'small dinosaur early'],
  // Africa
  'spinosaurus-aegyptiacus': ['spinosaurus'],
  'carcharodontosaurus-saharicus': ['carcharodontosaurus', 'giganotosaurus'],
  'suchomimus-tenerensis': ['suchomimus', 'spinosaurus'],
  'nigersaurus-taqueti': ['nigersaurus', 'sauropod'],
  'ouranosaurus-nigeriensis': ['ouranosaurus', 'iguanodon'],
  'afrovenator-abakensis': ['afrovenator', 'allosaurus'],
  'paralititan-stromeri': ['paralititan', 'titanosaur'],
  'rugops-primus': ['rugops', 'abelisaur'],
  'aegyptosaurus-baharijensis': ['aegyptosaurus', 'titanosaur'],
  'jobaria-tiguidensis': ['jobaria', 'sauropod'],
  // Europe
  'iguanodon-bernissartensis': ['iguanodon'],
  'baryonyx-walkeri': ['baryonyx', 'spinosaurus'],
  'plateosaurus-engelhardti': ['plateosaurus', 'prosauropod'],
  'megalosaurus-bucklandii': ['megalosaurus', 'allosaurus'],
  'hypsilophodon-foxii': ['hypsilophodon', 'small dinosaur'],
  'europasaurus-holgeri': ['europasaurus', 'sauropod small'],
  'cetiosaurus-oxoniensis': ['cetiosaurus', 'sauropod'],
  'neovenator-salerii': ['neovenator', 'allosaurus'],
  'valdosaurus-canaliculatus': ['valdosaurus', 'small dinosaur'],
  'camptosaurus-dispar': ['camptosaurus', 'iguanodon'],
  // India
  'rajasaurus-narmadensis': ['rajasaurus', 'abelisaur'],
  'isisaurus-colberti': ['isisaurus', 'titanosaur'],
  'barapasaurus-tagorei': ['barapasaurus', 'sauropod'],
  'kotasaurus-yamanpalliensis': ['kotasaurus', 'sauropod'],
  'titanosaurus-indicus': ['titanosaurus', 'titanosaur'],
  'jainosaurus-septentrionalis': ['jainosaurus', 'titanosaur'],
  'dravidosaurus-blanfordi': ['dravidosaurus', 'stegosaur'],
  'compsosuchus-solus': ['compsosuchus', 'small carnivore dinosaur'],
  'indosaurus-matleyi': ['indosaurus', 'abelisaur'],
  'lametasaurus-indicus': ['lametasaurus', 'abelisaur'],
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// --- HTTP helpers -----------------------------------------------------------
function fetchText(url, extraHeaders = {}, redirects = 0) {
  return new Promise((resolve, reject) => {
    const headers = { 'User-Agent': UA, Accept: 'application/json,text/html', ...extraHeaders }
    const req = https.get(url, { headers, timeout: 15000 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 5) {
        res.resume()
        resolve(fetchText(new URL(res.headers.location, url).toString(), extraHeaders, redirects + 1))
        return
      }
      let body = ''
      res.on('data', (c) => (body += c))
      res.on('end', () => resolve({ status: res.statusCode, body }))
    })
    req.on('timeout', () => {
      req.destroy()
      reject(new Error('request timed out'))
    })
    req.on('error', reject)
  })
}

function downloadFile(url, dest, redirects = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': UA }, timeout: 30000 }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects < 5) {
        res.resume()
        resolve(downloadFile(new URL(res.headers.location, url).toString(), dest, redirects + 1))
        return
      }
      if (res.statusCode !== 200) {
        res.resume()
        reject(new Error(`HTTP ${res.statusCode}`))
        return
      }
      const tmp = dest + '.part'
      const out = createWriteStream(tmp)
      let bytes = 0
      res.on('data', (c) => (bytes += c.length))
      res.pipe(out)
      out.on('finish', () => out.close(() => {
        renameSync(tmp, dest)
        resolve(bytes)
      }))
      out.on('error', (e) => {
        try { unlinkSync(tmp) } catch { /* ignore */ }
        reject(e)
      })
    })
    req.on('timeout', () => {
      req.destroy()
      reject(new Error('download timed out'))
    })
    req.on('error', reject)
  })
}

/** True if the file starts with the binary glTF magic ("glTF"). */
function isGlb(path) {
  try {
    const fd = openSync(path, 'r')
    const buf = Buffer.alloc(4)
    readSync(fd, buf, 0, 4, 0)
    closeSync(fd)
    return buf.toString('ascii') === 'glTF'
  } catch {
    return false
  }
}

function decodeHtml(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

// --- Poly Pizza: official API (needs key) -----------------------------------
async function searchApi(query) {
  try {
    const { status, body } = await fetchText(
      `https://api.poly.pizza/v1.1/search/${encodeURIComponent(query)}?limit=6`,
      { 'x-auth-token': API_KEY },
    )
    if (status !== 200) return []
    const json = JSON.parse(body)
    const results = json.results || json.Results || []
    return results
      .map((r) => ({
        title: r.Title || r.title || query,
        author: r?.Creator?.Username || r?.creator?.username || null,
        glb: r.Download || r.download || r.Url || r.url || null,
      }))
      .filter((r) => r.glb && /\.glb(\?|$)/i.test(r.glb))
  } catch {
    return []
  }
}

// --- Poly Pizza: public scrape (no key) -------------------------------------
async function searchScrape(query) {
  const { status, body } = await fetchText(`https://poly.pizza/search/${encodeURIComponent(query)}`)
  if (status !== 200) return []
  const html = body.replace(/\\u002F/g, '/')

  const cards = []
  const re = /<a href="\/m\/([A-Za-z0-9_-]+)">\s*<div class="MuiCardMedia-root"[^>]*title="([^"]*)"/g
  let m
  while ((m = re.exec(html))) cards.push({ id: m[1], title: decodeHtml(m[2]) })

  if (cards.length === 0) {
    const ids = [...new Set([...html.matchAll(/\/m\/([A-Za-z0-9_-]{6,})/g)].map((x) => x[1]))]
    for (const id of ids) cards.push({ id, title: query })
  }
  return cards
}

/** Fetch a model page and pull out its static.poly.pizza GLB url (+ author). */
async function resolveModelPage(modelId) {
  const { status, body } = await fetchText(`https://poly.pizza/m/${modelId}`)
  if (status !== 200) return null
  const html = body.replace(/\\u002F/g, '/')
  const glb = html.match(/https:\/\/static\.poly\.pizza\/[A-Za-z0-9-]+\.glb/)
  if (!glb) return null
  const author =
    html.match(/By\s+<a[^>]*>([^<]+)<\/a>/i)?.[1] ||
    html.match(/"(?:Username|username|name)":"([^"]+)"/)?.[1] ||
    null
  return { glb: glb[0], author: author ? decodeHtml(author) : null }
}

/** Title-vs-query relevance (3 = title contains the query / strong match). */
function relevance(title, term) {
  const t = String(title || '').toLowerCase()
  const q = String(term || '').toLowerCase()
  if (!t || !q) return 0
  if (t.includes(q) || q.includes(t)) return 3
  const tw = t.split(/[^a-z]+/).filter((w) => w.length >= 4)
  const qw = q.split(/[^a-z]+/).filter((w) => w.length >= 4)
  let s = 0
  for (const w of qw) {
    for (const x of tw) {
      if (x === w) s += 2
      else if (x.slice(0, 5) === w.slice(0, 5)) s += 1
    }
  }
  return s
}

const STRONG_MATCH = 3

/**
 * Resolve a species to the best downloadable model. Tries each search term in
 * order; returns immediately on a strong title match, otherwise keeps the
 * best-scoring candidate seen and returns it once the terms are exhausted (so
 * obscure species land on a sensible generic model rather than a random T-Rex).
 */
async function resolveSpecies(spec) {
  const terms = SPECIES_SEARCH[spec.id] || deriveTerms(spec)
  const genus = (spec.species || spec.name).split(' ')[0].toLowerCase()
  let best = null
  const consider = (cand) => {
    if (!best || cand.score > best.score) best = cand
  }

  for (let ti = 0; ti < terms.length; ti++) {
    const term = terms[ti]

    if (API_KEY) {
      const apiResults = await searchApi(term)
      await sleep(RATE_MS)
      for (const r of apiResults) {
        const score = Math.max(relevance(r.title, term), relevance(r.title, genus))
        const cand = { glb: r.glb, title: r.title, author: r.author, termIndex: ti, score }
        if (score >= STRONG_MATCH) return cand
        consider(cand)
      }
      if (apiResults.length) continue
    }

    const cards = await searchScrape(term)
    await sleep(RATE_MS)
    const ranked = cards
      .map((c) => ({ ...c, score: Math.max(relevance(c.title, term), relevance(c.title, genus)) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3) // only fetch pages for the most promising cards

    for (const card of ranked) {
      const page = await resolveModelPage(card.id)
      await sleep(RATE_MS)
      if (!page) continue
      const cand = { glb: page.glb, title: card.title, author: page.author, termIndex: ti, score: card.score }
      if (card.score >= STRONG_MATCH) return cand
      consider(cand)
    }
  }
  return best
}

/** Fallback search terms for ids not in SPECIES_SEARCH (e.g. region duplicates). */
function deriveTerms(spec) {
  const genus = (spec.species || spec.name).split(' ')[0].toLowerCase()
  const generic =
    spec.diet === 'carnivore' ? 'theropod dinosaur' : spec.lengthM >= 15 ? 'sauropod dinosaur' : 'dinosaur'
  return [genus, `${genus} dinosaur`, generic]
}

// --- modelMap.ts rewrite ----------------------------------------------------
function writeModelMap(allSpeciesIds) {
  const valid = new Set(allSpeciesIds)
  const ids = readdirSync(OUTPUT_DIR)
    .filter((f) => f.endsWith('.glb'))
    .map((f) => f.replace(/\.glb$/, ''))
    .filter((id) => valid.has(id))
    .sort()

  const body = ids.map((id) => `  '${id}': '${id}.glb',`).join('\n')
  const content = `// AUTO-GENERATED by scripts/fetch-models.mjs — maps species ids (species.json)
// to GLB files in public/models/. Re-run the script to refresh; safe to edit.
export const MODEL_MAP: Record<string, string> = {
${body}${body ? '\n' : ''}}
`
  writeFileSync(MODEL_MAP_PATH, content)
  return ids.length
}

// --- Main -------------------------------------------------------------------
async function main() {
  mkdirSync(OUTPUT_DIR, { recursive: true })
  const allSpecies = JSON.parse(readFileSync(SPECIES_JSON, 'utf8'))
  const allIds = allSpecies.map((s) => s.id)

  let list = allSpecies
  if (ONLY) list = list.filter((s) => ONLY.includes(s.id))
  if (LIMIT) list = list.slice(0, LIMIT)

  const total = list.length
  console.log(
    `Fetching models for ${total} species → ${OUTPUT_DIR}\n` +
      `Source: ${API_KEY ? 'Poly Pizza API (keyed)' : 'Poly Pizza public scrape (no key)'}\n`,
  )

  let downloaded = 0
  let fallbacks = 0

  for (let i = 0; i < list.length; i++) {
    const spec = list[i]
    const dest = join(OUTPUT_DIR, `${spec.id}.glb`)
    const tag = `[${i + 1}/${total}] ${spec.id}`

    if (existsSync(dest)) {
      console.log(`${tag} ... ⏭️  already downloaded`)
      downloaded++
      continue
    }

    process.stdout.write(`${tag} ... `)
    let res = null
    try {
      res = await resolveSpecies(spec)
    } catch (e) {
      console.log(`❌ error (${e.message}), will use placeholder`)
      continue
    }

    if (!res || !res.glb) {
      console.log('❌ no GLB found, will use placeholder')
      continue
    }

    try {
      const bytes = await downloadFile(res.glb, dest)
      if (!isGlb(dest)) {
        unlinkSync(dest)
        console.log('❌ downloaded file was not a valid GLB, will use placeholder')
        continue
      }
      const mb = (bytes / 1048576).toFixed(1)
      const by = res.author ? ` by ${res.author}` : ''
      const isFallback = res.termIndex > 0 || res.score < STRONG_MATCH
      if (isFallback) {
        console.log(`⚠️  no exact match, using fallback "${res.title}"${by} (${mb} MB)`)
        fallbacks++
      } else {
        console.log(`✅ found "${res.title}"${by} (${mb} MB)`)
      }
      downloaded++
    } catch (e) {
      console.log(`❌ download failed (${e.message}), will use placeholder`)
    }

    await sleep(RATE_MS)
  }

  const placeholders = total - downloaded
  console.log(`\nDone: ${downloaded}/${total} models downloaded. ${placeholders} will use placeholders.`)
  if (fallbacks) console.log(`(${fallbacks} used a generic fallback model.)`)
  const mapped = writeModelMap(allIds)
  console.log(`modelMap.ts updated (${mapped} entries).`)
}

main().catch((e) => {
  console.error('Fatal:', e)
  process.exit(1)
})
