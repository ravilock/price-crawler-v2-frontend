import type Keycloak from 'keycloak-js'
import { authorizedRequest } from '../http/client'

export type Rule = {
  id: string
  monitoringId: string
  productId: string
  type: 'target_price' | 'any_drop' | string
  targetPriceCents: number | null
  armed: boolean
  referencePriceCents: number | null
  referenceAt: string | null
  lastNotifiedAt: string | null
  periodStartedAt: string
  createdAt: string
  updatedAt: string
}

export type Notification = {
  id: string
  ruleId: string
  monitoringId: string
  productId: string
  ruleType: string
  observationId: string | null
  causeOfferId: string
  tiedOfferIds: string[]
  bestPriceCents: number
  targetPriceCents: number | null
  previousPriceCents: number | null
  occurredAt: string
  readAt: string | null
  createdAt: string
  productTitle?: string | null
  storeName?: string | null
}

export type NotificationPage = { items: Notification[]; nextCursor?: string | null }

export function alertAPI(client: Pick<Keycloak, 'token'>, expire: () => void) {
  const request = authorizedRequest(client, expire)
  return {
    rules: (monitoringId: string, signal: AbortSignal) =>
      request<Rule[]>(`/api/v1/monitorings/${encodeURIComponent(monitoringId)}/rules`, signal),
    rule: (monitoringId: string, ruleId: string, signal: AbortSignal) =>
      request<Rule>(`/api/v1/monitorings/${encodeURIComponent(monitoringId)}/rules/${encodeURIComponent(ruleId)}`, signal),
    createRule: (monitoringId: string, body: { type: 'target_price'; targetPriceCents: number } | { type: 'any_drop' }, signal: AbortSignal) =>
      request<Rule>(`/api/v1/monitorings/${encodeURIComponent(monitoringId)}/rules`, signal, 'POST', body),
    deleteRule: (monitoringId: string, ruleId: string, signal: AbortSignal) =>
      request<void>(`/api/v1/monitorings/${encodeURIComponent(monitoringId)}/rules/${encodeURIComponent(ruleId)}`, signal, 'DELETE'),
    notifications: (signal: AbortSignal, cursor?: string, unreadOnly = false, limit?: number) => {
      const params = new URLSearchParams()
      if (unreadOnly) params.set('unreadOnly', 'true')
      if (cursor) params.set('cursor', cursor)
      if (limit !== undefined) params.set('limit', String(limit))
      const query = params.toString()
      return request<NotificationPage>(`/api/v1/notifications${query ? `?${query}` : ''}`, signal)
    },
    notification: (id: string, signal: AbortSignal) =>
      request<Notification>(`/api/v1/notifications/${encodeURIComponent(id)}`, signal),
    markRead: (id: string, signal: AbortSignal) =>
      request<Notification>(`/api/v1/notifications/${encodeURIComponent(id)}/read`, signal, 'PATCH'),
    markSelectedRead: (notificationIds: string[], signal: AbortSignal) =>
      request<{ markedCount: number }>('/api/v1/notifications/read', signal, 'POST', { notificationIds }),
    markAllRead: (signal: AbortSignal) =>
      request<{ markedCount: number }>('/api/v1/notifications/read', signal, 'POST', { all: true }),
  }
}
