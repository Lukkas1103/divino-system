import { centsToDecimalString, subtractCents } from "./money";

export const CHICKEN_PRODUCT_ID = "1a45100d-f496-48a7-b2b5-3fd138ab6924";
export const SIDES_DISCOUNT = "6.90";

export function hasChickenSides(productId: string): boolean {
  return productId === CHICKEN_PRODUCT_ID;
}

export function chickenUnitPrice(price: string, productId: string, withSides: boolean): string {
  return hasChickenSides(productId) && !withSides
    ? centsToDecimalString(subtractCents(price, SIDES_DISCOUNT))
    : price;
}
