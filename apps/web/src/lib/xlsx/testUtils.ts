// ZIP 로컬 파일 헤더에서 항목의 압축 방식을 읽는다. 0 은 저장만, 8 은 deflate 다.
export function zipEntryMethod(
  bytes: Uint8Array,
  entryName: string,
): number | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = 0; at + 30 <= bytes.length; at++) {
    if (view.getUint32(at, true) !== 0x04034b50) continue;
    const nameLength = view.getUint16(at + 26, true);
    const name = new TextDecoder().decode(
      bytes.subarray(at + 30, at + 30 + nameLength),
    );
    if (name === entryName) return view.getUint16(at + 8, true);
  }
}

// jsdom 의 Blob 에는 arrayBuffer 가 없어 FileReader 로 읽는다.
export function blobBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}
