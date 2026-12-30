export type PdfPasswordFailure = "required" | "incorrect";

export class PdfPasswordError extends Error {
  readonly reason: PdfPasswordFailure;

  constructor(reason: PdfPasswordFailure) {
    super(
      reason === "required"
        ? "El PDF necesita una contraseña."
        : "La contraseña del PDF no es correcta.",
    );
    this.name = "PdfPasswordError";
    this.reason = reason;
  }
}

export function rememberPassword(passwords: readonly string[], password: string): string[] {
  if (!password || passwords.includes(password)) return [...passwords];
  return [...passwords, password];
}
