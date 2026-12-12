use mini_bunshinkyoku::kuda::{synth_kuda, VoiceBank};
fn main() {
    let bank = VoiceBank::load_optional(std::path::Path::new("work/voices.json.example"));
    let mut opts = bank.options_for("ぬくみ");
    opts.talk_mc = true;
    let text = "あしたの、ちゃいろい、そら。";
    let samples = synth_kuda(text, &opts).samples.len();
    let mut times = Vec::new();
    for _ in 0..15 {
        let t = std::time::Instant::now();
        let out = std::hint::black_box(synth_kuda(text, &opts));
        times.push(t.elapsed());
        assert_eq!(samples, out.samples.len());
    }
    times.sort();
    let secs = times[7].as_secs_f64();
    println!(
        "{samples} samples, median {:.2} ms, {:.1}x real time",
        secs * 1000.,
        samples as f64 / 24000. / secs
    );
}
