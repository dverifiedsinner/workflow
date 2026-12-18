import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { resolveConfinedPath } from './security.ts';

export const DATA_ROOT = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_ROOT, 'uploads');
export const PROCESSED_DIR = path.join(DATA_ROOT, 'processed');
export const DOWNLOADS_DIR = path.join(DATA_ROOT, 'downloads');
export const SCREENSHOTS_DIR = path.join(DATA_ROOT, 'screenshots');

export function ensureStorageDirs(): void {
  for (const dir of [DATA_ROOT, UPLOADS_DIR, PROCESSED_DIR, DOWNLOADS_DIR, SCREENSHOTS_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

export type StorageBucket = 'uploads' | 'processed' | 'downloads' | 'screenshots';

export function getBucketDir(bucket: StorageBucket): string {
  ensureStorageDirs();
  switch (bucket) {
    case 'uploads':
      return UPLOADS_DIR;
    case 'processed':
      return PROCESSED_DIR;
    case 'downloads':
      return DOWNLOADS_DIR;
    case 'screenshots':
      return SCREENSHOTS_DIR;
  }
}

export interface StoredFileMeta {
  storedName: string;
  originalName: string;
  bucket: StorageBucket;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  fullPath: string;
  downloadUrl: string;
}

export function buildSafeStoredName(ownerId: string, originalName: string): string {
  const ext = path.extname(originalName).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12) || '.bin';
  const stem = path
    .basename(originalName, path.extname(originalName))
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .slice(0, 48);
  const ownerPrefix = ownerId.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 16);
  const rand = crypto.randomBytes(5).toString('hex');
  return `${ownerPrefix}_${Date.now()}_${rand}_${stem}${ext}`;
}

export async function inspectImageDimensions(filePath: string): Promise<{ width?: number; height?: number }> {
  try {
    const meta = await sharp(filePath).metadata();
    return { width: meta.width, height: meta.height };
  } catch {
    return {};
  }
}

export async function saveBufferToBucket(
  bucket: StorageBucket,
  ownerId: string,
  originalName: string,
  mimeType: string,
  buffer: Buffer
): Promise<StoredFileMeta> {
  const dir = getBucketDir(bucket);
  const storedName = buildSafeStoredName(ownerId, originalName);
  const fullPath = resolveConfinedPath(dir, storedName);
  fs.writeFileSync(fullPath, buffer);

  let width: number | undefined;
  let height: number | undefined;
  if (mimeType.startsWith('image/')) {
    const dims = await inspectImageDimensions(fullPath);
    width = dims.width;
    height = dims.height;
  }

  return {
    storedName,
    originalName,
    bucket,
    mimeType,
    sizeBytes: buffer.length,
    width,
    height,
    fullPath,
    downloadUrl: `/api/files/${bucket}/${encodeURIComponent(storedName)}`,
  };
}

export interface ImagePreparationOptions {
  targetWidth?: number;
  targetHeight?: number;
  maxSizeKb?: number;
  format?: 'jpeg' | 'png' | 'webp';
  fit?: 'cover' | 'inside' | 'contain';
}

export async function prepareImageForRequirements(
  sourceBucket: StorageBucket,
  sourceStoredName: string,
  ownerId: string,
  originalFileName: string,
  options: ImagePreparationOptions
): Promise<StoredFileMeta> {
  const sourcePath = resolveConfinedPath(getBucketDir(sourceBucket), sourceStoredName);
  if (!fs.existsSync(sourcePath)) {
    throw new Error('Original image file could not be found.');
  }

  const format = options.format || 'jpeg';
  const maxWidth = options.targetWidth && options.targetWidth > 0 ? Math.min(options.targetWidth, 2400) : undefined;
  const maxHeight = options.targetHeight && options.targetHeight > 0 ? Math.min(options.targetHeight, 2400) : undefined;
  const fit = options.fit || (maxWidth && maxHeight ? 'cover' : 'inside');
  const maxBytes = options.maxSizeKb && options.maxSizeKb > 0 ? options.maxSizeKb * 1024 : undefined;

  let quality = 88;
  let outputBuffer: Buffer = Buffer.alloc(0);

  for (let attempt = 0; attempt < 7; attempt++) {
    let pipeline = sharp(sourcePath).rotate();
    if (maxWidth || maxHeight) {
      pipeline = pipeline.resize({
        width: maxWidth,
        height: maxHeight,
        fit,
        withoutEnlargement: false,
        position: 'attention',
      });
    }

    if (format === 'jpeg') {
      pipeline = pipeline.jpeg({ quality, mozjpeg: true });
    } else if (format === 'webp') {
      pipeline = pipeline.webp({ quality });
    } else {
      pipeline = pipeline.png({ compressionLevel: 9, palette: true, quality });
    }

    outputBuffer = await pipeline.toBuffer();
    if (!maxBytes || outputBuffer.length <= maxBytes || quality <= 25) {
      break;
    }
    quality = Math.max(25, quality - 12);
  }

  const baseName = path.basename(originalFileName, path.extname(originalFileName));
  const processedOriginalName = `${baseName}_prepared.${format === 'jpeg' ? 'jpg' : format}`;
  const mimeType = format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';

  return saveBufferToBucket('processed', ownerId, processedOriginalName, mimeType, outputBuffer);
}

export function getExistingFilePath(bucket: StorageBucket, storedName: string): string | null {
  try {
    const fullPath = resolveConfinedPath(getBucketDir(bucket), storedName);
    return fs.existsSync(fullPath) ? fullPath : null;
  } catch {
    return null;
  }
}

export function verifyOwnerFileAccess(ownerId: string, storedName: string): boolean {
  const ownerPrefix = ownerId.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 16);
  return storedName.startsWith(`${ownerPrefix}_`);
}
