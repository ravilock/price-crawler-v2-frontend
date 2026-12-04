import { publicRequest } from '../http/client'

export type Price = {
  amountCents: number
  currency: string
  paymentCondition: string
}

export type ProductImage = {
  contentType: string
  dataBase64: string
  sourceUrl?: string
}

export type CatalogProduct = {
  id: string
  title: string
  brand?: string
  model?: string
  variant: { description: string }
  packaging: { description: string; unitCount: number }
  image?: ProductImage
  bestPrice?: Price | null
  eligibleOfferCount?: number
  offerCount?: number
}

export type StoreSummary = { id: string; name: string }
export type StorePage = { items: StoreSummary[]; nextCursor?: string | null }

export type CatalogQuery = {
  q?: string
  brand?: string
  store?: string
  availability?: string
  sort?: string
  cursor?: string
  limit?: number
}

export type OfferSummary = {
  id: string
  store: string
  url: string
  price: Price | null
  availability: string
  collectedAt: string
  freshness: string
  eligible: boolean
}

export type ProductPage = { items: CatalogProduct[]; nextCursor?: string | null }
export type HistoryEntry = {
  observationId: string
  offerId: string
  storeId?: string
  store: string
  collectedAt: string
  availability: string
  price: Price | null
}

export type HistoryQuery = {
  offerId?: string
  from?: string
  to?: string
  store?: string
  availability?: string
  cursor?: string
  limit?: number
}
export type HistoryPage = { items: HistoryEntry[]; nextCursor?: string | null }
export type Comparison = { product: CatalogProduct; offers: OfferSummary[]; bestOfferIds: string[] }

function query(cursor?: string, limit?: number) {
  const params = new URLSearchParams()
  if (cursor) params.set('cursor', cursor)
  if (limit !== undefined) params.set('limit', String(limit))
  const text = params.toString()
  return text ? `?${text}` : ''
}

function historyQuery(filter: HistoryQuery) {
  const params = new URLSearchParams()
  if (filter.offerId) params.set('offerId', filter.offerId)
  if (filter.from) params.set('from', filter.from)
  if (filter.to) params.set('to', filter.to)
  if (filter.store) params.set('store', filter.store)
  if (filter.availability) params.set('availability', filter.availability)
  if (filter.cursor) params.set('cursor', filter.cursor)
  if (filter.limit !== undefined) params.set('limit', String(filter.limit))
  const text = params.toString()
  return text ? `?${text}` : ''
}

function catalogQuery(filter: CatalogQuery) {
  const params = new URLSearchParams()
  if (filter.cursor) params.set('cursor', filter.cursor)
  if (filter.limit !== undefined) params.set('limit', String(filter.limit))
  if (filter.q) params.set('q', filter.q)
  if (filter.brand) params.set('brand', filter.brand)
  if (filter.store) params.set('store', filter.store)
  if (filter.availability) params.set('availability', filter.availability)
  if (filter.sort) params.set('sort', filter.sort)
  const text = params.toString()
  return text ? `?${text}` : ''
}

export const catalogAPI = {
  products: (signal: AbortSignal, filter: CatalogQuery = {}) =>
    publicRequest<ProductPage>(`/api/v1/catalog/products${catalogQuery(filter)}`, signal),
  stores: (signal: AbortSignal, cursor?: string, limit?: number) =>
    publicRequest<StorePage>(`/api/v1/catalog/stores${query(cursor, limit)}`, signal),
  compare: (id: string, signal: AbortSignal) =>
    publicRequest<Comparison>(`/api/v1/catalog/products/${encodeURIComponent(id)}`, signal),
  history: (id: string, signal: AbortSignal, filter: HistoryQuery = {}) =>
    publicRequest<HistoryPage>(`/api/v1/catalog/products/${encodeURIComponent(id)}/history${historyQuery(filter)}`, signal),
}
