import { describe, expect, it } from "vitest";
import {
  centsToDecimalString,
  decimalStringToCents,
  formatBankMoneyInput,
  formatBRL,
  multiplyDecimalString,
  parseUserMoneyInput,
  subtractCents,
  sumDecimalStrings,
} from "./money";

describe("money utilities", () => {
  it("normalizes Brazilian comma and dot inputs into decimal strings", () => {
    expect(parseUserMoneyInput("29,90")).toBe("29.90");
    expect(parseUserMoneyInput("29.9")).toBe("29.90");
    expect(parseUserMoneyInput("45")).toBe("45.00");
    expect(parseUserMoneyInput("0,00")).toBe("0.00");
  });

  it("rejects negative, empty or non-numeric values", () => {
    expect(parseUserMoneyInput("")).toBeNull();
    expect(parseUserMoneyInput("-10.00")).toBeNull();
    expect(parseUserMoneyInput("abc")).toBeNull();
    expect(parseUserMoneyInput("12.345")).toBeNull();
  });

  it("avoids floating point rounding bugs in sums and multiplication", () => {
    expect(sumDecimalStrings(["0.10", "0.20"])).toBe("0.30");
    expect(multiplyDecimalString("19.99", 3)).toBe("59.97");
    expect(subtractCents("100.00", "35.40")).toBe(6460);
    expect(centsToDecimalString(6460)).toBe("64.60");
    expect(decimalStringToCents("12.34")).toBe(1234);
  });

  it("formats BRL currency", () => {
    expect(formatBRL("45.50")).toContain("45,50");
  });

  it("formats bank-style right-to-left money typing", () => {
    expect(formatBankMoneyInput("0,001")).toBe("0,01");
    expect(formatBankMoneyInput("0,010")).toBe("0,10");
    expect(formatBankMoneyInput("0,100")).toBe("1,00");
    expect(formatBankMoneyInput("1,000")).toBe("10,00");
    expect(formatBankMoneyInput("10,0")).toBe("1,00");
    expect(formatBankMoneyInput("")).toBe("0,00");
  });
});
