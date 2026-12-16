import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseGenUi, type GenBlock } from './genui.ts'
import {
  buildCardDetailPrompt, cardDetailCacheKey, cardDetailCopyText, cardDetailInstruction, cardDetailQuote,
  extraDetailFor, detailItemFor,
} from './genui-detail.ts'

const block = (raw: Record<string, unknown>): GenBlock => parseGenUi(JSON.stringify({ blocks: [raw] }))[0]!
const vals = (pairs: { v: string }[]) => pairs.map((p) => p.v)

test('card detail keeps only fields not already drawn on the card', () => {
  const b = block({
    type: 'cards',
    cards: [{
      title: 'Coral Bay',
      description: 'Half-day boat trip',
      points: ['Half-day boat trip', 'Best at sunrise', 'Snorkels included'],
      pairs: [{ k: 'Duration', v: '4 hours' }, { k: 'Duplicate', v: 'Half-day boat trip' }],
      links: [{ label: 'Trip page', href: 'https://example.com/trip', hint: 'operator site' }],
      images: [{ url: 'https://example.com/a.jpg', name: 'Boat' }],
      address: 'Latchi harbour',
      hours: '08:00–18:00',
    }],
  })
  const item = detailItemFor('card', b, 0)
  const extra = extraDetailFor('card', item, b)
  assert.equal(extra.description, '')
  assert.deepEqual(extra.points, ['Best at sunrise', 'Snorkels included'])
  assert.deepEqual(extra.pairs.map((p) => `${p.k}=${p.v}`), ['Duration=4 hours', 'Address=Latchi harbour', 'Hours=08:00–18:00'])
  assert.equal(extra.links.length, 1)
  assert.equal(extra.images.length, 1)
  assert.equal(extra.hasExtra, true)

  const bare = block({ type: 'cards', cards: [{ title: 'Just a title', text: 'And a description' }] })
  const empty = extraDetailFor('card', detailItemFor('card', bare, 0), bare)
  assert.equal(empty.hasExtra, false)
  assert.equal(empty.description, '')
})

test('place detail drops fields the card shows and keeps map and extra notes', () => {
  const b = block({
    type: 'place',
    title: 'Coral Bay',
    text: 'Sheltered bay with shallow water.',
    category: 'Beach',
    badge: 'Swim spot',
    price: 'Free',
    address: 'Coral Bay, Peyia 8575, Cyprus',
    hours: 'Open 24 hours',
    phone: '+357 26 123456',
    rating: 4.7,
    reviews: 2840,
    lat: 34.8541,
    lon: 32.3736,
    points: ['Open 24 hours', 'Go before 10:00 to avoid crowds'],
    pairs: [{ k: 'Parking', v: 'Free lot at the far end' }],
    links: [{ label: 'Menu', href: 'https://example.com/menu' }],
  })
  const extra = extraDetailFor('place', b, b)
  assert.deepEqual(extra.points, ['Go before 10:00 to avoid crowds'])
  assert.deepEqual(extra.pairs.map((p) => p.k), ['Parking'])
  assert.ok(!vals(extra.pairs).includes('Open 24 hours'))
  assert.ok(!extra.pairs.some((p) => p.k === 'Address' || p.k === 'Hours'))
  assert.deepEqual(extra.map && [extra.map.lat, extra.map.lon], [34.8541, 32.3736])
  assert.equal(extra.links[0]?.label, 'Menu')
})

test('product detail shows specs, pros/cons and condition without repeating description', () => {
  const b = block({
    type: 'product',
    title: 'Boat trip',
    text: 'Two swim stops and snorkels.',
    price: '€45',
    rating: 4.6,
    badge: '4 seats left',
    hint: 'Latchi Boats',
    condition: 'New',
    facts: [{ k: 'Duration', v: 'Half day' }, { k: 'Duplicate', v: 'Two swim stops and snorkels.' }],
    pros: ['Snorkels included', 'Two swim stops and snorkels.'],
    cons: ['No food on board'],
    points: ['Leaves from Latchi harbour'],
  })
  const extra = extraDetailFor('product', b, b)
  assert.equal(extra.description, '')
  assert.deepEqual(extra.pairs.map((p) => `${p.k}=${p.v}`), ['Duration=Half day', 'Condition=New'])
  assert.deepEqual(extra.pros, ['Snorkels included'])
  assert.deepEqual(extra.cons, ['No food on board'])
  assert.deepEqual(extra.points, ['Leaves from Latchi harbour'])
})

test('offer detail keeps breakdown, block notes and skips card fields', () => {
  const b = block({
    type: 'offers',
    title: 'Boat trip · 2 offers',
    hint: 'Half day',
    pairs: [{ k: 'Currency', v: 'EUR' }],
    points: ['Prices checked today'],
    offers: [
      {
        merchant: 'Latchi Boats',
        price: '€45',
        badge: 'Best price',
        rating: 4.6,
        shipping: 'Free cancellation',
        note: 'Snorkels included',
        total: '€45',
        tax: '€0 included',
        fees: '€2 booking fee',
        cancellation: 'Free until 24 h before',
        pairs: [{ k: 'Fuel', v: 'Included' }],
        points: ['Family owned', 'Snorkels included'],
        url: 'https://example.com/latchi',
      },
      { merchant: 'Blue Lagoon', price: '€52', total: '€56 with fee' },
    ],
  })
  const item = detailItemFor('offer', b, 0)
  const extra = extraDetailFor('offer', item, b)
  assert.ok(!vals(extra.pairs).includes('Latchi Boats'))
  assert.ok(!vals(extra.pairs).includes('Snorkels included'))
  const keys = extra.pairs.map((p) => `${p.k}=${p.v}`)
  assert.ok(keys.includes('Fuel=Included'))
  assert.ok(keys.includes('Tax=€0 included'))
  assert.ok(keys.includes('Fees=€2 booking fee'))
  assert.ok(keys.includes('Cancellation=Free until 24 h before'))
  assert.ok(keys.includes('Currency=EUR'))
  assert.deepEqual(extra.points, ['Family owned', 'Prices checked today'])
})

test('link detail shows page description and facts beyond label and hint', () => {
  const b = block({
    type: 'links',
    links: [{
      label: 'Tailscale docs',
      href: 'https://tailscale.com/kb/1151/',
      hint: 'HTTPS',
      text: 'Explains how to enable trusted certificates for a tailnet.',
      points: ['HTTPS', 'Covers device certs and MagicDNS'],
      pairs: [{ k: 'Publisher', v: 'Tailscale' }],
    }],
  })
  const item = detailItemFor('link', b, 0)
  const extra = extraDetailFor('link', item, b)
  assert.equal(extra.description, 'Explains how to enable trusted certificates for a tailnet.')
  assert.deepEqual(extra.points, ['Covers device certs and MagicDNS'])
  assert.deepEqual(extra.pairs.map((p) => `${p.k}=${p.v}`), ['Publisher=Tailscale'])
})

test('event detail lists attendees only when the card does not name them and keeps logistics', () => {
  const b = block({
    type: 'event',
    title: 'Design review',
    at: '2026-10-15T15:00',
    end: '2026-10-15T16:00',
    place: 'Room 3',
    text: 'Walk through the paywall.',
    attendees: ['Sam', 'Nadia', 'Robin'],
    pairs: [{ k: 'Bring', v: 'Laptop and charger' }],
    points: ['Walk through the paywall.'],
  })
  const extra = extraDetailFor('event', b, b)
  assert.deepEqual(extra.attendees, ['Sam', 'Nadia', 'Robin'])
  assert.deepEqual(extra.pairs.map((p) => `${p.k}=${p.v}`), ['Bring=Laptop and charger'])
  assert.deepEqual(extra.points, [])
  const one = block({ type: 'event', title: 'Solo', at: '15:00', attendees: ['Sam'] })
  assert.deepEqual(extraDetailFor('event', one, one).attendees, [])
})

test('source, gallery and map detail drop duplicates and keep structured extras', () => {
  const sources = block({
    type: 'sources',
    sources: [{
      title: 'Docs', url: 'https://example.com/a', snippet: 'HTTPS for your tailnet.',
      pairs: [{ k: 'Type', v: 'Official documentation' }], points: ['HTTPS for your tailnet.', 'Updated 2026'],
    }],
  })
  const src = extraDetailFor('source', detailItemFor('source', sources, 0), sources)
  assert.deepEqual(src.pairs.map((p) => `${p.k}=${p.v}`), ['Type=Official documentation'])
  assert.deepEqual(src.points, ['Updated 2026'])

  const gallery = block({
    type: 'gallery',
    images: [{ url: 'https://example.com/a.jpg', name: 'Terrace at dusk', caption: 'Terrace at dusk', points: ['Shot from the east side'] }],
  })
  const img = extraDetailFor('gallery', detailItemFor('gallery', gallery, 0), gallery)
  assert.equal(img.description, 'Terrace at dusk')
  assert.deepEqual(img.points, ['Shot from the east side'])

  const map = block({ type: 'map', title: 'Coral Bay', lat: 34.8541, lon: 32.3736, pairs: [{ k: 'Access', v: 'Paved road' }] })
  const mp = extraDetailFor('map', map, map)
  assert.ok(mp.map)
  assert.equal(mp.pairs[0]?.v, 'Paved road')
  assert.ok(!mp.pairs.some((p) => p.v === 'Coral Bay'))
})

test('parser preserves optional detail fields and sanitises extra URLs', () => {
  const card = block({
    type: 'cards',
    cards: [{
      title: 'Card', description: 'Desc', points: ['Point'], pairs: [{ k: 'K', v: 'V' }],
      links: [{ label: 'Bad', href: 'javascript:alert(1)' }, { label: 'Good', url: 'https://example.com/g' }],
      images: [{ url: 'https://example.com/i.jpg' }, { url: 'javascript:alert(1)' }],
    }],
  })
  const item = detailItemFor('card', card, 0)
  assert.deepEqual(item.points, ['Point'])
  assert.equal((item.links as { label: string }[]).length, 1)
  assert.equal((item.links as { label: string }[])[0]?.label, 'Good')
  assert.equal((item.images as { url: string }[]).length, 1)

  const place = block({
    type: 'place', title: 'Bay', lat: 1, lon: 2, points: ['Sunrise'], pairs: [{ k: 'Parking', v: 'Free' }],
    links: [{ label: 'Site', href: 'https://example.com/p' }],
  })
  assert.deepEqual(place.points, ['Sunrise'])
  assert.equal(place.pairs?.[0]?.k, 'Parking')
  assert.equal(place.links?.[0]?.href, 'https://example.com/p')

  const product = block({ type: 'product', title: 'P', facts: { Weight: '2 kg' }, pros: ['Light'], cons: ['Pricey'], condition: 'Used' })
  assert.equal(product.pairs?.[0]?.k, 'Weight')
  assert.deepEqual(product.pros, ['Light'])
  assert.deepEqual(product.cons, ['Pricey'])
  assert.equal(product.condition, 'Used')

  const offers = block({
    type: 'offers', offers: [{
      merchant: 'M', price: '€1', tax: 'Included', fees: '€0.20', pairs: [{ k: 'Pickup', v: 'Harbour' }],
      points: ['Reliable'], links: [{ label: 'Terms', href: 'https://example.com/t' }],
    }],
  })
  const offer = detailItemFor('offer', offers, 0)
  assert.deepEqual(offer.points, ['Reliable'])
  assert.equal((offer.pairs as unknown[] | undefined)?.length, 3)
  assert.equal((offer.links as { label: string }[])[0]?.label, 'Terms')

  const links = block({
    type: 'links',
    links: [{ label: 'L', href: 'https://example.com', text: 'What it says', points: ['A'], pairs: { Source: 'Docs' } }],
  })
  assert.equal(links.links?.[0]?.text, 'What it says')
  assert.equal(links.links?.[0]?.pairs?.[0]?.k, 'Source')

  const event = block({
    type: 'event', title: 'E', at: '2026-01-01T10:00', attendees: ['A', 'B'],
    points: ['Arrive early'], pairs: [{ k: 'Parking', v: 'Street' }],
  })
  assert.deepEqual(event.points, ['Arrive early'])
  assert.equal(event.pairs?.[0]?.v, 'Street')
})

test('per-type prompt builders ask for new facts and avoid repeating the card', () => {
  const place = block({ type: 'place', title: 'Coral Bay', address: 'Peyia', hours: 'Open 24 hours', text: 'Shallow water.' })
  const product = block({ type: 'product', title: 'Boat trip', text: 'Snorkels included.', price: '€45' })
  const offers = block({ type: 'offers', title: 'Boat trip', offers: [{ merchant: 'Latchi', price: '€45' }] })
  const link = block({ type: 'links', links: [{ label: 'Docs', href: 'https://example.com', hint: 'HTTPS' }] })
  const event = block({ type: 'event', title: 'Design review', at: '15:00', place: 'Room 3' })
  const card = block({ type: 'cards', cards: [{ title: 'Weekly review', text: 'Fridays at 16:00' }] })

  const placePrompt = buildCardDetailPrompt('place', place, place, { chatTitle: 'Cyprus trip', recap: ['User: Find a beach'] })
  assert.match(placePrompt, /Coral Bay/)
  assert.match(placePrompt, /best time to visit/i)
  assert.match(placePrompt, /nearby/i)
  assert.match(placePrompt, /do NOT repeat/i)
  assert.match(placePrompt, /Open 24 hours/)
  assert.match(placePrompt, /Chat recap/)
  assert.match(placePrompt, /Cyprus trip/)

  const productPrompt = buildCardDetailPrompt('product', product, product)
  assert.match(productPrompt, /key specs/i)
  assert.match(productPrompt, /alternatives/i)
  assert.match(productPrompt, /caveats/i)
  assert.ok(!productPrompt.includes('Elaborate on the selected passage'))

  const offerPrompt = buildCardDetailPrompt('offer', detailItemFor('offer', offers, 0), offers)
  assert.match(offerPrompt, /fine print/i)
  assert.match(offerPrompt, /hidden costs/i)

  const linkPrompt = buildCardDetailPrompt('link', detailItemFor('link', link, 0), link)
  assert.match(linkPrompt, /what this page says/i)
  assert.match(linkPrompt, /credib/i)

  const eventPrompt = buildCardDetailPrompt('event', event, event)
  assert.match(eventPrompt, /logistics/i)
  assert.match(eventPrompt, /parking/i)
  assert.match(eventPrompt, /what to bring/i)

  const cardPrompt = buildCardDetailPrompt('card', detailItemFor('card', card, 0), card)
  assert.match(cardPrompt, /genuinely new facts/i)
  assert.match(cardPrompt, /Weekly review/)

  assert.match(cardDetailInstruction('source'), /credibility|reliability/i)
  assert.match(cardDetailInstruction('gallery'), /image/i)
  assert.match(cardDetailInstruction('map'), /coordinates/i)
})

test('quote, copy text and cache keys are stable per session and card', () => {
  const b = block({
    type: 'place', title: 'Coral Bay', text: 'Shallow water.', pairs: [{ k: 'Parking', v: 'Free lot' }],
    points: ['Go early'],
  })
  const quote = cardDetailQuote('place', b, b)
  assert.match(quote, /^> Coral Bay \(place\)/)
  assert.match(quote, /> Parking: Free lot/)
  assert.match(quote, /Tell me more about this\./)

  const extra = extraDetailFor('place', b, b)
  const copied = cardDetailCopyText('place', b, b, extra, 'Fetched answer')
  assert.match(copied, /Coral Bay/)
  assert.match(copied, /Parking: Free lot/)
  assert.match(copied, /Go early/)
  assert.match(copied, /Fetched answer/)

  assert.equal(cardDetailCacheKey('session:a', 'abc'), 'card-detail:session:a:abc')
  assert.equal(cardDetailCacheKey('', 'abc'), 'card-detail:main:abc')
})
