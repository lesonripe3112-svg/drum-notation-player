// Puts one small file in a .zip, uncompressed.

export function zipFile(name: string, data: Uint8Array, when = new Date()): Uint8Array<ArrayBuffer> {
  const fileName = new TextEncoder().encode(name);
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  // These fields are the same in the local header and the central directory
  const shared = [
    ...u16(20), // version needed: 2.0
    ...u16(0x0800), // the name is UTF-8
    ...u16(0), // stored, not compressed
    ...u16(time), ...u16(date),
    ...u32(crc32(data)), ...u32(data.length), ...u32(data.length),
    ...u16(fileName.length), ...u16(0),
  ];
  const local = [...u32(0x04034b50), ...shared, ...fileName, ...data];
  const central = [
    ...u32(0x02014b50), ...u16(20), ...shared,
    ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(0), // comment, disk, attributes, offset
    ...fileName,
  ];
  const end = [
    ...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(1), ...u16(1),
    ...u32(central.length), ...u32(local.length), ...u16(0),
  ];
  return new Uint8Array([...local, ...central, ...end]);
}

export function crc32(data: Uint8Array): number {
  let crc = ~0;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];
const u32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, n >>> 24];
