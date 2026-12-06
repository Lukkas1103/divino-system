const ORDERS_UPDATED_EVENT = "frangueira:orders-updated";

export function notifyOrdersUpdated(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(ORDERS_UPDATED_EVENT));
  }
}

export function onOrdersUpdated(listener: () => void): () => void {
  if (typeof window === "undefined") {
    return () => undefined;
  }
  window.addEventListener(ORDERS_UPDATED_EVENT, listener);
  return () => window.removeEventListener(ORDERS_UPDATED_EVENT, listener);
}
