/**
 * @module download-blob
 * @description Utilitário leve para disparar download de um Blob no navegador.
 *
 * Isolado de `web-exporters.ts` para permitir code-splitting real das
 * bibliotecas pesadas `docx` e `jspdf` via dynamic import.
 */

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
