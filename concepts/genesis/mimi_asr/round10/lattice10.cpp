// Sparse semi-Markov search over histories of different lengths.
// Costs are minimized. History, not the previous two phones, indexes each
// boundary. Merge exact duplicates before applying the per-boundary beam.
#include <algorithm>
#include <cmath>
#include <limits>
#include <vector>

namespace {
struct Entry {
    double score;
    int state;
    int parent;
};

struct Node {
    int time;
    int label;
    int parent;
};

struct Arc {
    double cost;
    int end;
};

// Dense state -> row slot index, but scores are stored only for reached states.
// A slot is live until its time row is consumed, before re-use in the ring.
struct Rows {
    const int count, states;
    std::vector<std::vector<Entry>> rows;
    std::vector<int> slot;

    Rows(int count, int states)
        : count(count), states(states), rows(count), slot(count * states) {}

    void reset(int t) {
        auto& row = rows[t % count];
        int* ptr = slot.data() + (t % count) * states;
        for (auto e : row) ptr[e.state] = 0;
        row.clear();
    }

    void offer(int t, Entry e) {
        auto& row = rows[t % count];
        auto& id = slot[(t % count) * states + e.state];
        if (!id) {
            row.push_back(e);
            id = static_cast<int>(row.size());
        } else if (e.score < row[id - 1].score) {
            row[id - 1] = e;
        }
    }
};

bool cheaper(const Entry& a, const Entry& b) {
    return a.score == b.score ? a.state < b.state : a.score < b.score;
}
}  // namespace

extern "C" int visit(
    int n, int m, int limit, int states, int silence, int beam, double cutoff,
    double charge, const double* frame, const double* dur, const double* trans,
    const int* advance, const int* last, const double* edge, const double* mass,
    const double* start, const double* end, const int* keep,
    int* reverse_path, double* report) {
    try {
        const int stride = 3 * m;
        std::vector<double> sums((n + 1) * stride), occupancy((n + 1) * m);
        for (int k = 0; k < n * stride; ++k) sums[k + stride] = sums[k] + frame[k];
        for (int k = 0; k < n * m; ++k) occupancy[k + m] = occupancy[k] + mass[k];

        Rows agenda(limit + 1, states);
        Rows incoming(1, states);
        std::vector<Node> history;
        std::vector<Arc> arcs;
        int peak = 0, cuts = 0;
        long long count = 0;

        // The implicit initial state is silence and has no boundary cue.
        agenda.offer(0, {0., 0, -1});
        for (int t = 0; t < n; ++t) {
            auto& row = agenda.rows[t % (limit + 1)];
            if (row.empty()) continue;
            int width = static_cast<int>(row.size());
            peak = std::max(peak, width);
            if (beam && width > beam) {
                width = beam;
                // No new entries can arrive in this row. reset() only uses
                // the keys, so sorting here never invalidates a later offer.
                std::partial_sort(row.begin(), row.begin() + width, row.end(), cheaper);
                ++cuts;
            }
            for (int j = 0; j < width; ++j) {
                auto& a = row[j];
                history.push_back({t, last[a.state], a.parent});
                a.parent = static_cast<int>(history.size()) - 1;
            }

            for (int y = 0; y < m; ++y) {
                // The old segmentation always supplies a connected chain
                // of candidate arcs even if its posterior is very small.
                int retained = keep[t * m + y];
                if (!retained && start[t * m + y] < cutoff) continue;
                arcs.clear();
                for (int d = 1; d <= std::min(limit, n - t); ++d) {
                    int e = t + d;
                    double penalty = dur[(d - 1) * m + y];
                    if (!std::isfinite(penalty)) continue;
                    double w = occupancy[e * m + y] - occupancy[t * m + y];
                    if (e != retained && (end[e * m + y] < cutoff || w < cutoff * d))
                        continue;
                    int b = t + (d + 2) / 3, c = e - d / 3, j = 3 * y;
                    double v = sums[b * stride + j] - sums[t * stride + j];
                    v += sums[c * stride + j + 1] - sums[b * stride + j + 1];
                    v += sums[e * stride + j + 2] - sums[c * stride + j + 2];
                    arcs.push_back({v + penalty + (y == silence ? 0. : charge), e});
                }
                if (arcs.empty()) continue;
                count += arcs.size();

                // All durations of y have the same best predecessor for
                // a given destination. Minimize once, then expand in time.
                for (int j = 0; j < width; ++j) {
                    const auto& a = row[j];
                    int at = a.state * m + y;
                    double v = a.score + trans[at];
                    if (t) v += edge[(t * m + last[a.state]) * m + y];
                    incoming.offer(0, {v, advance[at], a.parent});
                }
                for (auto a : incoming.rows[0])
                    for (auto arc : arcs)
                        agenda.offer(arc.end, {a.score + arc.cost, a.state, a.parent});
                incoming.reset(0);
            }
            agenda.reset(t);
        }

        // The final transition is paid without emitting an extra segment.
        double best = std::numeric_limits<double>::infinity();
        int target = -1;
        for (auto a : agenda.rows[n % (limit + 1)]) {
            double score = a.score + trans[a.state * m + silence]
                + edge[(n * m + last[a.state]) * m + silence];
            if (score < best) {
                best = score;
                target = static_cast<int>(history.size());
                history.push_back({n, last[a.state], a.parent});
            }
        }
        if (target < 0 || !std::isfinite(best)) return -1;
        report[0] = best;
        report[1] = static_cast<double>(count);
        report[2] = peak;
        report[3] = cuts;
        int size = 0;
        while (target >= 0 && history[target].time > 0) {
            const auto node = history[target];
            reverse_path[size++] = node.time * m + node.label;
            target = node.parent;
        }
        return size;
    } catch (...) {
        // No C++ exception may cross the C interface.
        return -2;
    }
}
