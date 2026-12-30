#!/usr/bin/env python3
"""Generate a synthetic two-column payslip table for parser tests.

The layout mirrors a typical Spanish payslip: the main table has CONCEPTO,
DEVENGO and DEDUCCION columns, followed by a totals block and a separate
contribution-bases table that must not be parsed as pay lines.
"""

from pathlib import Path

ITEMS = [
    ("CUANTIA", 20, 760),
    ("PRECIO", 70, 760),
    ("1", 130, 760),
    ("CONCEPTO", 170, 760),
    ("DEVENGO", 360, 760),
    ("DEDUCCIONES", 450, 760),

    ("30,00", 20, 735),
    ("56,1867", 70, 735),
    ("1", 130, 735),
    ("SALARIO BASE", 170, 735),
    ("1.685,60", 390, 735),

    ("30,00", 20, 710),
    ("7,3333", 70, 710),
    ("1", 130, 710),
    ("PRODUCTO EN ESPECIE 2", 170, 710),
    ("220,00", 390, 710),

    ("30,00", 20, 685),
    ("0,8333", 70, 685),
    ("2", 130, 685),
    ("TELETRABAJO", 170, 685),
    ("25,00", 390, 685),

    ("30,00", 20, 665),
    ("3,3973", 70, 665),
    ("1", 130, 665),
    ("ANTIGUEDAD", 170, 665),
    ("101,92", 390, 665),

    ("30,00", 20, 645),
    ("5,0363", 70, 645),
    ("1", 130, 645),
    ("PLUS CONVENIO", 170, 645),
    ("151,09", 390, 645),

    ("30,00", 20, 625),
    ("10,5463", 70, 625),
    ("1", 130, 625),
    ("PRORRATA PAGAS EXTRA", 170, 625),
    ("316,39", 390, 625),

    ("30,00", 20, 605),
    ("7,3333", 70, 605),
    ("2", 130, 605),
    ("PRODUCTO EN ESPECIE", 170, 605),
    ("220,00", 480, 605),

    ("2", 130, 585),
    ("DTO. CONT. COMUNES 4,85%", 170, 585),
    ("120,04", 480, 585),

    ("2", 130, 565),
    ("DTO.BASE ACCIDENTE 1,65%", 170, 565),
    ("40,84", 480, 565),

    ("2", 130, 545),
    ("RETENCION IRPF 15,10%", 170, 545),
    ("344,28", 480, 545),

    ("TOTAL DEVENGO", 360, 515),
    ("TOTAL DEDU.", 450, 515),
    ("2.500,00", 390, 490),
    ("725,16", 480, 490),

    ("LIQUIDO TOTAL A PERCIBIR", 360, 465),
    ("1.774,84", 480, 440),

    ("DETERMINACION DE LAS BASES DE COTIZACION", 20, 410),
    ("BASE SUJETA A RETENCION DEL IRPF", 20, 430),
    ("2.280,00", 390, 430),
    ("CONTINGENCIAS COMUNES", 20, 385),
    ("2.475,00", 390, 385),
]


def escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def build() -> bytes:
    content = []
    for text, x, y in ITEMS:
        content.append(f"BT /F1 9 Tf 1 0 0 1 {x} {y} Tm ({escape(text)}) Tj ET")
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
    target = Path(__file__).resolve().parent.parent / "samples" / "sample-nomina-columnas.pdf"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(build())
    print(target)
