export type PreparedMealPhoto = {
  mimeType: 'image/jpeg';
  data: string;
  preview: string;
};

export async function prepareMealPhoto(file: File): Promise<PreparedMealPhoto> {
  if (!file.type.startsWith('image/')) throw new Error('Bitte wähle eine Bilddatei aus.');
  if (file.size > 15 * 1024 * 1024) throw new Error('Das Foto ist zu groß. Bitte wähle ein Bild unter 15 MB.');

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Das Foto konnte nicht gelesen werden. Bitte nutze JPG, PNG oder WebP.'));
      image.src = objectUrl;
    });

    const renderPhoto = async (maxEdge: number, quality: number): Promise<Blob> => {
      const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
      const width = Math.max(1, Math.round(image.naturalWidth * scale));
      const height = Math.max(1, Math.round(image.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error('Das Foto konnte nicht vorbereitet werden.');
      context.drawImage(image, 0, 0, width, height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (!blob) throw new Error('Das Foto konnte nicht komprimiert werden.');
      return blob;
    };

    let blob = await renderPhoto(1500, 0.8);
    if (blob.size > 2.5 * 1024 * 1024) blob = await renderPhoto(1200, 0.68);
    if (blob.size > 2.5 * 1024 * 1024) throw new Error('Das Foto ist auch nach der Komprimierung zu groß. Bitte wähle ein kleineres Bild.');

    const preview = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Das Foto konnte nicht vorbereitet werden.'));
      reader.onerror = () => reject(new Error('Das Foto konnte nicht vorbereitet werden.'));
      reader.readAsDataURL(blob);
    });
    const data = preview.split(',')[1];
    if (!data) throw new Error('Das Foto konnte nicht vorbereitet werden.');
    return { mimeType: 'image/jpeg', data, preview };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
