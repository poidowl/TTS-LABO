// One kana reading on stdin, accent phrases on stdout. No synthesis or model loading.
#include <stdio.h>
#include <string.h>
#include "voicevox_core.h"
int main(int argc, char **argv) {
    char buf[2049];
    if (argc != 2) return 1;
    size_t n = fread(buf,1,sizeof(buf),stdin);
    if (n == 0 || n >= sizeof(buf) || ferror(stdin) || memchr(buf,0,n)) return 2;
    buf[n] = 0;
    struct OpenJtalkRc *jt = NULL;
    if (voicevox_open_jtalk_rc_new(argv[1],&jt)) return 3;
    char *json = NULL;
    int code = voicevox_open_jtalk_rc_analyze(jt,buf,&json);
    if (!code) {
        if (fputs(json,stdout) < 0) code = 4;
        voicevox_string_free(json);
    }
    voicevox_open_jtalk_rc_delete(jt);
    return code ? 4 : 0;
}
