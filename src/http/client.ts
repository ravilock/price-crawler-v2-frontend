import type Keycloak from 'keycloak-js'
import { formatDate } from '../format'

type ErrorBody = {
  code?: string
  message?: string
  fieldErrors?: Record<string, string>
  existingOfferId?: string
  retryAt?: string
}

export class APIError extends Error {
  constructor(
    readonly status: number,
    readonly code = '',
    readonly detail = '',
    readonly fieldErrors: Record<string, string> = {},
    readonly existingOfferId = '',
    readonly retryAt = '',
  ) {
    super(detail || `API returned HTTP ${status}`)
  }
}

const messages: Record<string, string> = {
  invalid_input: 'Algum campo está inválido.',
  product_not_found: 'Este produto não está disponível.',
  temporarily_unavailable: 'O serviço está temporariamente indisponível. Atualize antes de tentar de novo.',
  duplicate_offer: 'Esta URL já está cadastrada.',
  product_conflict: 'Este identificador já pertence a outro produto. Use outro identificador.',
  link_conflict: 'A oferta já está ligada de outro jeito.',
  identity_mismatch: 'A evidência não confere com o produto.',
  review_conflict: 'Esta revisão já tem outra decisão.',
  offer_not_found: 'Esta oferta não está disponível.',
  collection_not_found: 'Não há coleta com esta chave.',
  request_key_conflict: 'Esta chave já foi usada em outra oferta.',
  url_not_approved: 'A URL não está na fonte aprovada.',
  offer_limit_reached: 'A fonte chegou ao limite de ofertas ativas.',
  source_paused: 'A fonte está em pausa. Confira o modo e o estado antes de pedir outra coleta.',
  discovery_not_approved: 'A descoberta não está aprovada para esta fonte.',
  link_required: 'Ligue a oferta a um produto antes de pedir a coleta.',
  source_cooldown: 'A fonte está em espera. Tente de novo mais tarde.',
  source_busy: 'A fonte está ocupada. Tente de novo mais tarde.',
  source_unreachable: 'A fonte não respondeu.',
  source_data_invalid: 'Os dados da fonte vieram inválidos.',
  review_not_found: 'Esta revisão não está disponível.',
}

const fieldMessages: Record<string, string> = {
  'Enter a value': 'Informe um valor.',
  'Use the correct value type': 'Use o tipo certo.',
  'Use the correct format': 'Use o formato certo.',
  'Enter a positive whole number': 'Informe um número inteiro positivo.',
  'Use an empty body': 'Envie a requisição sem corpo.',
}

const fieldNames: Record<string, string> = {
  targetPriceCents: 'Preço alvo',
  productId: 'Produto',
  sourceId: 'Fonte',
  url: 'URL',
  reason: 'Motivo',
  name: 'Nome',
  body: 'Corpo da requisição',
  title: 'Título',
  brand: 'Marca',
  model: 'Modelo',
  gtin: 'GTIN',
  variant: 'Variante',
  'variant.description': 'Variante',
  packaging: 'Embalagem',
  'packaging.description': 'Embalagem',
  unitCount: 'Unidades',
  'packaging.unitCount': 'Unidades',
  evidenceMethod: 'Evidência',
  evidenceReference: 'Referência da evidência',
  observedGtin: 'GTIN observado',
  observedBrand: 'Marca observada',
  observedModel: 'Modelo observado',
  observedVariant: 'Variante observada',
  observedPackaging: 'Embalagem observada',
  active: 'Situação',
  decision: 'Resultado',
}

export function apiMessage(error: unknown, fallback: string) {
  if (!(error instanceof APIError) || error.status === 401) return ''
  if (error.code === 'duplicate_offer' && error.existingOfferId) {
    return `Esta URL já está cadastrada. Identificador: ${error.existingOfferId}.`
  }
  if (error.code && messages[error.code]) return messages[error.code]
  if (error.status === 403) return 'Acesso negado para o seu papel.'
  if (error.status === 404) return 'O registro não está disponível.'
  if (error.status === 409) {
    return error.existingOfferId
      ? `Esta oferta já existe. Identificador: ${error.existingOfferId}.`
      : 'A alteração conflita com o que já está salvo.'
  }
  if (error.status === 429) return 'A operação está em pausa. Tente de novo mais tarde.'
  if (error.status >= 500) return 'O serviço está temporariamente indisponível. Confira o estado atual antes de tentar de novo.'
  return fallback
}

export function explainError(error: unknown, fallback: string) {
  if (!(error instanceof APIError)) return fallback
  if (error.status === 401) return ''
  const message = apiMessage(error, fallback)
  const fields = Object.entries(error.fieldErrors)
    .map(([name, issue]) => `${fieldNames[name] ?? name}: ${fieldMessages[issue] ?? issue}`)
    .join(' ')
  const retry = error.retryAt ? ` Tente de novo depois de ${formatDate(error.retryAt)}.` : ''
  return `${message}${fields ? ` ${fields}` : ''}${retry}`.trim()
}

async function failed(response: Response) {
  let body: ErrorBody = {}
  try {
    body = await response.json()
  } catch {
    body = {}
  }
  return new APIError(response.status, body.code ?? '', body.message ?? '', body.fieldErrors ?? {}, body.existingOfferId ?? '', body.retryAt ?? '')
}

export async function publicRequest<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) })
  if (!response.ok) throw await failed(response)
  return response.json()
}

export function authorizedRequest(client: Pick<Keycloak, 'token'>, expire: () => void) {
  return async function request<T>(
    path: string,
    signal: AbortSignal,
    method = 'GET',
    body?: object,
    headers?: Record<string, string>,
  ): Promise<T> {
    if (!client.token) {
      expire()
      throw new APIError(401)
    }
    const response = await fetch(path, {
      method,
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      headers: {
        Authorization: `Bearer ${client.token}`,
        ...(body && { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (response.status === 401) expire()
    if (!response.ok) throw await failed(response)
    return response.status === 204 ? undefined as T : await response.json()
  }
}
