import { fromByteArray } from 'base64-js';
import { deflate } from 'pako';
import { decodeImage } from 'utif';
import { TRIAL_PAGE_LIMIT, type ReaderUnit } from './readerDocument';

// Preserve the one-bit scan instead of expanding each page to a large RGBA bitmap.
function pngChunk(type: string, bytes: Uint8Array) {
  const result = new Uint8Array(bytes.length + 12);
  const view = new DataView(result.buffer);
  view.setUint32(0, bytes.length);
  result.set(Array.from(type, char => char.charCodeAt(0)), 4);
  result.set(bytes, 8);
  let crc = -1;
  for (let i = 4; i < result.length - 4; i++) {
    crc ^= result[i];
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  view.setUint32(result.length - 4, ~crc);
  return result;
}

function faxToPng(bytes: Uint8Array, width: number, height: number, blackIsOne: boolean) {
  const image: Record<string, number[]> & { data?: Uint8Array } = {
    t256: [width], t257: [height], t258: [1], t259: [4], t262: [0],
    t273: [0], t277: [1], t278: [height], t279: [bytes.length],
  };
  decodeImage(bytes.slice().buffer, image);
  const stride = Math.ceil(width / 8);
  if (image.data?.length !== height * stride) throw new Error('Trang quét không hoàn chỉnh.');
  const pixels = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < stride; x++) {
      pixels[y * (stride + 1) + x + 1] = image.data[y * stride + x] ^ (blackIsOne ? 0 : 255);
    }
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 1;
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), pngChunk('IHDR', header),
    pngChunk('IDAT', deflate(pixels)), pngChunk('IEND', new Uint8Array())];
  const png = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { png.set(part, offset); offset += part.length; }
  return png;
}

// Only for the small public trial PDFs with a single embedded scan per page.
// Never interpret external resources, PDF actions or scripts.
export async function scannedPreviewPages(bytes: Uint8Array, signal: AbortSignal) {
  if (bytes.length > 32 * 1024 * 1024) return [];
  const pages: ReaderUnit[] = [];
  let raw = '';
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const streams = /\bstream\r?\n/g;
  let match;
  while (pages.length < TRIAL_PAGE_LIMIT && (match = streams.exec(raw))) {
    const start = streams.lastIndex;
    const dict = raw.slice(Math.max(0, match.index - 1024), match.index).split(/\bobj\b/).pop() ?? '';
    if (!/\/Subtype\s*\/Image\b/.test(dict)) continue;
    const width = Number(/\/Width\s+(\d+)/.exec(dict)?.[1]);
    const height = Number(/\/Height\s+(\d+)/.exec(dict)?.[1]);
    const length = Number(/\/Length\s+(\d+)/.exec(dict)?.[1]);
    if (!(width >= 128 && width <= 8192 && height >= 128 && height <= 8192 && width * height <= 25000000
      && length > 0 && start + length <= bytes.length)) continue;
    streams.lastIndex = start + length;
    const data = bytes.subarray(start, start + length);
    let uri: string;
    if (/\/DCTDecode\b/.test(dict) && data[0] === 255 && data[1] === 216) {
      uri = 'data:image/jpeg;base64,' + fromByteArray(data);
    } else if (/\/CCITTFaxDecode\b/.test(dict) && /\/K\s+-1\b/.test(dict) && length <= 2000000) {
      uri = 'data:image/png;base64,' + fromByteArray(faxToPng(data, width, height, /\/BlackIs1\s+true/.test(dict)));
    } else continue;
    const id = pages.length + 1;
    pages.push({ id, title: 'Trang ' + id, subtitle: '', content: [], sourcePage: id, scan: { uri, width, height } });
    await new Promise(resolve => setTimeout(resolve, 0));
    if (signal.aborted) throw new Error('Đã hủy tải sách.');
  }
  return pages;
}
