import {
  AutoModelForImageTextToText,
  AutoProcessor,
  RawImage,
  type Tensor,
} from "@huggingface/transformers";
import { parseVlmExtraction, type VlmExtraction } from "../core/vlm";
import { PdfPasswordError } from "../core/password";
import { openPdf, passwordFailure } from "./pdfjs";

export const VLM_MODEL_ID = "onnx-community/Qwen3-VL-2B-Instruct-ONNX";
const VLM_MODEL_DTYPE = {
  embed_tokens: "q4f16",
  vision_encoder: "q4f16",
  decoder_model_merged: "q4f16",
} as const;
const VLM_RENDER_SCALE = 1.25;
const VLM_MAX_NEW_TOKENS = 2048;

export const VLM_PROMPT = `Eres un lector experto de nóminas españolas. Analiza la imagen de la nómina y devuelve SOLO un objeto JSON válido, sin markdown ni explicaciones.

Formato exacto:
{
  "lines": [
    { "section": "devengos" | "deducciones", "concept": "texto del concepto", "amount": 123.45 }
  ],
  "irpfBase": number | null,
  "netPay": number | null,
  "totalDevengos": number | null,
  "totalDeducciones": number | null
}

Reglas:
- Incluye todas las líneas de concepto con importe de la tabla principal, tanto devengos como deducciones.
- Cada línea debe ir en la sección donde aparece. No inventes líneas ni importes.
- Copia los conceptos tal como aparecen, sin traducirlos ni abreviarlos.
- Copia los importes exactamente; no los redondees ni los corrijas para que cuadren.
- Ignora cabeceras, DNI, IBAN, bases intermedias, costes de empresa y textos que no sean líneas con importe.
- Lee los totales de los rótulos si aparecen; si no, usa null. La base de retención es "BASE SUJETA A RETENCIÓN DEL IRPF", no la base de cotización.
- Si no puedes leer una línea con seguridad, omítela antes que inventarla.`;

export interface VlmProgress {
  status: string;
  file?: string;
  loaded?: number;
  total?: number;
  progress?: number;
}

export type VlmRuntime = {
  processor: Awaited<ReturnType<typeof AutoProcessor.from_pretrained>>;
  model: Awaited<ReturnType<typeof AutoModelForImageTextToText.from_pretrained>>;
};

export interface VlmPageResult {
  raw: string;
  extraction: VlmExtraction;
}

function webGpuAvailable(): boolean {
  const navigatorWithGpu = navigator as Navigator & {
    gpu?: { requestAdapter(): Promise<unknown> };
  };
  return Boolean(navigatorWithGpu.gpu);
}

export async function loadVlmRuntime(
  onProgress?: (progress: VlmProgress) => void,
): Promise<VlmRuntime> {
  if (!webGpuAvailable()) {
    throw new Error("Este navegador no ofrece WebGPU. El lector VLM local necesita WebGPU.");
  }

  const adapter = await (
    navigator as Navigator & {
      gpu?: { requestAdapter(): Promise<unknown> };
    }
  ).gpu?.requestAdapter();
  if (!adapter) {
    throw new Error("WebGPU no ha encontrado un adaptador utilizable en este equipo.");
  }

  onProgress?.({ status: "loading-processor", file: VLM_MODEL_ID });
  const processor = await AutoProcessor.from_pretrained(VLM_MODEL_ID);

  onProgress?.({ status: "loading-model", file: VLM_MODEL_ID });
  const model = await AutoModelForImageTextToText.from_pretrained(VLM_MODEL_ID, {
    device: "webgpu",
    dtype: VLM_MODEL_DTYPE,
    progress_callback: (progress) => {
      onProgress?.(progress as VlmProgress);
    },
  });

  return { processor, model };
}

async function renderFirstPage(file: File, password?: string): Promise<RawImage> {
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = openPdf(data, password);

  try {
    const pdf = await loadingTask.promise;
    const page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: VLM_RENDER_SCALE });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);

    await page.render({ canvas, viewport }).promise;
    const image = await RawImage.fromCanvas(canvas);
    page.cleanup();
    return image;
  } finally {
    await loadingTask.destroy();
  }
}

export async function extractFirstPageWithVlm(
  runtime: VlmRuntime,
  file: File,
  password?: string,
): Promise<VlmPageResult> {
  let image: RawImage;
  try {
    image = await renderFirstPage(file, password);
  } catch (error) {
    const reason = passwordFailure(error);
    if (reason) throw new PdfPasswordError(reason);
    throw error;
  }

  const messages = [
    {
      role: "user",
      content: [{ type: "image" }, { type: "text", text: VLM_PROMPT }],
    },
  ];
  const prompt = runtime.processor.apply_chat_template(messages, { add_generation_prompt: true });
  const inputs = await runtime.processor(prompt, image);
  const outputs = await runtime.model.generate({
    ...inputs,
    max_new_tokens: VLM_MAX_NEW_TOKENS,
    do_sample: false,
  });
  const generated = (outputs as Tensor).slice(null, [inputs.input_ids.dims.at(-1), null]);
  const raw = runtime.processor.batch_decode(generated, { skip_special_tokens: true })[0];

  return { raw, extraction: parseVlmExtraction(raw) };
}
