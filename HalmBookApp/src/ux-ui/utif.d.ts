declare module 'utif' {
  export function decodeImage(bytes: ArrayBuffer, image: Record<string, number[]> & { data?: Uint8Array }): void;
}
