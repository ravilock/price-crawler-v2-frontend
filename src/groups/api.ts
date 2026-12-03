import type Keycloak from 'keycloak-js'
import { authorizedRequest } from '../http/client'

export type InterestGroup = {
  id: string
  name: string
  itemCount: number
  createdAt: string
  updatedAt: string
}

export type GroupItem = {
  productId: string
  title: string
  variant: string
  packaging: string
  addedAt: string
}

export type GroupDetail = InterestGroup & { items: GroupItem[] }

export function groupAPI(client: Pick<Keycloak, 'token'>, expire: () => void) {
  const request = authorizedRequest(client, expire)
  const collection = '/api/v1/interest-groups'
  const detail = (id: string) => `${collection}/${encodeURIComponent(id)}`
  return {
    list: (signal: AbortSignal) => request<InterestGroup[]>(collection, signal),
    get: (id: string, signal: AbortSignal) => request<GroupDetail>(detail(id), signal),
    create: (name: string, signal: AbortSignal) => request<InterestGroup>(collection, signal, 'POST', { name }),
    rename: (id: string, name: string, signal: AbortSignal) => request<GroupDetail>(detail(id), signal, 'PATCH', { name }),
    remove: (id: string, signal: AbortSignal) => request<void>(detail(id), signal, 'DELETE'),
    addProduct: (id: string, productId: string, signal: AbortSignal) =>
      request<GroupItem>(`${detail(id)}/products`, signal, 'POST', { productId }),
    removeProduct: (id: string, productId: string, signal: AbortSignal) =>
      request<void>(`${detail(id)}/products/${encodeURIComponent(productId)}`, signal, 'DELETE'),
  }
}
