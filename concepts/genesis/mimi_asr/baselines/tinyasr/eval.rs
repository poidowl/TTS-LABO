use std::io::{self, Read, Write};
use tinyasr::{Models, Transcription};

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let mut m = Models::load_file("models/ja.tzf", "models/silero_vad.onnx").unwrap();
    m.set_threads(1);
    eprintln!("langs {:?}", m.langs());
    let mut input = io::stdin().lock();
    let mut buf = [0; 4];
    loop {
        input.read_exact(&mut buf).unwrap();
        let n = u32::from_le_bytes(buf) as usize;
        if n == 0 {
            break;
        }
        assert!(n <= 16000 * 180);
        let mut bytes = vec![0u8; 4 * n];
        input.read_exact(&mut bytes).unwrap();
        let pcm: Vec<f32> = bytes
            .chunks_exact(4)
            .map(|s| f32::from_le_bytes(s.try_into().unwrap()))
            .collect();
        let mut out = Vec::new();
        for lang in &args[1..] {
            let mut tr = Transcription::new(&m, lang, 4).unwrap();
            tr.push(&pcm);
            tr.finish();
            let mut text = String::new();
            for part in tr {
                for w in part {
                    if !w.join && !text.is_empty() {
                        text.push(' ');
                    }
                    text.push_str(&w.text);
                }
            }
            out.push(text.replace(['\r', '\n', '\t'], " "));
        }
        println!("{}", out.join("\t"));
        io::stdout().flush().unwrap();
    }
}
