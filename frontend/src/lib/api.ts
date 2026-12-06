import type {
  AuthTokens,
  AuthUser,
  Customer,
  CustomerInput,
  DailySummary,
  DashboardResponse,
  HealthResponse,
  ItemCreateInput,
  ItemPatchInput,
  MovementCreateInput,
  OrderCreateInput,
  OrderDetail,
  OrderItem,
  OrderPatchInput,
  OrderStatus,
  OrderSummary,
  Payment,
  PaymentCreateInput,
  PaymentPatchInput,
  Place,
  Product,
  ProductCreateInput,
  ProductPatchInput,
  QueueEntry,
  StockAvailability,
  StockMovement,
  StockZeroInput,
  StockZeroResult,
} from "../types/api";

const STORAGE_KEY = "frangueira_auth_tokens";

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_URL as string | undefined;
  return configured && configured.trim() ? configured.trim().replace(/\/$/, "") : "/api";
}

export class ApiError extends Error {
  status: number;
  isNetworkError: boolean;

  constructor(message: string, status: number, isNetworkError = false) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.isNetworkError = isNetworkError;
  }
}

export function readStoredTokens(): AuthTokens | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<AuthTokens>;
    if (!parsed.access_token || !parsed.refresh_token) {
      return null;
    }
    return parsed as AuthTokens;
  } catch {
    return null;
  }
}

export function storeTokens(tokens: AuthTokens | null): void {
  try {
    if (!tokens) {
      window.localStorage.removeItem(STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tokens));
  } catch {
    // Ignore storage quota or private mode issues gracefully
  }
}

type UnauthorizedListener = () => void;
let unauthorizedListener: UnauthorizedListener | null = null;
let refreshInFlight: Promise<AuthTokens | null> | null = null;

export function setUnauthorizedListener(listener: UnauthorizedListener | null): void {
  unauthorizedListener = listener;
}

export function extractErrorMessage(payload: unknown, status: number): string {
  if (payload && typeof payload === "object" && "detail" in payload) {
    const detail = (payload as { detail: unknown }).detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail;
    }
    if (Array.isArray(detail) && detail.length > 0) {
      const messages = detail
        .map((entry) => {
          if (entry && typeof entry === "object" && "msg" in entry) {
            return String((entry as { msg: unknown }).msg).replace(/^Value error,\s*/i, "");
          }
          return null;
        })
        .filter((m): m is string => Boolean(m));
      if (messages.length > 0) {
        return messages.join("; ");
      }
    }
  }
  if (status === 401) {
    return "Sessão expirada ou credenciais inválidas.";
  }
  if (status === 403) {
    return "Conta sem permissão para operar esta loja.";
  }
  if (status === 404) {
    return "Registro não encontrado.";
  }
  if (status === 503) {
    return "Serviço temporariamente indisponível.";
  }
  return `Erro inesperado (${status}).`;
}

async function parseJsonSafe(response: Response): Promise<unknown> {
  if (response.status === 204) {
    return null;
  }
  const text = await response.text();
  if (!text) {
    return null;
  }
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function performRefresh(): Promise<AuthTokens | null> {
  if (refreshInFlight) {
    return refreshInFlight;
  }
  const current = readStoredTokens();
  if (!current?.refresh_token) {
    return null;
  }
  refreshInFlight = (async () => {
    try {
      const response = await fetch(`${getApiBaseUrl()}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: current.refresh_token }),
      });
      if (!response.ok) {
        storeTokens(null);
        unauthorizedListener?.();
        return null;
      }
      const nextTokens = (await parseJsonSafe(response)) as AuthTokens | null;
      if (!nextTokens?.access_token || !nextTokens?.refresh_token) {
        storeTokens(null);
        unauthorizedListener?.();
        return null;
      }
      storeTokens(nextTokens);
      return nextTokens;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  body?: unknown;
  auth?: boolean;
  retryOn401?: boolean;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, auth = true, retryOn401 = true } = options;
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (auth) {
    const tokens = readStoredTokens();
    if (!tokens?.access_token) {
      throw new ApiError("Faça login para continuar.", 401);
    }
    headers["Authorization"] = `Bearer ${tokens.access_token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(
      "Sem comunicação com o servidor. Verifique a conexão e tente novamente.",
      0,
      true
    );
  }

  if (response.status === 401 && auth && retryOn401) {
    const refreshed = await performRefresh();
    if (refreshed) {
      return apiRequest<T>(path, { method, body, auth, retryOn401: false });
    }
    storeTokens(null);
    unauthorizedListener?.();
  }

  const payload = await parseJsonSafe(response);
  if (!response.ok) {
    throw new ApiError(extractErrorMessage(payload, response.status), response.status);
  }

  return payload as T;
}

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export const api = {
  health: () => apiRequest<HealthResponse>("/health", { auth: false }),

  login: async (email: string, password: string): Promise<AuthTokens> => {
    const tokens = await apiRequest<AuthTokens>("/auth/login", {
      method: "POST",
      body: { email, password },
      auth: false,
    });
    storeTokens(tokens);
    return tokens;
  },

  me: () => apiRequest<AuthUser>("/auth/me"),

  dashboard: () => apiRequest<DashboardResponse>("/dashboard"),

  queue: () => apiRequest<QueueEntry[]>("/preparacao/fila"),

  products: {
    list: (ativo?: boolean) =>
      apiRequest<Product[]>(`/produtos${buildQuery({ ativo, limit: 200 })}`),
    get: (id: string) => apiRequest<Product>(`/produtos/${id}`),
    create: (input: ProductCreateInput) =>
      apiRequest<Product>("/produtos", { method: "POST", body: input }),
    update: (id: string, input: ProductPatchInput) =>
      apiRequest<Product>(`/produtos/${id}`, { method: "PATCH", body: input }),
  },

  stock: {
    list: (filters?: { produto_id?: string; local?: Place }) =>
      apiRequest<StockAvailability[]>(
        `/estoque${buildQuery({
          produto_id: filters?.produto_id,
          local: filters?.local,
        })}`
      ),
    movements: (produto_id?: string, limit = 100, data?: string) =>
      apiRequest<StockMovement[]>(
        `/estoque/movimentacoes${buildQuery({ produto_id, data, limit })}`
      ),
    move: (input: MovementCreateInput) =>
      apiRequest<StockMovement>("/estoque/movimentacoes", {
        method: "POST",
        body: input,
      }),
    zero: (input?: StockZeroInput) =>
      apiRequest<StockZeroResult>("/estoque/zerar", {
        method: "POST",
        body: input ?? {},
      }),
  },

  customers: {
    list: (limit = 200) => apiRequest<Customer[]>(`/clientes${buildQuery({ limit })}`),
    create: (input: CustomerInput) =>
      apiRequest<Customer>("/clientes", { method: "POST", body: input }),
    update: (id: string, input: Partial<CustomerInput>) =>
      apiRequest<Customer>(`/clientes/${id}`, { method: "PATCH", body: input }),
  },

  orders: {
    list: (status?: OrderStatus, limit = 100, data?: string) =>
      apiRequest<OrderSummary[]>(`/pedidos${buildQuery({ status, data, limit })}`),
    dailySummary: (data?: string) =>
      apiRequest<DailySummary>(`/pedidos/resumo-dia${buildQuery({ data })}`),
    get: (id: string) => apiRequest<OrderDetail>(`/pedidos/${id}`),
    create: (input: OrderCreateInput) =>
      apiRequest<OrderSummary>("/pedidos", { method: "POST", body: input }),
    update: (id: string, input: OrderPatchInput) =>
      apiRequest<OrderDetail>(`/pedidos/${id}`, { method: "PATCH", body: input }),
    addItem: (orderId: string, input: ItemCreateInput) =>
      apiRequest<OrderItem>(`/pedidos/${orderId}/itens`, { method: "POST", body: input }),
    updateItem: (orderId: string, itemId: string, input: ItemPatchInput) =>
      apiRequest<OrderItem>(`/pedidos/${orderId}/itens/${itemId}`, {
        method: "PATCH",
        body: input,
      }),
    deleteItem: (orderId: string, itemId: string) =>
      apiRequest<null>(`/pedidos/${orderId}/itens/${itemId}`, { method: "DELETE" }),
    confirm: (id: string) =>
      apiRequest<OrderDetail>(`/pedidos/${id}/confirmar`, { method: "POST" }),
    prepare: (id: string) =>
      apiRequest<OrderDetail>(`/pedidos/${id}/preparar`, { method: "POST" }),
    ready: (id: string) =>
      apiRequest<OrderDetail>(`/pedidos/${id}/pronto`, { method: "POST" }),
    depart: (id: string) =>
      apiRequest<OrderDetail>(`/pedidos/${id}/sair`, { method: "POST" }),
    conclude: (id: string) =>
      apiRequest<OrderDetail>(`/pedidos/${id}/concluir`, { method: "POST" }),
    cancel: (id: string) =>
      apiRequest<OrderDetail>(`/pedidos/${id}/cancelar`, { method: "POST" }),
  },

  payments: {
    create: (orderId: string, input: PaymentCreateInput) =>
      apiRequest<Payment>(`/pedidos/${orderId}/pagamentos`, { method: "POST", body: input }),
    update: (paymentId: string, input: PaymentPatchInput) =>
      apiRequest<Payment>(`/pagamentos/${paymentId}`, { method: "PATCH", body: input }),
  },
};
