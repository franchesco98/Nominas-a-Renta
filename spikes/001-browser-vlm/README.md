# Spike 001: lector local con Qwen3-VL-2B

## Pregunta

¿Puede un VLM pequeño ejecutado en el navegador leer una nómina española y devolver directamente el JSON de líneas y anclas, de forma que la app no tenga que reconstruir la tabla por geometría?

## Enfoque

- Modelo: `onnx-community/Qwen3-VL-2B-Instruct-ONNX` (base Apache-2.0), ejecutado con `@huggingface/transformers` v4.4.0 y WebGPU. Todos los componentes usan cuantización `q4f16` para reducir la memoria gráfica.
- La página se renderiza a 1,25× para no disparar el número de tokens visuales; el modelo recibe una imagen, no el texto de pdf.js.
- Página aislada: `spikes/001-browser-vlm/index.html`. No forma parte del flujo de la app ni toca la sesión.
- El modelo recibe un prompt cerrado y devuelve `lines` con `section`, `concept` y `amount`, más las cuatro anclas.
- La salida se valida con `src/core/vlm.ts` (`parseVlmExtraction`). Las reglas actuales (`defaultClassifier`) siguen asignando `kind` y casilla; el VLM no decide el tratamiento fiscal.
- El botón "Rellenar con JSON de ejemplo" prueba el mapeo y la tabla sin descargar el modelo.

## Cómo probarlo

```bash
export PATH="$HOME/.nvm/versions/node/v24.21.0/bin:$PATH"
npm run dev -- --host 127.0.0.1 --port 5173
```

Abre `http://127.0.0.1:5173/spikes/001-browser-vlm/` en Chrome o Edge con WebGPU. Elige un PDF y pulsa "Analizar con VLM local". La primera vez descarga los pesos (~1,4 GB en q4f16) desde Hugging Face y los deja en la caché del navegador.

Si falla con `OrtRun ... [Device] is lost`, la GPU ha perdido el contexto: suele ser falta de memoria gráfica o un prefill demasiado grande. La spike ya usa `q4f16` en los tres componentes y renderiza a 1,25×; si sigue fallando, cierra pestañas con GPU, prueba en Chrome/Edge con aceleración por hardware o baja a Qwen3-VL-0.8B/PaddleOCR-VL.

No se ha probado con el modelo real en el entorno del asistente: el Chrome headless no tiene adaptador WebGPU y el host solo dispone de 2 GB de RAM. La página arranca, el selector de fichero funciona, el camino de error de WebGPU está verificado y el parser/mapeo están cubiertos por tests.

## Qué medir

1. ¿Devuelve todas las líneas con importe de la tabla principal?
2. ¿Los importes son exactamente los del PDF, sin redondeos ni invenciones?
3. ¿Separa bien devengos de deducciones?
4. ¿Las cuatro anclas coinciden con el parser actual?
5. ¿Cuánto tarda la primera carga y cuánto cada página?
6. ¿Cuánta memoria consume en un portátil normal?

## Señal de éxito

El spike solo pasa si, con revisión humana, **ningún importe queda mal sin que las comprobaciones aritméticas lo detecten**. Un JSON bonito con un número cambiado no es éxito.

## Verdict: PARTIAL — pendiente de ejecución real

### What worked

- La página aislada y el flujo de selección de PDF funcionan.
- `parseVlmExtraction` acepta JSON con fences y números en formato español; rechaza texto sin JSON, secciones inválidas, líneas sin importe y listas vacías.
- El mapeo de ejemplo produce las casillas esperadas: `0003 = 2.280,00`, `0004 = 220,00`, `0013 = 160,88`, `0596 = 344,28`.
- Tests del proyecto: 76 en verde; `tsc -b && vite build` correcto.

### What didn't / still pending

- No se ha ejecutado inferencia real con Qwen3-VL-2B: el navegador disponible no tiene adaptador WebGPU y la máquina no tiene RAM para un 2B.
- No se ha medido calidad, latencia ni consumo de memoria en un equipo con GPU.

### Surprises

- El modelo ONNX comunitario no declara licencia en su ficha; la licencia del modelo base `Qwen/Qwen3-VL-2B-Instruct` es Apache-2.0. Antes de publicar el flujo hay que confirmar la cadena de licencias de la conversión ONNX.

### Recommendation for the real build

- Mantener el parser determinista como camino por defecto y Tesseract como OCR local.
- Usar el VLM solo como extracción opt-in para nóminas escaneadas o maquetas que el parser no reconozca.
- No integrar el `kind` del VLM sin pasar por reglas y validación; el JSON debe ser un candidato, no la verdad.
- Si el modelo real no deja los importes exactos, no sustituir Tesseract.
