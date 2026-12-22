// Only the little-endian methods used by the existing DM02 packer.
class Buffer extends Uint8Array {
  static alloc(n) {
    return new Buffer(n);
  }
  static isBuffer(b) {
    return b instanceof Buffer;
  }
  write(s, o, n) {
    for (let i = 0; i < n; i++) this[o + i] = s.charCodeAt(i);
  }
  toString(encoding, a, b) {
    return String.fromCharCode(...this.subarray(a, b));
  }
  writeUInt16LE(v, i) {
    new DataView(this.buffer, this.byteOffset).setUint16(i, v, true);
  }
  writeUInt32LE(v, i) {
    new DataView(this.buffer, this.byteOffset).setUint32(i, v, true);
  }
  readUInt16LE(i) {
    return new DataView(this.buffer, this.byteOffset).getUint16(i, true);
  }
  readUInt32LE(i) {
    return new DataView(this.buffer, this.byteOffset).getUint32(i, true);
  }
  equals(v) {
    return this.length === v.length && this.every((x, i) => x === v[i]);
  }
}
