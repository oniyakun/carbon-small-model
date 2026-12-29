const FORMATS = {
  "image/jpeg": ["jpg", "jpeg", "jfif"],
  "image/png": ["png"],
  "image/webp": ["webp"],
  "image/gif": ["gif"],
  "image/avif": ["avif"],
};

type ImageMime = keyof typeof FORMATS;
export const IMAGE_ACCEPT = Object.keys(FORMATS).join(",");
const MAX_EDGE = 1280;
const MAX_BYTES = 1.5 * 1024 * 1024;

function imageMime(header: Uint8Array): ImageMime | null {
  const starts = (value: string, offset = 0) =>
    Array.from(value).every((char, index) => header[offset + index] === char.charCodeAt(0));
  if (starts("\xff\xd8\xff")) return "image/jpeg";
  if (starts("\x89PNG\r\n\x1a\n")) return "image/png";
  if (starts("RIFF") && starts("WEBP", 8)) return "image/webp";
  if (starts("GIF87a") || starts("GIF89a")) return "image/gif";
  if (starts("ftyp", 4)) {
    const boxSize = new DataView(header.buffer).getUint32(0);
    // AVIF can identify itself as the major brand or a compatible brand.
    for (let i = 8; i + 4 <= Math.min(boxSize, header.length); i += 4) {
      if (i !== 12 && (starts("avif", i) || starts("avis", i))) return "image/avif";
    }
  }
  return null;
}

function resized(source: ImageBitmap | HTMLCanvasElement, maxEdge: number) {
  const ratio = Math.min(1, maxEdge / Math.max(source.width, source.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(source.width * ratio));
  canvas.height = Math.max(1, Math.round(source.height * ratio));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("当前浏览器无法处理图片");
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Exports only re-encoded pixels, never the original file or its metadata. */
export function compressCanvas(canvas: HTMLCanvasElement): string {
  let edge = Math.min(MAX_EDGE, Math.max(canvas.width, canvas.height));
  if (!canvas.width || !canvas.height) throw new Error("无法读取空白画布");
  while (edge > 0) {
    const output = edge >= Math.max(canvas.width, canvas.height) ? canvas : resized(canvas, edge);
    // Browsers without WebP encoding return PNG. Both formats retain alpha.
    for (const quality of [0.86, 0.68]) {
      const url = output.toDataURL("image/webp", quality);
      if (!/^data:image\/(webp|png);base64,/.test(url)) throw new Error("图片编码失败");
      const length = url.length - url.indexOf(",") - 1;
      if (length > 0 && length <= MAX_BYTES * 4 / 3) return url;
      if (url.startsWith("data:image/png")) break;
    }
    edge = Math.floor(edge * 0.75);
  }
  throw new Error("图片压缩失败，请换一张图片");
}

export async function compressImageFile(file: File): Promise<string> {
  if (!file.size) throw new Error("图片文件为空，请重新选择");
  if (file.size > 25 * 1024 * 1024) throw new Error("图片不能超过 25 MB");
  const mime = imageMime(new Uint8Array(await file.slice(0, 1024).arrayBuffer()));
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!mime || (file.type && file.type !== mime) || !FORMATS[mime].includes(extension)) {
    throw new Error("图片格式不符，请选择 JPEG、PNG、WebP、GIF 或 AVIF 图片");
  }
  let image: ImageBitmap;
  try {
    // Decodes the first frame only and honors embedded camera orientation.
    image = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("图片已损坏或浏览器不支持该格式，请换一张图片");
  }
  try {
    return compressCanvas(resized(image, MAX_EDGE));
  } finally {
    image.close();
  }
}
