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
  store: string
  collectedAt: string
  availability: string
  price: Price | null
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

export const catalogAPI = {
  products: (signal: AbortSignal, cursor?: string, limit?: number) =>
    publicRequest<ProductPage>(`/api/v1/catalog/products${query(cursor, limit)}`, signal),
  compare: (id: string, signal: AbortSignal) =>
    publicRequest<Comparison>(`/api/v1/catalog/products/${encodeURIComponent(id)}`, signal),
  history: (id: string, signal: AbortSignal, cursor?: string, limit?: number) =>
    publicRequest<HistoryPage>(`/api/v1/catalog/products/${encodeURIComponent(id)}/history${query(cursor, limit)}`, signal),
}
