import type Keycloak from 'keycloak-js'
import { authorizedRequest } from '../http/client'

export type Monitoring = {
  id: string
  productId: string
  active: boolean
  createdAt: string
  updatedAt: string
}

export type Product = {
  id: string
  title: string
  variant: string
  packaging: string
}

const collection = '/api/v1/monitorings'
const detail = (id: string) => `${collection}/${encodeURIComponent(id)}`

export function monitoringAPI(client: Pick<Keycloak, 'token'>, expire: () => void) {
  const request = authorizedRequest(client, expire)

  return {
    products: (signal: AbortSignal) => request<Product[]>('/api/v1/monitoring-products', signal),
    list: (signal: AbortSignal) => request<Monitoring[]>(collection, signal),
    get: (id: string, signal: AbortSignal) => request<Monitoring>(detail(id), signal),
    create: (productId: string, signal: AbortSignal) => request<Monitoring>(collection, signal, 'POST', { productId }),
    setActive: (id: string, active: boolean, signal: AbortSignal) =>
      request<Monitoring>(detail(id), signal, 'PATCH', { active }),
    remove: (id: string, signal: AbortSignal) => request<void>(detail(id), signal, 'DELETE'),
  }
}
