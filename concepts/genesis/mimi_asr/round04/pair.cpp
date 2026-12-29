#include <cmath>
// Same exhaustive phone loop as the reference. No beam or word list.
#include <algorithm>
#include <vector>
#include <limits>
extern "C" int pairdp(int n,int m,int L,int pause,const double* c,const double* d,const double* tr,int* rev) {
    int stride=m*3;
    const double inf=std::numeric_limits<double>::infinity();
    std::vector<double> sums((n+1)*stride), enter((n+1)*m), best(m);
    std::vector<int> start((n+1)*m), pred((n+1)*m,pause);
    for(int i=0;i<n*stride;i++)sums[i+stride]=sums[i]+c[i];
    std::copy(tr+pause*m,tr+(pause+1)*m,enter.data());
    for(int t=1;t<=n;t++){
        std::fill(best.begin(),best.end(),inf);
        for(int a=std::max(0,t-L);a<t;a++){
            int len=t-a,b=a+(len+2)/3,h=t-len/3;
            for(int j=0;j<m;j++){
                int k=3*j;
                double cost=sums[stride*b+k]-sums[stride*a+k];
                cost+=sums[stride*h+k+1]-sums[stride*b+k+1];
                cost+=sums[stride*t+k+2]-sums[stride*h+k+2];
                cost+=enter[a*m+j];cost+=d[(len-1)*m+j];
                if(cost<best[j]){best[j]=cost;start[t*m+j]=a;}
            }
        }
        auto z=enter.data()+t*m;
        std::fill(z,z+m,inf);
        for(int j=0;j<m;j++)for(int p=0;p<m;p++){
            double cost=best[j]+tr[j*m+p];
            if(cost<z[p]){z[p]=cost;pred[t*m+p]=j;}
        }
    }
    int size=0; if(!std::isfinite(enter[n*m+pause]))return -1;
    for(int t=n,p=pause;t>0;){
        p=pred[t*m+p];
        if(p!=pause)rev[size++]=p;
        t=start[t*m+p];
    }
    return size;
}
