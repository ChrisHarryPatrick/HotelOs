const MAX_SIDE = 1600;

export async function prepareImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) throw new Error(`${file.name || 'That file'} is not a picture.`);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(`${file.name || 'That picture'} could not be read. Use a JPEG, PNG or WebP photo.`);
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This device cannot process pictures.');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob: Blob | null = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.82));
  if (!blob) throw new Error('The picture could not be prepared.');
  return new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
}
