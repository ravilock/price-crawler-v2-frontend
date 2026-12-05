import type Keycloak from 'keycloak-js'
import type { CatalogProduct } from '../catalog/api'
import { authorizedRequest } from '../http/client'

export type OperatorSource = {
  id: string
  name: string
  domain?: string
  category: string
  discoveryMode: string | null
  activeOfferLimit: number
  state: string
}

export type OperatorOffer = {
  id: string
  sourceId: string
  source?: OperatorSource
  url: string
  linked: boolean
  link?: {
    productId: string
    evidenceMethod: string
    evidenceReference: string
    gtin?: string
    brand?: string
    model?: string
  }
  lastCollection?: { requestId: string; status: string; startedAt: string }
}

export type CollectionResult = {
  requestId: string
  offerId: string
  status: string
  reason?: string
  collectedAt?: string
  retryAt?: string
}

export type CollectionJob = {
  id: string
  operation: string
  sourceId?: string
  offerId?: string
  status: string
  attemptCount: number
  outcome?: string
  reason?: string
  retryAt?: string
  collectedAt?: string
  listedAt?: string
  counts?: { new: number; duplicate: number; denied: number }
}

export type ObservationIdentity = {
  title?: string
  gtin?: string
  brand?: string
  model?: string
  variant?: { description: string }
  packaging?: { description: string; unitCount: number }
}

// ObservationPreview is the bounded saved observation summary for a review
// detail. Every field is optional; a missing section is omitted.
export type ObservationPreview = {
  identity?: ObservationIdentity
  collectedAt?: string
  availability?: string
  price?: { amountCents: number; currency: string; paymentCondition: string }
}

export type Review = {
  id: string
  kind: string
  offerId: string
  offerUrl?: string
  storeName?: string
  observedTitle?: string
  status: string
  reason: string
  productId?: string
  observationId?: string
  collectedAt?: string
  decidedAt?: string
  publicationEffect?: string
  observationPreview?: ObservationPreview
}

export type DashboardCount = {
  count: number
  detailPath: string
}

// OperatorDashboard is the operations summary. A selected status returns one
// count entry; the other keys are absent.
export type OperatorDashboard = {
  asOf: string
  freshOffers?: DashboardCount
  expiredOffers?: DashboardCount
  failedCollections?: DashboardCount
  pendingReviews?: DashboardCount
}

type Page<T> = { items: T[]; nextCursor?: string | null }

export type ProductInput = {
  title: string
  brand?: string
  model?: string
  gtin?: string
  variant: { description: string }
  packaging: { description: string; unitCount: number }
}

export type LinkInput = {
  productId: string
  evidenceMethod: 'gtin' | 'brand_model'
  evidenceReference: string
  observedGtin?: string
  observedBrand?: string
  observedModel?: string
  observedVariant?: { description: string }
  observedPackaging?: { description: string; unitCount: number }
}

export type ReviewDecision = {
  decision: 'approve' | 'reject'
  reason: string
  productId?: string
  evidenceMethod?: string
  evidenceReference?: string
  observedGtin?: string
  observedBrand?: string
  observedModel?: string
  observedVariant?: { description: string }
  observedPackaging?: { description: string; unitCount: number }
}

function pageQuery(cursor?: string, extra?: Record<string, string>, limit?: number) {
  const params = new URLSearchParams()
  if (cursor) params.set('cursor', cursor)
  if (limit !== undefined) params.set('limit', String(limit))
  for (const [key, value] of Object.entries(extra ?? {})) {
    if (value) params.set(key, value)
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

const root = '/api/v1/operations/catalog'

export function operationsAPI(client: Pick<Keycloak, 'token'>, expire: () => void) {
  const request = authorizedRequest(client, expire)
  const empty = { 'Idempotency-Key': '' }
  return {
    sources: (signal: AbortSignal, cursor?: string, limit?: number) =>
      request<Page<OperatorSource>>(`${root}/sources${pageQuery(cursor, undefined, limit)}`, signal),
    offers: (signal: AbortSignal, filter: { q?: string; domain?: string; status?: string; freshness?: string; cursor?: string; limit?: number } = {}) =>
      request<Page<OperatorOffer>>(`${root}/offers${pageQuery(filter.cursor, { q: filter.q ?? '', domain: filter.domain ?? '', status: filter.status ?? '', freshness: filter.freshness ?? '' }, filter.limit)}`, signal),
    dashboard: (signal: AbortSignal, filter: { domain?: string; status?: string } = {}) =>
      request<OperatorDashboard>(`${root}/dashboard${pageQuery(undefined, { domain: filter.domain ?? '', status: filter.status ?? '' })}`, signal),
    jobs: (signal: AbortSignal, filter: { domain?: string; status?: string; operation?: string; cursor?: string; limit?: number } = {}) =>
      request<Page<CollectionJob>>(`${root}/jobs${pageQuery(filter.cursor, { domain: filter.domain ?? '', status: filter.status ?? '', operation: filter.operation ?? '' }, filter.limit)}`, signal),
    offer: (id: string, signal: AbortSignal) =>
      request<OperatorOffer>(`${root}/offers/${encodeURIComponent(id)}`, signal),
    registerOffer: (sourceId: string, url: string, signal: AbortSignal) =>
      request<OperatorOffer>(`${root}/offers`, signal, 'POST', { sourceId, url }),
    linkOffer: (id: string, body: LinkInput, signal: AbortSignal) =>
      request<{ offerId: string; productId: string }>(`${root}/offers/${encodeURIComponent(id)}/link`, signal, 'PUT', body),
    collect: (id: string, key: string, signal: AbortSignal) =>
      request<CollectionResult>(`${root}/offers/${encodeURIComponent(id)}/collections`, signal, 'POST', undefined, { ...empty, 'Idempotency-Key': key }),
    collection: (id: string, requestId: string, signal: AbortSignal) =>
      request<CollectionResult>(`${root}/offers/${encodeURIComponent(id)}/collections/${encodeURIComponent(requestId)}`, signal),
    enqueue: (id: string, key: string, signal: AbortSignal) =>
      request<CollectionJob>(`${root}/offers/${encodeURIComponent(id)}/jobs`, signal, 'POST', undefined, { ...empty, 'Idempotency-Key': key }),
    job: (id: string, signal: AbortSignal) =>
      request<CollectionJob>(`${root}/jobs/${encodeURIComponent(id)}`, signal),
    reactivate: (id: string, reason: string, signal: AbortSignal) =>
      request<{ offerId: string; status: string }>(`${root}/offers/${encodeURIComponent(id)}/reactivation`, signal, 'PUT', { reason }),
    discover: (sourceId: string, key: string, signal: AbortSignal) =>
      request<CollectionJob>(`${root}/sources/${encodeURIComponent(sourceId)}/discoveries`, signal, 'POST', undefined, { ...empty, 'Idempotency-Key': key }),
    products: (signal: AbortSignal, filter: { q?: string; cursor?: string; limit?: number } = {}) =>
      request<Page<CatalogProduct & { gtin?: string }>>(`${root}/products${pageQuery(filter.cursor, { q: filter.q ?? '' }, filter.limit)}`, signal),
    createProduct: (id: string, body: ProductInput, signal: AbortSignal) =>
      request<CatalogProduct & { gtin?: string }>(`${root}/products/${encodeURIComponent(id)}`, signal, 'PUT', body),
    reviews: (signal: AbortSignal, filter: { kind?: string; status?: string; domain?: string; cursor?: string; limit?: number }) =>
      request<Page<Review>>(`${root}/reviews${pageQuery(filter.cursor, { kind: filter.kind ?? '', status: filter.status ?? '', domain: filter.domain ?? '' }, filter.limit)}`, signal),
    review: (id: string, signal: AbortSignal) =>
      request<Review>(`${root}/reviews/${encodeURIComponent(id)}`, signal),
    decide: (id: string, body: ReviewDecision, signal: AbortSignal) =>
      request<Review>(`${root}/reviews/${encodeURIComponent(id)}/decision`, signal, 'PUT', body),
  }
}
