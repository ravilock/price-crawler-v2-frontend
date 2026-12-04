export function formatCents(cents: number | null | undefined, currency = 'BRL') {
  if (cents == null) return 'Sem preço'
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency })
}

export function formatPrice(price: { amountCents: number; currency: string } | null | undefined) {
  if (!price) return 'Sem preço'
  return formatCents(price.amountCents, price.currency || 'BRL')
}

export function centsFromReais(value: string) {
  const normalized = value.trim().replace(/\./g, '').replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null
  const [whole, fraction = ''] = normalized.split('.')
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return cents > 0 ? cents : null
}

export function formatDate(value: string | null | undefined) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('pt-BR')
}

export function isObjectId(value: string) {
  return /^[0-9a-f]{24}$/i.test(value)
}

export function newObjectId() {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function newRequestKey() {
  return crypto.randomUUID()
}

export function isRequestKey(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)
}

export function catalogLabel(product: { title: string; variant?: { description?: string }; packaging?: { description?: string } }) {
  return [product.title, product.variant?.description, product.packaging?.description].filter(Boolean).join(' · ')
}

export function normalizeSearch(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}
