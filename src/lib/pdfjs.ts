import { getDocument, GlobalWorkerOptions, PasswordResponses } from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = workerSrc;

export function openPdf(data: Uint8Array, password?: string) {
  return getDocument({
    data,
    useWorkerFetch: false,
    ...(password !== undefined ? { password } : {}),
  });
}

export function passwordFailure(error: unknown): "required" | "incorrect" | null {
  if (typeof error !== "object" || error === null) return null;
  if ((error as { name?: string }).name !== "PasswordException") return null;
  return (error as { code?: number }).code === PasswordResponses.INCORRECT_PASSWORD ? "incorrect" : "required";
}
