import type Keycloak from 'keycloak-js'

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

export class MonitoringAPIError extends Error {
  constructor(readonly status: number) {
    super(`Monitoring API returned HTTP ${status}`)
  }
}

const collection = '/api/v1/monitorings'
const detail = (id: string) => `${collection}/${encodeURIComponent(id)}`

export function monitoringAPI(client: Pick<Keycloak, 'token'>, expire: () => void) {
  async function request<T>(path: string, signal: AbortSignal, method = 'GET', body?: object): Promise<T> {
    if (!client.token) {
      expire()
      throw new MonitoringAPIError(401)
    }
    const response = await fetch(path, {
      method,
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      headers: {
        Authorization: `Bearer ${client.token}`,
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (response.status === 401) expire()
    if (!response.ok) throw new MonitoringAPIError(response.status)
    return response.status === 204 ? undefined as T : await response.json()
  }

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
