// Exact semi-Markov Viterbi. The history at a segment boundary consists of
// the previous two phones. Entering a phone also chooses its left context.
#include <algorithm>
#include <cmath>
#include <limits>
#include <vector>

extern "C" int viterbi(int n, int m, int maxlen, int pause, const double* costs,
                       const double* dur, const double* trans, const double* adjustment, double gain, int* reverse_path) {
    const double inf = std::numeric_limits<double>::infinity();
    const int mm = m*m, stride = 3*m;
    std::vector<double> sums((n+1)*stride), span(m), through(mm), best(m);
    for (int i=0; i<n*stride; ++i) sums[i+stride] = sums[i] + costs[i];

    // Histories ending in y can differ only on their next transition. If
    // their score gap exceeds this upper bound they can never win.
    for (int y=0; y<m; ++y) {
        for (int z=0; z<m; ++z) {
            double hi=-inf, lo=inf;
            for (int x=0; x<m; ++x) {
                double v = trans[x*mm+y*m+z];
                hi = std::max(hi, v);
                lo = std::min(lo, v);
            }
            span[y] = std::max(span[y], hi-lo);
        }
        span[y] += 1e-8;
    }

    // enter[t,y,x] is the best cost through frame t (exclusive) ending
    // in x, with the transition into y already paid.
    std::vector<double> enter((maxlen+1)*mm, inf), low((maxlen+1)*m);
    std::vector<int> pred((n+1)*mm), start((n+1)*mm);
    for (int y=0; y<m; ++y)
        low[y] = enter[y*m+pause] = trans[pause*mm+pause*m+y];

    for (int t=1; t<=n; ++t) {
        auto starts = start.data()+t*mm;
        std::fill(through.begin(), through.end(), inf);
        std::fill(best.begin(), best.end(), inf);
        for (int a=std::max(0,t-maxlen); a<t; ++a) {
            const int d=t-a, b=a+(d+2)/3, c=t-d/3;
            const int row=a%(maxlen+1);
            for (int y=0; y<m; ++y) {
                const int k = 3*y;
                double s = sums[b*stride+k]-sums[a*stride+k];
                s += sums[c*stride+k+1]-sums[b*stride+k+1];
                s += sums[t*stride+k+2]-sums[c*stride+k+2];
                double penalty = dur[(d-1)*m+y];
                double floor = low[row*m+y] + s + penalty;
                if (floor > best[y]+span[y]) continue;
                best[y] = std::min(floor, best[y]);
                const double* left = enter.data()+row*mm+y*m;
                for (int x=0; x<m; ++x) {
                    const double value = left[x]+s+penalty;
                    if (value < through[y*m+x]) {
                        through[y*m+x] = value;
                        starts[y*m+x] = a;
                    }
                }
            }
        }
        const int row=t%(maxlen+1);
        auto next = enter.data()+row*mm;
        auto prev = pred.data()+t*mm;
        std::fill(next, next+mm, inf);
        for (int y=0; y<m; ++y) {
            for (int x=0; x<m; ++x) {
                double score = through[y*m+x];
                if (score > best[y]+span[y]) continue;
                const double* transition = trans+x*mm+y*m;
                for (int z=0; z<m; ++z) {
                    const double value = score+transition[z];
                    if (value < next[z*m+y]) {
                        next[z*m+y] = value;
                        prev[z*m+y] = x;
                    }
                }
            }
        }
        for (int z=0; z<m; ++z) {
            // All histories ending in y,z at time t have the same VANE cost.
            // Apply it once after minimizing over x. The original pruning bound
            // (variation over x) therefore still holds.
            if (gain != 0.) {
                for (int y=0; y<m; ++y)
                    next[z*m+y] += gain * adjustment[t*mm+y*m+z];
            }
            const double* first = next+z*m;
            low[row*m+z] = *std::min_element(first,first+m);
        }
    }
    const double* exit = enter.data()+(n%(maxlen+1))*mm+pause*m;
    int y=std::min_element(exit,exit+m)-exit, z=pause, count=0;
    if (!std::isfinite(exit[y])) return -1;
    for (int t=n; t>0;) {
        reverse_path[count++] = t*m+y;
        int x = pred[t*mm+z*m+y];
        t = start[t*mm+y*m+x];
        z = y;
        y = x;
    }
    return count;
}
