import { describe, expect, it } from "vitest";
import { documentPdfFilename } from "../src/utils/pdf-name";

describe("documentPdfFilename", () => {
  it("usa el número lineal y el nombre del bar", () => {
    expect(documentPdfFilename("FAC_2026", 100, "Bar La Esquina")).toBe("FAC 100-2026 Bar La Esquina.pdf");
  });
  it("limpia caracteres que no valen en un nombre de archivo", () => {
    expect(documentPdfFilename("ALB_2026", 7, 'Café/Bar "El: Sol"?')).toBe("ALB 7-2026 Café Bar El Sol.pdf");
  });
  it("sin cliente o sin número no rompe", () => {
    expect(documentPdfFilename("FAC_2026", 101, null)).toBe("FAC 101-2026.pdf");
    expect(documentPdfFilename("FAC_2026", null, "Bar")).toBe("Borrador Bar.pdf");
  });
});
