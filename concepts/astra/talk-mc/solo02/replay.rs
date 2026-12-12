#![allow(dead_code)]
mod kana;
mod voice;

fn main() {
    let bytes = std::fs::read(std::env::args().nth(1).unwrap()).unwrap();
    assert_eq!(&bytes[..10], b"KOE1\x01\x00\xc0\x5d\x00\x00");
    let n = u32::from_le_bytes(bytes[10..14].try_into().unwrap()) as usize;
    assert_eq!(&bytes[14..16], &[240, 0]);
    assert_eq!(bytes.len(), 16 + 52 * n.div_ceil(240));
    let rows: Vec<[u8; 52]> = bytes[16..]
        .chunks_exact(52)
        .map(|r| r.try_into().unwrap())
        .collect();
    let samples = voice::render(&rows, n);
    let mut out = Vec::new();
    for x in samples {
        out.extend_from_slice(&x.to_le_bytes());
    }
    std::fs::write(std::env::args().nth(2).unwrap(), out).unwrap();
}
