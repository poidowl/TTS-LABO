// Sum-product on the same three-phase semi-Markov paths as R4 Viterbi.
// Each column at a boundary is divided by the forward mass at that time.
// Backward messages use the same scale, so an arc mass is already normalized.
#include <algorithm>
#include <cmath>
#include <limits>
#include <vector>

using Buffer = std::vector<double>;

extern "C" double forward_backward(
    int n, int m, int limit, int pause, double temp, const double* cost,
    const double* durations, const double* transition, const double* adjustment,
    double* occupancy, double* starts, double* ends) {
    const double fail = -std::numeric_limits<double>::infinity();
    const int mm = m*m, stride = 3*m;
    Buffer sums((n+1)*stride), log_z(n+1), weight((n+1)*limit*m);
    Buffer enter((n+1)*mm), back((n+1)*mm), trans(m*mm);
    Buffer through(mm), exit(mm), buffer(m);
    for (int i=0; i<n*stride; ++i) sums[i+stride] = sums[i] + cost[i];
    for (int i=0; i<m*mm; ++i) trans[i] = std::exp(-transition[i]/temp);
    for (int y=0; y<m; ++y) enter[y*m+pause] = trans[pause*mm+pause*m+y];

    // enter[a,y,x] has paid the transition from x into y at time a.
    // through[y,x] has finished y at t but has not chosen the next phone.
    for (int t=1; t<=n; ++t) {
        const int count = std::min(t,limit);
        double* w = weight.data() + t*limit*m;
        double* e = enter.data() + t*mm;
        double maximum = fail;
        for (int j=0; j<count; ++j) {
            const int d=j+1, a=t-d, b=a+(d+2)/3, c=t-d/3;
            for (int y=0; y<m; ++y) {
                const int u=y*3;
                double s = sums[b*stride+u] - sums[a*stride+u];
                s += sums[c*stride+u+1] - sums[b*stride+u+1];
                s += sums[t*stride+u+2] - sums[c*stride+u+2];
                const double v = log_z[a] - (s + durations[j*m+y])/temp;
                w[j*m+y] = v;
                maximum = std::max(maximum,v);
            }
        }
        if (!std::isfinite(maximum)) return fail;
        std::fill(through.begin(),through.end(),0.);
        for (int j=0; j<count; ++j) {
            const double* prev = enter.data() + (t-j-1)*mm;
            for (int y=0; y<m; ++y) {
                const double v = w[j*m+y] = std::exp(w[j*m+y]-maximum);
                for (int x=0; x<m; ++x) through[y*m+x] += v*prev[y*m+x];
            }
        }
        double norm = 0.;
        for (int y=0; y<m; ++y) {
            std::fill(buffer.begin(),buffer.end(),0.);
            for (int x=0; x<m; ++x) {
                const double* tr = trans.data()+x*mm+y*m;
                const double h = through[y*m+x];
                for (int z=0; z<m; ++z) buffer[z] += h*tr[z];
            }
            for (int z=0; z<m; ++z) {
                if (t==n && z!=pause) continue;
                e[z*m+y] = buffer[z]*std::exp(-adjustment[t*mm+y*m+z]/temp);
                norm += e[z*m+y];
            }
        }
        if (!std::isfinite(norm) || norm<=0.) return fail;
        log_z[t] = maximum + std::log(norm);
        for (int a=0; a<mm; ++a) e[a] /= norm;
        for (int a=0; a<count*m; ++a) w[a] /= norm;
    }

    // Only paths entering a final pause may leave at n. The first transition
    // is paid once at t=0 without an acoustic boundary cue, just as in R4.
    for (int y=0; y<m; ++y) back[n*mm+pause*m+y] = 1.;
    for (int t=n; t>0; --t) {
        for (int y=0; y<m; ++y) {
            for (int z=0; z<m; ++z) {
                buffer[z] = back[t*mm+z*m+y]*std::exp(-adjustment[t*mm+y*m+z]/temp);
            }
            for (int x=0; x<m; ++x) {
                const double* tr = trans.data()+x*mm+y*m;
                double tmp = 0.;
                for (int z=0; z<m; ++z) tmp += tr[z]*buffer[z];
                exit[y*m+x] = tmp;
            }
        }
        const double* w = weight.data()+t*limit*m;
        for (int j=0; j<std::min(t,limit); ++j) {
            const int a = t-j-1;
            for (int y=0; y<m; ++y) {
                const double v = w[j*m+y];
                if (v==0.) continue;
                double mass = 0.;
                for (int x=0; x<m; ++x) {
                    const int id = a*mm+y*m+x;
                    const double b = exit[y*m+x]*v;
                    back[id] += b;
                    mass += enter[id]*b;
                }
                starts[a*m+y] += mass;
                ends[t*m+y] += mass;
            }
        }
    }

    // Marginalize every boundary position, including repeated phones.
    for (int y=0; y<m; ++y) {
        double v = 0.;
        for (int t=0; t<n; ++t) {
            v += starts[t*m+y] - ends[t*m+y];
            occupancy[t*m+y] = v;
        }
    }
    return log_z[n];
}
