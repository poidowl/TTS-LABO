#!/usr/bin/env perl
# verify_koe2_phase_gestures.pl — Zero-Dependency macOS Sandbox Verifier & Sample `.koe2` Generator
# Numerically verifies every mathematical theorem & DSP invariant of Carbon v0.8.0 `.koe2`,
# syntax-checks every src/*.mjs & test/*.test.mjs with `node --check` (real parser: regex literals / template strings can no longer fool it),
# and byte-compares the committed 02_haruko_kippu_fousen.koe2 reference score against what the live JS engine compiles (written to out/, never over tracked files).
# Run from the repository root:  perl verify_koe2_phase_gestures.pl
use strict;
use warnings;

my $PI = 3.14159265358979323846;
my $pass = 0;

sub assert_true {
    my ($cond, $msg) = @_;
    if (!$cond) {
        die "ASSERTION FAILED: $msg\n";
    }
    $pass++;
    print "  [PASS #$pass] $msg\n";
}

print "=== TTS-LABO Carbon v0.8.0 (.koe2 4ch Phase-Gesture) Verification Suite ===\n";

# 1. Verify Kuramoto Split-Gesture RK4 Equilibrium vs Exact Analytic Theorem cos(phi) = K_cv / (2*K_cr)
sub solve_ring_rk4 {
    my ($k_cv, $k_cr) = @_;
    my ($c, $r) = (-0.85, 0.85);
    my $dt = 0.08;
    for (1..260) {
        my $fc1 = $k_cv * sin(-$c) + $k_cr * sin($r - $c - $PI);
        my $fr1 = $k_cv * sin(-$r) + $k_cr * sin($c - $r - $PI);
        my $c2 = $c + 0.5 * $dt * $fc1; my $r2 = $r + 0.5 * $dt * $fr1;
        my $fc2 = $k_cv * sin(-$c2) + $k_cr * sin($r2 - $c2 - $PI);
        my $fr2 = $k_cv * sin(-$r2) + $k_cr * sin($c2 - $r2 - $PI);
        my $c3 = $c + 0.5 * $dt * $fc2; my $r3 = $r + 0.5 * $dt * $fr2;
        my $fc3 = $k_cv * sin(-$c3) + $k_cr * sin($r3 - $c3 - $PI);
        my $fr3 = $k_cv * sin(-$r3) + $k_cr * sin($c3 - $r3 - $PI);
        my $c4 = $c + $dt * $fc3; my $r4 = $r + $dt * $fr3;
        my $fc4 = $k_cv * sin(-$c4) + $k_cr * sin($r4 - $c4 - $PI);
        my $fr4 = $k_cv * sin(-$r4) + $k_cr * sin($c4 - $r4 - $PI);
        $c += ($dt / 6.0) * ($fc1 + 2*$fc2 + 2*$fc3 + $fc4);
        $r += ($dt / 6.0) * ($fr1 + 2*$fr2 + 2*$fr3 + $fr4);
    }
    return ($c * 180.0 / $PI, $r * 180.0 / $PI, ($r - $c) * 180.0 / $PI);
}

my ($c_sing, $r_sing, $span_sing) = solve_ring_rk4(1.0, 1.0);
assert_true(abs($c_sing - (-60.0)) < 0.02 && abs($r_sing - 60.0) < 0.02,
    sprintf("Singleton CV C-Center RK4 converges to (-60.00°, +60.00°), span=%.4f°", $span_sing));

my ($c_gem, $r_gem, $span_gem) = solve_ring_rk4(1.0, 2.15);
my $exact_gem = 2.0 * atan2(sqrt(1.0 - (1.0/4.3)**2), 1.0/4.3) * 180.0 / $PI;
assert_true(abs($span_gem - $exact_gem) < 0.05 && $span_gem > 153.0,
    sprintf("Geminate `っ` (K_CR=2.15) RK4 span=%.3f° matches closed-form 2*arccos(1/4.3)=%.3f°", $span_gem, $exact_gem));

# 1b. Palatalized CCV: C1 (closure) and the palatal glide C2 are both in-phase with V and anti-phase with EACH OTHER (same strength K_CC).
#     The system is mirror-symmetric about V=0, so the C-center (C1+C2)/2 must relax to 0° from an ASYMMETRIC start (-0.85, +0.35 rad).
sub solve_palatal_rk4 {
    my ($k_cv, $k_cc) = @_;
    my ($a, $b) = (-0.85, 0.35);
    my $dt = 0.08;
    my $f = sub {
        my ($x, $y) = @_;
        return ($k_cv * sin(-$x) + $k_cc * sin($y - $x - $PI), $k_cv * sin(-$y) + $k_cc * sin($x - $y - $PI));
    };
    for (1..260) {
        my @k1 = $f->($a, $b);
        my @k2 = $f->($a + 0.5*$dt*$k1[0], $b + 0.5*$dt*$k1[1]);
        my @k3 = $f->($a + 0.5*$dt*$k2[0], $b + 0.5*$dt*$k2[1]);
        my @k4 = $f->($a + $dt*$k3[0], $b + $dt*$k3[1]);
        $a += ($dt / 6.0) * ($k1[0] + 2*$k2[0] + 2*$k3[0] + $k4[0]);
        $b += ($dt / 6.0) * ($k1[1] + 2*$k2[1] + 2*$k3[1] + $k4[1]);
    }
    return ($a * 180.0 / $PI, $b * 180.0 / $PI);
}
for my $ratio (0.8, 1.0, 1.15, 1.6) {
    my ($c1, $c2) = solve_palatal_rk4(1.0, $ratio);
    my $center = 0.5 * ($c1 + $c2);
    my $exact = 2.0 * atan2(sqrt(1.0 - (1.0/(2.0*$ratio))**2), 1.0/(2.0*$ratio)) * 180.0 / $PI;
    assert_true(abs($center) < 0.05 && $c1 < 0 && $c2 > 0 && abs(($c2 - $c1) - $exact) < 0.5,
        sprintf("Palatal CCV (K_CC=%.2f K_CV): C1=%.2f° C2=%+.2f° C-center=%+.4f° (span %.2f° vs closed-form %.2f°)", $ratio, $c1, $c2, $center, $c2 - $c1, $exact));
}

# 2. Verify 3-PC Holistic Lingual Coordinate Basis -> Haruko 5-Vowel Formants
sub modes_to_formants {
    my ($q1, $q2, $q3) = @_;
    my $f1 = 534.0 - 242.0 * $q2 - 18.0 * $q1 * $q2;
    my $f2 = 1625.0 + 845.0 * $q1 + 148.0 * $q3 + 42.0 * $q1 * $q2;
    my $p1 = $q1 > 0 ? $q1 : 0;
    my $n1 = -$q1 > 0 ? -$q1 : 0;
    my $n3 = -$q3 > 0 ? -$q3 : 0;
    my $f3 = 2945.0 + 215.0 * $q3 + 235.0 * $p1 + 95.0 * $n1 * $n3;
    return ($f1, $f2, $f3);
}

my @fa = modes_to_formants(-0.35, -0.95,  0.02);
my @fi = modes_to_formants( 0.98,  0.88,  0.62);
my @fu = modes_to_formants(-0.16,  0.75, -0.52);
my @fe = modes_to_formants( 0.55,  0.08,  0.34);
my @fo = modes_to_formants(-0.66,  0.16, -0.78);

assert_true(abs($fa[0] - 760) < 10 && abs($fa[1] - 1340) < 15, sprintf("/a/ 3-PC formants=(%.0f, %.0f, %.0f) Hz", @fa));
assert_true(abs($fi[0] - 310) < 10 && abs($fi[1] - 2560) < 25, sprintf("/i/ 3-PC formants=(%.0f, %.0f, %.0f) Hz", @fi));
assert_true(abs($fu[0] - 350) < 10 && abs($fu[1] - 1420) < 20, sprintf("/u/ 3-PC formants=(%.0f, %.0f, %.0f) Hz", @fu));
assert_true(abs($fe[0] - 510) < 10 && abs($fe[1] - 2140) < 10, sprintf("/e/ 3-PC formants=(%.0f, %.0f, %.0f) Hz", @fe));
assert_true(abs($fo[0] - 490) < 10 && abs($fo[1] -  960) < 20, sprintf("/o/ 3-PC formants=(%.0f, %.0f, %.0f) Hz", @fo));

# 3. Verify 0° In-Phase CV Coarticulation Progress at Release under Kirkham Asymmetric Attractor
# Transition from /o/ (-0.74, 0.14, -0.78) into /fu/ -> target /u/ (-0.12, 0.74, -0.52) vs /fi/ -> target /i/ (0.98, 0.88, 0.62)
sub sim_release_f2 {
    my ($qt_ref) = @_;
    my @q = (-0.66, 0.16, -0.78); # starting from preceding /to/
    my @v = (0.0, 0.0, 0.0);
    my @om = (23.0, 22.7, 27.3);
    my @zt = (0.70, 0.68, 0.78);
    my @mask = (0.10, 0.42, 1.00); # Labial organ mask: lips narrow PC3, tongue PC1 glides freely!
    my $dt = 0.001;
    # Simulate 60 ms (= 123° at 2050 deg/s, full frication-to-release span of /f/)!
    for my $step (1..60) {
        my $pull = 0.62 * sin($PI * ($step / 60.0));
        my @qloc = (-0.42, 0.76, -0.75); # bilabial /f/
        for my $m (0..2) {
            my $pm = $pull * $mask[$m];
            my $targ = $qt_ref->[$m] * (1.0 - $pm) + $qloc[$m] * $pm;
            my $a = -($om[$m]**2) * ($q[$m] - $targ) - 2.0 * $zt[$m] * $om[$m] * $v[$m];
            $v[$m] += $dt * $a;
            $q[$m] += $dt * $v[$m];
        }
    }
    my @fm = modes_to_formants(@q);
    return $fm[1];
}

my $f2_rel_fu = sim_release_f2([-0.16, 0.75, -0.52]);
my $f2_rel_fi = sim_release_f2([ 0.98, 0.88,  0.62]);
assert_true($f2_rel_fi - $f2_rel_fu > 500.0,
    sprintf("0° In-Phase + Organ-Tier Independence colors /f/ release by upcoming vowel: F2(/fi/)=%.0f Hz vs F2(/fu/)=%.0f Hz (Δ=%.0f Hz vs 0 Hz in serial v1!)",
        $f2_rel_fi, $f2_rel_fu, $f2_rel_fi - $f2_rel_fu));

# 4. Syntax audit of all Pure-JS ESM & test modules with the real parser (`node --check`).
#    (The previous regex-based brace/paren counter false-positived on src/render_lag_png.mjs, whose regex literals / strings contain bare "(".)
my $node_ok = system("node", "--version") == 0;
die "node is required for the JS syntax audit (node --check)\n" unless $node_ok;
my @js_files = sort glob("src/*.mjs test/*.test.mjs");
assert_true(scalar(@js_files) >= 16, sprintf("Found %d ESM source & test modules", scalar(@js_files)));
for my $f (@js_files) {
    my $rc = system("node", "--check", $f);
    die "Syntax error (node --check failed) in $f\n" if $rc != 0;
}
assert_true(1, "All " . scalar(@js_files) . " Pure-JS ESM & test files pass `node --check`");

# 5. Compile the reference utterance with the LIVE JS engine and compare byte-for-byte with the committed reference score.
#    Generated text goes to out/ (git-ignored); tracked files are never overwritten by this verifier.
mkdir "out" unless -d "out";
my $gen = "out/02_haruko_kippu_fousen.generated.koe2";
my $js = <<'JS';
import { compileKanaToKoe2PhaseScore, formatKoe2PhaseScore } from "./src/index.mjs";
import { writeFileSync } from "node:fs";
const text = "きっぷとふうせん、しゃっきりはるこです！";
const lines = formatKoe2PhaseScore(compileKanaToKoe2PhaseScore(text)).split("\n");
lines.splice(1, 0, "# Utterance: " + text);
writeFileSync(process.argv[1], lines.join("\n") + "\n");
JS
my $rc = system("node", "--input-type=module", "-e", $js, $gen);
die "node failed to compile the reference utterance\n" if $rc != 0;
assert_true(-s $gen > 500, "Compiled reference 4ch phase score with the live engine ($gen)");

my $ref = "02_haruko_kippu_fousen.koe2";
die "Missing committed reference $ref\n" unless -f $ref;
sub slurp { my ($p) = @_; open my $h, "<:raw", $p or die "Cannot read $p: $!"; local $/; my $c = <$h>; close $h; return $c; }
assert_true(slurp($gen) eq slurp($ref), "Committed $ref is byte-identical to the live engine's compilation of the same utterance");

print "=== ALL $pass VERIFICATION CHECKS PASSED CLEANLY! ===\n";
