import heic2any from "heic2any";

// Keep JSON/base64 comfortably below Vercel's body-size limit. Small normal
// photos need no lossy preprocessing or canvas support at all.
const DIRECT_MAX_BYTES = 2_700_000;
const SUPPORTED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

function readDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("No se pudo abrir el archivo de imagen."));
    reader.readAsDataURL(blob);
  });
}

async function decodeImage(blob) {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch { /* older Safari and some HEIC files need an HTML image */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("No se pudo decodificar la imagen."));
      element.src = url;
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export async function prepareReceiptImage(file) {
  const ext = file.name?.split(".").pop()?.toLowerCase() || "";
  const mime = (file.type || "").toLowerCase();
  const inferred = ({ jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" })[ext];
  const directMime = SUPPORTED_MIME.has(mime) ? mime : (!mime || mime === "application/octet-stream") ? inferred : null;
  const isHeic = ["image/heic", "image/heif"].includes(mime) || ["heic", "heif"].includes(ext);
  if (!isHeic && !directMime && !mime.startsWith("image/")) throw new Error("Elige una foto JPG, PNG o HEIC.");
  if (!isHeic && directMime && file.size > 0 && file.size <= DIRECT_MAX_BYTES) {
    const dataUrl = await readDataUrl(file);
    const base64 = dataUrl.split(",")[1];
    if (!base64) throw new Error("La foto está vacía.");
    return { preview: `data:${directMime};base64,${base64}`, base64, mimeType: directMime };
  }
  let decoded;
  try {
    // Safari can open HEIC natively even when a HEIC conversion library fails.
    decoded = await decodeImage(file);
  } catch (error) {
    if (!isHeic) throw error;
    let blob = await heic2any({ blob: file, toType: "image/jpeg", quality: 0.92 });
    if (Array.isArray(blob)) blob = blob[0];
    decoded = await decodeImage(blob);
  }
  try {
    const scale = Math.min(1, 1600 / Math.max(decoded.width, decoded.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(decoded.width * scale));
    canvas.height = Math.max(1, Math.round(decoded.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx || !decoded.width || !decoded.height) throw new Error("No se pudo preparar la imagen.");
    // Preserve color and detail rather than darkening low-light receipts.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);
    let jpeg = canvas.toDataURL("image/jpeg", 0.85);
    if (jpeg.length > 3_600_000) jpeg = canvas.toDataURL("image/jpeg", 0.65);
    if (jpeg.length > 3_600_000 || !jpeg.includes(",")) throw new Error("La foto es demasiado grande. Prueba con una imagen más pequeña.");
    return { preview: jpeg, base64: jpeg.split(",")[1], mimeType: "image/jpeg" };
  } finally {
    decoded.release();
  }
}
