#include <chrono>
#include <fstream>
#include <iostream>
#include <vector>
#include <sys/resource.h>
#include "world/harvest.h"
#include "world/d4c.h"
#include "world/cheaptrick.h"
#include "world/synthesis.h"
using Vec=std::vector<double>;
using Clock=std::chrono::steady_clock;
struct Grid {
    Vec data;
    std::vector<double*> rows;
    Grid(int n,int m):data(size_t(n)*m),rows(n){
        for(int i=0;i<n;++i) rows[i]=data.data()+size_t(i)*m;
    }
};
int main() {
    std::ifstream f("ref.f64",std::ios::binary|std::ios::ate);
    if(!f || f.tellg()<=0 || f.tellg()>24000*300*8) return 2;
    const int n=static_cast<int>(f.tellg())/8, sr=24000;
    Vec x(n),y(n);
    if(!f.seekg(0).read(reinterpret_cast<char*>(x.data()),n*8)) return 3;
    // Pinned WORLD test/test.cpp, Harvest path, offline synthesis, no pitch edit.
    HarvestOption ho; InitializeHarvestOption(&ho);
    ho.frame_period=5.; ho.f0_floor=40.;
    CheapTrickOption co; InitializeCheapTrickOption(sr,&co);
    co.f0_floor=71.; co.fft_size=GetFFTSizeForCheapTrick(sr,&co);
    D4COption ap; InitializeD4COption(&ap); ap.threshold=0.85;
    int m=GetSamplesForHarvest(sr,n,ho.frame_period), w=co.fft_size/2+1;
    Vec t(m),f0(m);
    Grid sp(m,w),noise(m,w);
    std::ofstream log("World.json");
    log<<"{\"bytes\":"<<8ULL*m*(2*w+1)<<",\"frames\":"<<m<<",\"bins\":"<<w<<",\"ms\":[";
    for(int k=0;k<6;++k){
        auto a=Clock::now();
        Harvest(x.data(),n,sr,&ho,t.data(),f0.data());
        CheapTrick(x.data(),n,sr,t.data(),f0.data(),m,&co,sp.rows.data());
        D4C(x.data(),n,sr,t.data(),f0.data(),m,co.fft_size,&ap,noise.rows.data());
        auto b=Clock::now();
        Synthesis(f0.data(),m,sp.rows.data(),noise.rows.data(),co.fft_size,5.,sr,n,y.data());
        auto c=Clock::now();
        using Ms=std::chrono::duration<double,std::milli>;
        if(k) log<<(k>1?",":"")<<"["<<Ms(b-a).count()<<","<<Ms(c-b).count()<<"]";
    }
    rusage mem{};getrusage(RUSAGE_SELF,&mem);
    log<<"],\"rss_kib\":"<<mem.ru_maxrss<<"}\n";
    std::ofstream out("World.f64",std::ios::binary);
    out.write(reinterpret_cast<const char*>(y.data()),n*8);
    return !log||!out;
}
