/// <reference types="vite/client" />

declare module "pdfjs-dist/build/pdf.worker.min.mjs?url" {
  const src: string;
  export default src;
}

declare module "tesseract.js/dist/worker.min.js?url" {
  const src: string;
  export default src;
}

declare module "tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url" {
  const src: string;
  export default src;
}
