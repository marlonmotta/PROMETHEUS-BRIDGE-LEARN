/**
 * @file service-contract.test.ts
 * @description Testes de conformidade do WebAdapter com a interface IAppService.
 */

import { describe, it, expect } from "vitest";
import { WebAdapter } from "@/lib/services/web-adapter";
import type { IAppService } from "@/lib/services/types";

describe("IAppService - contrato", () => {
  it("WebAdapter implementa todos os métodos obrigatórios", () => {
    const adapter = new WebAdapter();

    expect(typeof adapter.loadPersonas).toBe("function");
    expect(typeof adapter.updatePersonasOnline).toBe("function");
    expect(typeof adapter.invalidatePersonasCache).toBe("function");
    expect(typeof adapter.deletePersona).toBe("function");
    expect(typeof adapter.addPersonaFromJson).toBe("function");
    expect(typeof adapter.invokeAI).toBe("function");
    expect(typeof adapter.checkOllama).toBe("function");
    expect(typeof adapter.listModels).toBe("function");
    expect(typeof adapter.testConnection).toBe("function");
    expect(typeof adapter.getApiKey).toBe("function");
    expect(typeof adapter.saveApiKey).toBe("function");
    expect(typeof adapter.deleteApiKey).toBe("function");
    expect(typeof adapter.exportFile).toBe("function");
  });

  it("loadPersonas retorna Promise de array de personas", async () => {
    const adapter = new WebAdapter();
    const result = await adapter.loadPersonas();
    expect(Array.isArray(result)).toBe(true);
  });

  it("checkOllama retorna false na web", async () => {
    const adapter = new WebAdapter();
    const result = await adapter.checkOllama();
    expect(result).toBe(false);
  });
});
