// Training only. Each path emits the transcript in order with optional pauses.
// Reverse the two forward recurrences to recover the expected occupancy of the
// three phases, including alternatives with different boundary placements.
#include <algorithm>
#include <cmath>
#include <limits>
#include <vector>

namespace {
constexpr double missing = -std::numeric_limits<double>::infinity();
using Buffer = std::vector<double>;

// Stable log of a sum of positive weights given their logarithms.
double merge(double x, double y) {
    if (x == missing) return y;
    if (y == missing) return x;
    return std::max(x, y) + std::log1p(std::exp(-std::abs(x - y)));
}
}  // namespace

extern "C" double forced(int n, int m, int limit, int p, int count,
                         double open, const int* ref, const double* scores,
                         const double* duration, const double* onset,
                         const double* offset, double* mass, double* starts,
                         double* stops) {
    try {
        const int width = n + 1;
        // ready[j,t] permits a gap after phone j while gap[t] requires one.
        Buffer ready((count + 1) * width, missing), gap(ready.size(), missing);
        Buffer sum(width * m);
        for (int k = 0; k < n * m; ++k) sum[k + m] = sum[k] + scores[k];
        ready[0] = 0.;
        for (int t = 1; t <= n; ++t)
            ready[t] = gap[t] = sum[t * m + p];

        auto arc = [&](int y, int a, int b) {
            return duration[(b - a - 1) * m + y] + onset[a * m + y]
                + offset[b * m + y] + sum[b * m + y] - sum[a * m + y];
        };
        Buffer at(ready.size(), missing), terms(limit);
        for (int j = 1; j <= count; ++j) {
            const int y = ref[j - 1], h = j * width;
            const double penalty = j == count ? 0. : open;
            double* end = at.data() + h;
            for (int t = 1; t <= n; ++t) {
                double best = missing;
                const int len = std::min(limit, t);
                for (int d = 1; d <= len; ++d) {
                    double v = ready[h - width + t - d] + arc(y, t - d, t);
                    best = std::max(best, v);
                    terms[d - 1] = v;
                }
                end[t] = missing;
                if (std::isfinite(best)) {
                    double z = 0.;
                    for (int i = 0; i < len; ++i) z += std::exp(terms[i] - best);
                    end[t] = best + std::log(z);
                }
                gap[h + t] = merge(end[t - 1] - penalty, gap[h + t - 1])
                    + scores[(t - 1) * m + p];
                ready[h + t] = merge(end[t], gap[h + t]);
            }
        }
        double z = ready.back();
        if (!std::isfinite(z)) return missing;

        // A gap cannot be restarted inside another gap. Reverse each log
        // sum separately. The paths ending at a phone and those already in
        // a gap have different costs when another pause frame is consumed.
        Buffer current(width), before(width), g(width), e(width);
        current[n] = 1.;
        const int step = 3 * m;
        for (int j = count; j > 0; --j) {
            const int y = ref[j - 1], h = j * width;
            const double penalty = j == count ? 0. : open;
            std::fill(before.begin(), before.end(), 0.);
            std::fill(g.begin(), g.end(), 0.);
            std::fill(e.begin(), e.end(), 0.);
            for (int t = n; t > 0; --t) {
                if (!current[t] && !e[t] && !g[t]) continue;
                if (current[t] > 0.) {
                    g[t] += current[t] * std::exp(gap[h + t] - ready[h + t]);
                    e[t] += current[t] * std::exp(at[h + t] - ready[h + t]);
                }
                if (g[t] > 0.) {
                    // Pause uses one channel. Its two other phases stay zero.
                    mass[(t - 1) * step + p * 3] += g[t];
                    mass[t * step + p * 3] -= g[t];
                    const double input = gap[h + t] - scores[(t - 1)*m + p];
                    g[t - 1] += g[t] * std::exp(gap[h + t - 1] - input);
                    e[t - 1] += g[t] * std::exp(at[h + t - 1] - penalty - input);
                }
                if (!e[t]) continue;
                for (int d = 1; d <= std::min(limit, t); ++d) {
                    const double v = ready[h - width + t - d] + arc(y, t - d, t);
                    double q = e[t] * std::exp(v - at[h + t]);
                    if (!q) continue;
                    int a = t - d, b = a + (d + 2) / 3, c = t - d / 3;
                    before[a] += q;
                    starts[a * m + y] += q;
                    stops[t * m + y] += q;
                    mass[a * step + y * 3] += q;
                    mass[b * step + y * 3] -= q;
                    mass[b * step + y * 3 + 1] += q;
                    mass[c * step + y * 3 + 1] -= q;
                    mass[c * step + y * 3 + 2] += q;
                    mass[t * step + y * 3 + 2] -= q;
                }
            }
            current.swap(before);
        }
        // The unique leading gap is also the only path for an empty reference.
        for (int t = 1; t <= n; ++t) {
            mass[p * 3] += current[t];
            mass[t * step + p * 3] -= current[t];
        }
        for (int k = step; k < n * step; ++k) mass[k] += mass[k - step];
        return z;
    } catch (...) {
        return missing;
    }
}
