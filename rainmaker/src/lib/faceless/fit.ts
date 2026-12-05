import "server-only";

/**
 * A picture cropped to the video's frame and saved as a JPEG. AI pictures
 * arrive as large PNGs, and a long video has dozens: this keeps each one to
 * a few hundred kilobytes.
 */
export async function fitPicture(bytes: Buffer, mime: string, frame: { w: number; h: number }): Promise<{ bytes: Buffer; mime: string }> {
  try {
    const { default: sharp } = await import("sharp");
    const out = await sharp(bytes, { failOn: "none" })
      .rotate()
      .resize(frame.w, frame.h, { fit: "cover", position: sharp.strategy.attention, withoutEnlargement: true })
      .jpeg({ quality: 84, mozjpeg: true })
      .toBuffer();
    return { bytes: out, mime: "image/jpeg" };
  } catch (err) {
    // Keep the original rather than lose a picture that was paid for.
    console.error("[rainmaker] picture resize", err);
    return { bytes, mime };
  }
}
