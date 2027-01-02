#!/usr/bin/env perl
# koe_instrument_synth.pl — Zero-Dependency Pure-Perl 48kHz Stereo `.koe` Musical Instrument Renderer
# Turns time-free `.koe` articulatory gestures (phase 0..1 consonant chiff/pluck + phase 1..2 vowel formant morphing)
# into a polyphonic acoustic Glass-Box Musical Instrument ("声器 / KOE-Strument")!
use strict;
use warnings;

my $SR = 48000;
my $PI = 3.14159265358979323846;

sub clamp {
    my ($x, $lo, $hi) = @_;
    return $x < $lo ? $lo : ($x > $hi ? $hi : $x);
}

sub midi_to_hz {
    my ($m) = @_;
    return 440.0 * (2.0 ** (($m - 69.0) / 12.0));
}

my %VOWEL = (
    u => [330,  1180, 2620, 95,  140, 210],
    o => [470,  920,  2740, 105, 135, 205],
    a => [760,  1320, 2880, 120, 155, 215],
    e => [500,  2080, 2960, 105, 150, 210],
    i => [295,  2580, 3340, 88,  145, 205],
    y => [310,  1880, 2450, 70,  95,  180], # Narrow overtone-singing focus vowel!
);

# Fant LF glottal flow derivative pulse
sub lf_pulse {
    my ($rd, $ph) = @_;
    $rd = clamp($rd, 0.35, 2.5);
    my $ra = clamp((-1.0 + 4.8 * $rd) / 100.0, 0.008, 0.16);
    my $rk = clamp((22.4 + 11.8 * $rd) / 100.0, 0.24, 0.60);
    my $denom = 4.0 * ((0.11 * $rd) / (0.5 + 1.2 * $rk) - $ra);
    $denom = 0.08 if $denom < 0.08;
    my $rg = clamp($rk / $denom, 0.68, 1.70);
    my $tp = 1.0 / (2.0 * $rg);
    my $te = clamp($tp * (1.0 + $rk), 0.36, 0.88);
    my $ta = clamp($ra, 0.008, 0.92 * (1.0 - $te));
    my $wg = $PI / $tp;
    my $eps = 1.0 / $ta;
    if ($ph <= $te) {
        my $s = sin($wg * $te);
        $s = 0.08 if abs($s) < 0.08;
        return -exp(1.8 * ($ph - $te)) * (sin($wg * $ph) / $s);
    }
    return -(1.0 / ($eps * $ta * 3.2)) * (exp(-$eps * ($ph - $te)) - exp(-$eps * (1.0 - $te)));
}

# Deterministic LCG noise
my $RNG = 0x2026CAFE;
sub next_noise {
    $RNG = (1664525 * $RNG + 1013904223) & 0xFFFFFFFF;
    return -1.0 + 2.0 * ($RNG / 4294967296.0);
}

# Renders one expressive `.koe` instrumental voice note and mixes into stereo ($mixL, $mixR)
# Note spec: { t0, dur, midi0, midi1, attack=>'f'|'k'|'m'|'bow', v0, v1, rd, scale, vibHz, vibSt, pan, gain, khoomei=>0|1 }
sub render_koe_note {
    my ($mixL, $mixR, $n_tot, $note, $koe_log_ref) = @_;
    my $i0 = int($note->{t0} * $SR);
    my $len = int($note->{dur} * $SR);
    return if $i0 >= $n_tot || $len < 64;
    $len = $n_tot - $i0 if $i0 + $len > $n_tot;

    my $atk = $note->{attack} // 'f';
    my $V0 = $VOWEL{$note->{v0} // 'o'};
    my $V1 = $VOWEL{$note->{v1} // 'a'};
    my $sc = $note->{scale} // 1.0;
    my $rd_base = $note->{rd} // 0.82;
    my $pan = clamp($note->{pan} // 0.0, -0.9, 0.9);
    my $gain = $note->{gain} // 0.35;
    my $gL = $gain * sqrt(0.5 * (1.0 - $pan));
    my $gR = $gain * sqrt(0.5 * (1.0 + $pan));
    my $is_pluck = ($atk eq 'k');
    my $is_bow   = ($atk eq 'bow');
    my $is_khoo  = ($note->{khoomei} // 0);

    push @$koe_log_ref, sprintf(
        "t=%.2fs\tdur=%.2fs\tattack=%s(0..1)\tvowel=%s->%s(1..2)\tF0=%.1fHz\tRd=%.2f\tpan=%+.2f",
        $note->{t0}, $note->{dur}, $atk, ($note->{v0}//'o'), ($note->{v1}//'a'),
        midi_to_hz($note->{midi0}), $rd_base, $pan
    );

    my (@py1, @py2);
    for (0..5) { $py1[$_] = 0.0; $py2[$_] = 0.0; }
    my ($zx1, $zx2) = (0.0, 0.0);
    my ($bp1, $bp2, $hpx, $hpy) = (0.0, 0.0, 0.0, 0.0);
    my $hp_a = exp(-2.0 * $PI * 380.0 / $SR);
    my $phase = 0.0;
    my $phase_sub = 0.0;

    for (my $k = 0; $k < $len; $k++) {
        my $t = $k / $SR;
        my $u = $k / $len; # 0..1 across note

        # Dimensionless `.koe` Phase: 0..1 during attack (first 14% or 55ms), 1..2 across vowel body!
        my $atk_sec = $is_pluck ? 0.018 : 0.065;
        my $koe_phase = ($t < $atk_sec) ? ($t / $atk_sec) : (1.0 + ($t - $atk_sec) / (($note->{dur} - $atk_sec) > 0.02 ? ($note->{dur} - $atk_sec) : 0.02));

        # Pitch trajectory (portamento + delayed expressive vibrato)
        my $glide_u = $u < 0.22 ? ($u / 0.22) : 1.0;
        $glide_u = $glide_u * $glide_u * (3.0 - 2.0 * $glide_u);
        my $midi_now = $note->{midi0} + (($note->{midi1} // $note->{midi0}) - $note->{midi0}) * $glide_u;
        my $vib_env = clamp(($t - 0.14) / 0.25, 0.0, 1.0);
        my $vib_st = ($note->{vibSt} // 0.18) * $vib_env * sin(2.0 * $PI * ($note->{vibHz} // 5.3) * $t);
        my $f0 = midi_to_hz($midi_now + $vib_st);

        # Amplitude envelope (pluck exponential decay vs sustained breath/bow arch)
        my $amp_env;
        if ($is_pluck) {
            my $att = clamp($t / 0.004, 0.0, 1.0);
            my $rel = ($t > $note->{dur} - 0.04) ? clamp(($note->{dur} - $t) / 0.04, 0.0, 1.0) : 1.0;
            $amp_env = $att * exp(-2.4 * $t / ($note->{dur} * 0.85)) * $rel;
        } else {
            my $att = clamp($t / 0.055, 0.0, 1.0);
            my $rel = ($t > $note->{dur} - 0.09) ? clamp(($note->{dur} - $t) / 0.09, 0.0, 1.0) : 1.0;
            my $swell = 0.82 + 0.18 * sin($PI * clamp($u, 0.0, 1.0));
            $amp_env = $att * $swell * $rel;
        }

        # Smooth S-curve vowel formant morphing in phase 1..2
        my $vu = clamp($koe_phase - 1.0, 0.0, 1.0);
        my $vs = $vu * $vu * (3.0 - 2.0 * $vu);
        my $f1 = ($V0->[0] + ($V1->[0] - $V0->[0]) * $vs) * $sc;
        my $f2 = ($V0->[1] + ($V1->[1] - $V0->[1]) * $vs) * $sc;
        my $f3 = ($V0->[2] + ($V1->[2] - $V0->[2]) * $vs) * $sc;
        my $b1 = $V0->[3] + ($V1->[3] - $V0->[3]) * $vs;
        my $b2 = $V0->[4] + ($V1->[4] - $V0->[4]) * $vs;
        my $b3 = $V0->[5] + ($V1->[5] - $V0->[5]) * $vs;

        if ($is_khoo) {
            # Tuvan Khoomei / Sygyt overtone-focus resonator: razor-sharp Q on F2 sweeping harmonics 6..12!
            my $harm_sweep = 6.0 + 6.0 * sin($PI * $u);
            $f2 = clamp($f0 * $harm_sweep, 700.0, 3900.0);
            $b2 = 26.0; # High-Q whistle resonance locking onto individual harmonics!
        }

        # Excitation source: LF glottis OR Helmholtz stick-slip bowed string + phase 0..1 consonant chiff!
        $phase += $f0 / $SR;
        $phase -= int($phase) if $phase >= 1.0;
        my $rd_dyn = $is_pluck ? ($rd_base + 0.65 * (1.0 - $amp_env)) : ($rd_base + 0.18 * (1.0 - $amp_env));

        my $exc;
        if ($is_bow) {
            # Rich Helmholtz bowed-string sawtooth + soft stick-slip flyback + sub-octave body warmth
            my $saw = 2.0 * $phase - 1.0;
            my $fly = -sin($PI * ($phase ** 4)) * 0.65;
            $exc = 0.58 * ($saw + $fly) + 0.42 * lf_pulse($rd_dyn, $phase);
        } else {
            $exc = lf_pulse($rd_dyn, $phase);
            if ($note->{biphonic}) {
                $phase_sub += ($f0 * 1.4983) / $SR;
                $phase_sub -= int($phase_sub) if $phase_sub >= 1.0;
                $exc = 0.72 * $exc + 0.28 * lf_pulse($rd_dyn * 0.88, $phase_sub);
            }
        }

        # Nasal zero gate during 'm' attack (phase 0..1)
        my $nasal_gate = ($atk eq 'm' && $koe_phase < 1.0) ? (0.86 * (1.0 - $koe_phase)) : 0.0;
        my $sig = $exc + next_noise() * 0.003;
        if ($nasal_gate > 0.01) {
            my $rz = 0.94 * $nasal_gate;
            my $b1z = -2.0 * $rz * cos(2.0 * $PI * 960.0 / $SR);
            my $b2z = $rz * $rz;
            my $y = ($sig + $b1z * $zx1 + $b2z * $zx2) / (1.0 + abs($b1z) + $b2z);
            $zx2 = $zx1; $zx1 = $sig; $sig = $y;
        } else {
            $zx1 = $sig; $zx2 = $sig;
        }

        # 5 cascaded vocal-tract resonators (F1, F2, F3 + singer's formant cluster F4=3450, F5=4450 Hz!)
        my @fs = ($f1, $f2, $f3, 3420.0 * $sc, 4480.0 * $sc);
        my @bs = ($b1, $b2, $b3, 210.0, 290.0);
        for (my $p = 0; $p < 5; $p++) {
            my $ri = exp(-$PI * $bs[$p] / $SR);
            $ri = 0.994 if $ri > 0.994;
            my $a1 = 2.0 * $ri * cos(2.0 * $PI * $fs[$p] / $SR);
            my $a2 = -$ri * $ri;
            my $dc = 1.0 - $a1 - $a2;
            $dc = 0.035 if $dc < 0.035;
            my $y = $dc * $sig + $a1 * $py1[$p] + $a2 * $py2[$p];
            $py2[$p] = $py1[$p];
            $py1[$p] = $y;
            $sig = $y;
        }

        # Phase 0..1 Consonant Chiff / Pluck Transient (Wind-Guarded >380 Hz!)
        my $chiff = 0.0;
        if ($koe_phase < 1.0 && ($atk eq 'f' || $atk eq 'k')) {
            my $w = next_noise();
            my $hp = $hp_a * ($hpy + $w - $hpx);
            $hpx = $w; $hpy = $hp;
            my $fc = ($atk eq 'k') ? 2650.0 : 2950.0;
            my $rc = exp(-$PI * 700.0 / $SR);
            my $yc = (1.0 - $rc) * $hp + 2.0 * $rc * cos(2.0 * $PI * $fc / $SR) * $bp1 - $rc * $rc * $bp2;
            $bp2 = $bp1; $bp1 = $yc;
            my $c_env = ($atk eq 'k') ? exp(-6.0 * $koe_phase) * 0.42 : sin($PI * $koe_phase) * 0.16;
            $chiff = $yc * $c_env;
        }

        my $sample = ($sig * $amp_env) + $chiff;
        $mixL->[$i0 + $k] += $sample * $gL;
        $mixR->[$i0 + $k] += $sample * $gR;
    }
}

# True-Stereo Wind-Guarded DiffVox Velvet Hall Reverb + Soft Mastering Limiter
sub apply_stereo_diffvox_hall_and_write_wav {
    my ($mixL, $mixR, $n_tot, $wav_path, $space) = @_;
    $space //= 0.28;

    my (@wetL, @wetR);
    $#wetL = $n_tot - 1; $#wetR = $n_tot - 1;
    for (my $i = 0; $i < $n_tot; $i++) { $wetL[$i] = 0.0; $wetR[$i] = 0.0; }

    # Wind-guard (>330 Hz) mono reverb send so low bass stays crystal tight!
    my @send;
    $#send = $n_tot - 1;
    my $hp_a = exp(-2.0 * $PI * 330.0 / $SR);
    my ($hx, $hy) = (0.0, 0.0);
    for (my $i = 0; $i < $n_tot; $i++) {
        my $x = 0.5 * ($mixL->[$i] + $mixR->[$i]);
        my $y = $hp_a * ($hy + $x - $hx);
        $hx = $x; $hy = $y;
        $send[$i] = $y;
    }

    # Decorrelated L/R prime-delay damped Moorer combs
    my @combsL = (1429, 1783, 1973, 2111);
    my @combsR = (1493, 1831, 2017, 2161);
    my $fb = 0.62 + 0.22 * $space;
    for my $side (0, 1) {
        my $c_ref = $side == 0 ? \@combsL : \@combsR;
        my $w_ref = $side == 0 ? \@wetL   : \@wetR;
        for my $dl (@$c_ref) {
            my @line = (0.0) x $dl;
            my ($ptr, $lp) = (0, 0.0);
            for (my $i = 0; $i < $n_tot; $i++) {
                my $d = $line[$ptr];
                $lp = 0.68 * $d + 0.32 * $lp;
                $line[$ptr] = $send[$i] + $lp * $fb;
                $ptr++; $ptr = 0 if $ptr >= $dl;
                $w_ref->[$i] += 0.25 * $d;
            }
        }
        # Schroeder allpass diffuser
        for my $dl ($side == 0 ? (241, 83) : (257, 97)) {
            my @line = (0.0) x $dl;
            my $ptr = 0;
            for (my $i = 0; $i < $n_tot; $i++) {
                my $x = $w_ref->[$i];
                my $bo = $line[$ptr];
                my $v = $x + 0.5 * $bo;
                $line[$ptr] = $v;
                $ptr++; $ptr = 0 if $ptr >= $dl;
                $w_ref->[$i] = $bo - 0.5 * $v;
            }
        }
    }

    my $pre = int(0.016 * $SR);
    my $peak = 1e-6;
    for (my $i = 0; $i < $n_tot; $i++) {
        my $wl = $i >= $pre ? $wetL[$i - $pre] : 0.0;
        my $wr = $i >= $pre ? $wetR[$i - $pre] : 0.0;
        $mixL->[$i] = (1.0 - 0.12 * $space) * $mixL->[$i] + (0.38 * $space) * $wl;
        $mixR->[$i] = (1.0 - 0.12 * $space) * $mixR->[$i] + (0.38 * $space) * $wr;
        my $al = abs($mixL->[$i]); $peak = $al if $al > $peak;
        my $ar = abs($mixR->[$i]); $peak = $ar if $ar > $peak;
    }

    my $norm = 0.89 / $peak;
    open my $fh, ">:raw", $wav_path or die "Cannot write $wav_path: $!";
    my $data_bytes = $n_tot * 4; # 16-bit stereo = 4 bytes/frame
    print $fh pack("A4VA4A4VvvVVvvA4V",
        "RIFF", 36 + $data_bytes, "WAVE", "fmt ", 16,
        1, 2, $SR, $SR * 4, 4, 16, "data", $data_bytes
    );
    my $chunk = "";
    for (my $i = 0; $i < $n_tot; $i++) {
        my $l = clamp($mixL->[$i] * $norm, -1.0, 1.0);
        my $r = clamp($mixR->[$i] * $norm, -1.0, 1.0);
        $chunk .= pack("s<s<", int($l * 32767), int($r * 32767));
        if (length($chunk) >= 65536) {
            print $fh $chunk;
            $chunk = "";
        }
    }
    print $fh $chunk if length($chunk);
    close $fh;
}

# Default to the git-ignored out/ directory so a casual run never drops .wav / .koe files next to tracked sources.
my $OUT_DIR = $ARGV[0] || "out";
mkdir $OUT_DIR unless -d $OUT_DIR;

# ============================================================================
# Track 1: 声器組曲 第1番「都節・桜幻想」(Shakuhachi-KOE Lead + Plucked Koto-KOE + Throat Bass)
# ============================================================================
{
    my $dur = 8.2;
    my $N = int($dur * $SR);
    my (@L, @R, @koe);
    @L = (0.0) x $N; @R = (0.0) x $N;

    # Deep Throat-Voice Bass Pedals (D2 -> Bb1 -> C2 -> D2)
    for my $b (
        [0.0, 2.0, 38, 'o', 'a'],
        [2.0, 2.0, 34, 'u', 'o'],
        [4.0, 2.0, 36, 'o', 'a'],
        [6.0, 2.1, 38, 'u', 'a'],
    ) {
        render_koe_note(\@L, \@R, $N, {
            t0=>$b->[0], dur=>$b->[1], midi0=>$b->[2], attack=>'m',
            v0=>$b->[3], v1=>$b->[4], rd=>0.68, scale=>0.78, vibSt=>0.08, pan=>0.0, gain=>0.34,
        }, \@koe);
    }

    # Plucked Koto-Voice (`k` consonant plectrum!) Miyako-bushi Arpeggios (D4, Eb4, G4, A4, Bb4, D5)
    my @arp = (62, 63, 67, 69, 74, 70, 69, 67,  58, 62, 67, 69, 70, 69, 67, 63,
               60, 63, 67, 69, 72, 69, 67, 63,  62, 67, 69, 74, 75, 74, 69, 74);
    my @vows = ('o','a','i','u','e');
    for (my $i = 0; $i < scalar(@arp); $i++) {
        render_koe_note(\@L, \@R, $N, {
            t0 => $i * 0.24, dur => 0.58, midi0 => $arp[$i], attack => 'k',
            v0 => $vows[$i % 5], v1 => 'u', rd => 0.66, scale => 1.06,
            vibSt => 0.04, pan => (($i % 2 == 0) ? -0.52 : 0.52), gain => 0.23,
        }, \@koe);
    }

    # Singing Breath-Chiff (`f` attack) Vowel-Morphing Lead Melody
    for my $m (
        [0.24, 1.35, 69, 69, 'u', 'a', -0.15], # A4
        [1.62, 0.48, 70, 69, 'a', 'i', -0.10], # Bb4 -> A4
        [2.12, 1.45, 67, 67, 'o', 'a',  0.12], # G4
        [3.60, 0.45, 63, 62, 'e', 'u',  0.15], # Eb4 -> D4
        [4.08, 1.15, 67, 69, 'u', 'a', -0.12], # G4 -> A4 glide!
        [5.25, 0.75, 74, 75, 'a', 'i',  0.10], # D5 -> Eb5
        [6.02, 2.05, 74, 74, 'o', 'a',  0.00], # D5 grand bloom
    ) {
        render_koe_note(\@L, \@R, $N, {
            t0=>$m->[0], dur=>$m->[1], midi0=>$m->[2], midi1=>$m->[3], attack=>'f',
            v0=>$m->[4], v1=>$m->[5], rd=>0.84, scale=>1.02, vibHz=>5.4, vibSt=>0.24,
            pan=>$m->[6], gain=>0.40,
        }, \@koe);
    }

    apply_stereo_diffvox_hall_and_write_wav(\@L, \@R, $N, "$OUT_DIR/01_koe_miyako_genso.wav", 0.34);
    open my $kf, ">", "$OUT_DIR/01_koe_miyako_genso.koe" or die $!;
    print $kf "# KOE-INSTRUMENT SCORE 01: Miyako-bushi Sakura Fantasia\n", join("\n", @koe), "\n";
    close $kf;
}

# ============================================================================
# Track 2: 声器組曲 第2番「泣きの母音チェロ × トークボックス・ワウリード」
# ============================================================================
{
    my $dur = 7.4;
    my $N = int($dur * $SR);
    my (@L, @R, @koe);
    @L = (0.0) x $N; @R = (0.0) x $N;

    # Warm Vocal Pad Chords (A minor9 -> F maj7 -> G6 -> A5)
    my @chords = (
        [0.0, 1.8, [45, 52, 57, 60, 64], 'u', 'o'],
        [1.8, 1.8, [41, 48, 57, 60, 64], 'o', 'a'],
        [3.6, 1.8, [43, 50, 55, 59, 62], 'u', 'e'],
        [5.4, 1.9, [45, 52, 57, 61, 64], 'o', 'a'], # Picardy A major bloom!
    );
    for my $c (@chords) {
        my $notes = $c->[2];
        for (my $j = 0; $j < scalar(@$notes); $j++) {
            render_koe_note(\@L, \@R, $N, {
                t0=>$c->[0], dur=>$c->[1], midi0=>$notes->[$j], attack=>'m',
                v0=>$c->[3], v1=>$c->[4], rd=>1.05, scale=>0.94, vibSt=>0.09,
                pan=>(-0.6 + 0.3 * $j), gain=>0.15,
            }, \@koe);
        }
    }

    # Expressive Singing Bowed Cello / Talk-Box Lead ("m-ooo-aaa-iii!")
    for my $m (
        [0.15, 1.45, 57, 64, 'u', 'a'], # A3 -> E4 soulful octave/fifth slide ("u->a" wah!)
        [1.65, 0.90, 67, 65, 'a', 'i'], # G4 -> F4 ("a->i" cry!)
        [2.58, 0.98, 64, 60, 'e', 'o'], # E4 -> C4
        [3.62, 1.15, 62, 67, 'u', 'a'], # D4 -> G4
        [4.80, 0.62, 69, 71, 'a', 'i'], # A4 -> B4
        [5.44, 1.85, 69, 69, 'o', 'a'], # A4 triumphant sustain
    ) {
        render_koe_note(\@L, \@R, $N, {
            t0=>$m->[0], dur=>$m->[1], midi0=>$m->[2], midi1=>$m->[3], attack=>'bow',
            v0=>$m->[4], v1=>$m->[5], rd=>0.72, scale=>0.88, vibHz=>5.6, vibSt=>0.28,
            pan=>0.05, gain=>0.46,
        }, \@koe);
    }

    apply_stereo_diffvox_hall_and_write_wav(\@L, \@R, $N, "$OUT_DIR/02_koe_singing_cello_wah.wav", 0.30);
}

# ============================================================================
# Track 3: 声器組曲 第3番「倍音ホーミー聖歌隊（Sygyt Overtone Choir）」
# ============================================================================
{
    my $dur = 7.6;
    my $N = int($dur * $SR);
    my (@L, @R, @koe);
    @L = (0.0) x $N; @R = (0.0) x $N;

    # Sub-bass Tuvan Drone + Overtone-Sweeping F2 Harmonic Whistle Voices!
    render_koe_note(\@L, \@R, $N, {
        t0=>0.0, dur=>7.4, midi0=>38, midi1=>38, attack=>'m',
        v0=>'o', v1=>'a', rd=>0.58, scale=>0.82, vibSt=>0.04, pan=>0.0, gain=>0.36, biphonic=>1,
    }, \@koe);
    render_koe_note(\@L, \@R, $N, {
        t0=>0.3, dur=>6.9, midi0=>50, midi1=>50, attack=>'m',
        v0=>'y', v1=>'y', rd=>0.60, scale=>1.0, vibSt=>0.03, pan=>-0.38, gain=>0.32, khoomei=>1,
    }, \@koe);
    render_koe_note(\@L, \@R, $N, {
        t0=>1.1, dur=>6.1, midi0=>57, midi1=>57, attack=>'f',
        v0=>'y', v1=>'y', rd=>0.62, scale=>1.05, vibSt=>0.05, pan=>0.38, gain=>0.30, khoomei=>1,
    }, \@koe);
    # High Celestial Soprano Vocalise floating above the overtones
    for my $s ([1.8, 1.8, 74, 'u', 'a'], [3.7, 1.7, 76, 'a', 'i'], [5.4, 2.0, 74, 'o', 'a']) {
        render_koe_note(\@L, \@R, $N, {
            t0=>$s->[0], dur=>$s->[1], midi0=>$s->[2], attack=>'f',
            v0=>$s->[3], v1=>$s->[4], rd=>1.10, scale=>1.10, vibHz=>5.1, vibSt=>0.22, pan=>0.0, gain=>0.26,
        }, \@koe);
    }

    apply_stereo_diffvox_hall_and_write_wav(\@L, \@R, $N, "$OUT_DIR/03_koe_biphonic_overtone_choir.wav", 0.45);
}

print "Rendered 3 stereo 48kHz .koe instrument tracks successfully!\n";
