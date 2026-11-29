import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, extractErrorMessage, readStoredTokens, storeTokens } from "./api";

describe("API client", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("extracts string and Pydantic validation array error details", () => {
    expect(extractErrorMessage({ detail: "Estoque livre insuficiente" }, 409)).toBe(
      "Estoque livre insuficiente"
    );
    expect(
      extractErrorMessage(
        { detail: [{ msg: "Value error, Informe fuso horário no agendamento" }] },
        422
      )
    ).toBe("Informe fuso horário no agendamento");
  });

  it("refreshes token once on 401 and retries original request", async () => {
    storeTokens({
      access_token: "old-access",
      refresh_token: "valid-refresh",
      expires_in: 3600,
      token_type: "bearer",
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ detail: "Sessão expirada" }), { status: 401 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: "new-access",
            refresh_token: "new-refresh",
            expires_in: 3600,
            token_type: "bearer",
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            pedidos_abertos: [],
            frangos: { congelados: 10, frangueira: 5, reservados: 1, sem_reserva: 4 },
          }),
          { status: 200 }
        )
      );

    vi.stubGlobal("fetch", fetchMock);

    const data = await api.dashboard();
    expect(data.frangos.sem_reserva).toBe(4);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(readStoredTokens()?.access_token).toBe("new-access");
  });

  it("throws ApiError when unauthenticated without stored token", async () => {
    await expect(api.dashboard()).rejects.toBeInstanceOf(ApiError);
  });
});
