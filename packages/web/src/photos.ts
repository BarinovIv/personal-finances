/** Длинная сторона фотографии чека не превышает этого, пиксели. */
export const MAX_PHOTO_SIDE = 1600
/** Качество JPEG при сжатии фото чека. */
export const PHOTO_JPEG_QUALITY = 0.8

/**
 * Сжимает фото чека: уменьшает до `MAX_PHOTO_SIDE` по длинной стороне и отдаёт JPEG data URL,
 * чтобы фотографии не раздували журнал и обмен с сервером. Увеличивать маленькие фото не нужно.
 */
export const compressPhoto = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      let data: string
      try {
        const scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(image.naturalWidth, image.naturalHeight))
        const canvas = document.createElement("canvas")
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
        const context = canvas.getContext("2d")
        if (!context) throw new Error("canvas is not available")
        context.drawImage(image, 0, 0, canvas.width, canvas.height)
        data = canvas.toDataURL("image/jpeg", PHOTO_JPEG_QUALITY)
      } catch {
        URL.revokeObjectURL(url)
        reject(new Error("compression failed"))
        return
      }
      URL.revokeObjectURL(url)
      resolve(data)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error("failed to load image"))
    }
    image.src = url
  })
