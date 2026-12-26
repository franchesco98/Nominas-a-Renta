#!/usr/bin/env python3
"""Generate a small synthetic payslip PDF for local parser tests.

The file is intentionally plain text and contains no real personal data.
"""

from pathlib import Path

LINES = [
    "NOMINA ENERO 2026",
    "Empresa Ejemplo S.L.",
    "Trabajador: Ejemplo",
    "Salario base 1.500,00",
    "Plus convenio 200,00",
    "DTO. CONT. COMUNES 150,00",
    "RETENCION IRPF 120,00",
    "Cobee comida 100,00",
    "BASE SUJETA A RETENCION DEL IRPF 1.700,00",
    "LIQUIDO A PERCIBIR 1.430,00",
]


def escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build() -> bytes:
    content = ["BT", "/F1 11 Tf", "50 780 Td"]
    for index, line in enumerate(LINES):
        if index:
            content.append("0 -18 Td")
        content.append(f"({escape(line)}) Tj")
    content.append("ET")
    stream = "\n".join(content).encode("latin-1")

    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
    ]

    output = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = [0]
    for number, body in enumerate(objects, start=1):
        offsets.append(len(output))
        output.extend(f"{number} 0 obj\n".encode())
        output.extend(body)
        output.extend(b"\nendobj\n")

    xref = len(output)
    output.extend(f"xref\n0 {len(objects) + 1}\n".encode())
    output.extend(b"0000000000 65535 f \n")
    for offset in offsets[1:]:
        output.extend(f"{offset:010d} 00000 n \n".encode())
    output.extend(
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    )
    return bytes(output)


if __name__ == "__main__":
    target = Path(__file__).resolve().parent.parent / "samples" / "sample-nomina.pdf"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(build())
    print(target)
