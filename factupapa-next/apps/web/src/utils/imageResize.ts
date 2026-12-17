/** Reduce una foto del móvil a un JPEG ligero (máx. 480 px) y la devuelve en base64, lista para subir. */
export async function resizeToJpegBase64(file: File, maxSide = 480, quality = 0.78): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("not_image");
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no_canvas");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob || blob.size > 250_000) throw new Error("too_big");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Lado (px) de las fotos de producto del portal: todas cuadradas y del mismo tamaño. */
export const PRODUCT_PHOTO_SIDE = 480;

/**
 * Foto de producto uniforme: recorte cuadrado centrado (cubriendo todo el cuadrado), fondo blanco bajo las transparencias
 * y JPEG ligero. Cualquier foto de entrada (vertical, horizontal, PNG, WebP…) sale con el mismo formato y unos 20–50 KB.
 */
export async function resizeToSquareJpegBase64(file: File, side = PRODUCT_PHOTO_SIDE, quality = 0.8): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("not_image");
  const bitmap = await createImageBitmap(file);
  const crop = Math.min(bitmap.width, bitmap.height);
  const sx = (bitmap.width - crop) / 2;
  const sy = (bitmap.height - crop) / 2;
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no_canvas");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, side, side);
  context.imageSmoothingQuality = "high";
  context.drawImage(bitmap, sx, sy, crop, crop, 0, 0, side, side);
  bitmap.close?.();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob || blob.size > 250_000) throw new Error("too_big");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
