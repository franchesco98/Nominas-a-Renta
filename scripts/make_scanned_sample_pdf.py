#!/usr/bin/env python3
"""Generate a synthetic scanned-looking payslip PDF (image only).

Used to exercise the local OCR path. No real personal data is included.
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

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


def build() -> Image.Image:
    image = Image.new("RGB", (2480, 3508), "white")
    draw = ImageDraw.Draw(image)
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 48)
    y = 240
    for line in LINES:
        draw.text((220, y), line, fill="black", font=font)
        y += 84
    return image


if __name__ == "__main__":
    target = Path(__file__).resolve().parent.parent / "samples" / "sample-nomina-escaneada.pdf"
    target.parent.mkdir(parents=True, exist_ok=True)
    build().save(target, "PDF", resolution=300.0)
    print(target)
