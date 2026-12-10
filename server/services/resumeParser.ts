import path from 'path';

export interface ParsedResumeInput {
  fileName: string;
  extractedText: string;
  fileBase64?: string;
  fileMimeType?: string;
  extractionMethod: 'pdf_text' | 'plain_text' | 'image_vision' | 'pdf_vision_fallback';
  pageCount?: number;
}

async function extractPdfText(buffer: Buffer): Promise<{ text: string; numpages?: number }> {
  // Dynamically load pdf-parse cleanly across ESM/CJS builds
  const mod = (await import('pdf-parse')) as any;
  if (typeof mod.PDFParse === 'function') {
    const parser = new mod.PDFParse({ data: buffer });
    try {
      const result = await parser.getText();
      return { text: String(result?.text || '').trim(), numpages: result?.total };
    } finally {
      if (typeof parser.destroy === 'function') {
        await parser.destroy().catch(() => {});
      }
    }
  }
  const fn = typeof mod.default === 'function' ? mod.default : typeof mod === 'function' ? mod : null;
  if (fn) {
    const data = await fn(buffer);
    return { text: String(data?.text || '').trim(), numpages: data?.numpages };
  }
  return { text: '' };
}

export async function parseUploadedResume(params: {
  file?: Express.Multer.File;
  pastedText?: string;
}): Promise<ParsedResumeInput> {
  const pasted = (params.pastedText || '').trim();

  if (!params.file) {
    if (pasted.length < 40) {
      throw new Error('Please upload a resume file or paste at least 40 characters of resume text.');
    }
    return {
      fileName: 'Pasted Resume',
      extractedText: pasted.slice(0, 32000),
      extractionMethod: 'plain_text',
    };
  }

  const fileName = path.basename(params.file.originalname).slice(0, 120) || 'Uploaded Resume.pdf';
  const lowerName = fileName.toLowerCase();
  const buf = params.file.buffer;

  const hasPdfHeader = buf.subarray(0, 1024).indexOf('%PDF-') !== -1;
  const isPng =
    buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isJpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp =
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP';

  if (params.file.mimetype === 'application/pdf' || lowerName.endsWith('.pdf') || hasPdfHeader) {
    if (!hasPdfHeader) {
      throw new Error('Uploaded PDF appears invalid or corrupted.');
    }
    let extractedText = '';
    let pageCount: number | undefined;
    try {
      const parsed = await extractPdfText(buf);
      extractedText = parsed.text.replace(/\s+\n/g, '\n').trim();
      pageCount = parsed.numpages;
    } catch {
      extractedText = '';
    }

    return {
      fileName,
      extractedText: extractedText.slice(0, 32000),
      fileBase64: buf.toString('base64'),
      fileMimeType: 'application/pdf',
      extractionMethod: extractedText.length >= 60 ? 'pdf_text' : 'pdf_vision_fallback',
      pageCount,
    };
  }

  if (isPng || params.file.mimetype === 'image/png' || lowerName.endsWith('.png')) {
    if (!isPng) throw new Error('Uploaded PNG image appears invalid.');
    return {
      fileName,
      extractedText: '',
      fileBase64: buf.toString('base64'),
      fileMimeType: 'image/png',
      extractionMethod: 'image_vision',
    };
  }

  if (
    isJpeg ||
    params.file.mimetype === 'image/jpeg' ||
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg')
  ) {
    if (!isJpeg) throw new Error('Uploaded JPEG image appears invalid.');
    return {
      fileName,
      extractedText: '',
      fileBase64: buf.toString('base64'),
      fileMimeType: 'image/jpeg',
      extractionMethod: 'image_vision',
    };
  }

  if (isWebp || params.file.mimetype === 'image/webp' || lowerName.endsWith('.webp')) {
    if (!isWebp) throw new Error('Uploaded WebP image appears invalid.');
    return {
      fileName,
      extractedText: '',
      fileBase64: buf.toString('base64'),
      fileMimeType: 'image/webp',
      extractionMethod: 'image_vision',
    };
  }

  if (
    params.file.mimetype.startsWith('text/') ||
    lowerName.endsWith('.txt') ||
    lowerName.endsWith('.md')
  ) {
    const text = buf.toString('utf-8').trim();
    if (text.length < 30) {
      throw new Error('Uploaded text file contains too little resume content to analyze.');
    }
    return {
      fileName,
      extractedText: text.slice(0, 32000),
      extractionMethod: 'plain_text',
    };
  }

  throw new Error('Unsupported file type. Upload a PDF, PNG, JPEG, WebP, or plain text file.');
}
