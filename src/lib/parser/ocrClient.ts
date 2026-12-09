/**
 * Browser-only client-side OCR wrapper powered by tesseract.js.
 * Loaded dynamically so server builds and Node unit tests stay lightweight.
 */
export interface OcrProgressUpdate {
  status: string;
  progress: number;
}

export async function extractTextFromImage(
  image: File | Blob | string,
  options?: {
    language?: string;
    onProgress?: (update: OcrProgressUpdate) => void;
  },
): Promise<string> {
  if (typeof window === "undefined") {
    throw new Error("OCR can only run in the browser environment.");
  }

  const language = options?.language ?? "eng+tha";
  const { createWorker } = await import("tesseract.js");

  const worker = await createWorker(language, undefined, {
    logger: (message) => {
      if (
        options?.onProgress &&
        typeof message.status === "string" &&
        typeof message.progress === "number"
      ) {
        options.onProgress({
          status: message.status,
          progress: Math.round(message.progress * 100),
        });
      }
    },
  });

  try {
    const result = await worker.recognize(image);
    return result.data.text.trim();
  } finally {
    await worker.terminate();
  }
}
