# Català · six pronunciation profiles in Genesis

Choose the pronunciation separately from the speaker. Both existing entry points use the same word rules and phrase planner. Omitting `--dialect` keeps the Central path. The five additional profiles are experimental. Each samples particular local features.

| `--dialect` | A contrast to try | End of a neutral yes–no question |
| --- | --- | --- |
| `central` | Existing Barcelona model | Existing rise |
| `nord-occidental` | Lleida *casa* ends in open [ɛ], *peix* has [j] | Earlier peak, low ending |
| `valencia` | *sopar* keeps [ɾ], *vi* uses [v] | Down then up, after Alboraia |
| `septentrional` | Rosselló *cançó* ends in [u] | Low accent then up, after Forques |
| `balear` | Mallorcan *pera* has stressed [ə], *pont* keeps [t] | High preceding peak then down, after Palma |
| `algueres` | *vida* uses [v] and [ɾ], *porta* has a lateral | Continued fall, after l’Alguer |

## Same speaker, same sentence

Use the public analytic voice first. This needs Node 20+ and no recording. Run from the repository root. Output directories must be new and outside Git.

```sh
work=$(mktemp -d)
for d in central nord-occidental valencia septentrional balear algueres
do
  node concepts/genesis/shared/cli.mjs --neutral --lang ca --dialect "$d" \
    --text 'Teniu mandarines?' --out "$work/$d"
done
```

Each directory contains `ca.wav` and a `ca.json` trace. To keep a saved shared speaker, replace `--neutral` with `--voice /private/voice.json`. For the other path, a v1 U/A/P pair, use the existing pair reader.

```sh
node concepts/genesis/kokoro/catalan.mjs --dialect balear --print-phones --text 'La vida a casa. Una pera.'
node concepts/genesis/kokoro/catalan.mjs --dialect balear --pair /private/pair \
  --text 'Teniu mandarines?' --out "$work/pair.wav"
```

The first command needs no voice. With an explicit dialect, read `segments` to distinguish stress from vowel quality. The legacy uppercase display collapses stressed e and open E. JavaScript accepts `{dialect}` in `catalanToParts`, `synthesizeCatalan`, and as the last argument to shared `plan` and `speak`. The [optional FS01 clarity comparison](README.md#fs01-で子音の輪郭を比較する) is independent and off by default.

## Where to change a rule

- [Word rules](catalan-dialects.mjs) run after syllabification, before sandhi. Final consonant retention is selected before deletion in [the common planner](catalan.mjs). The vocabulary lists are small. They do not resolve homographs or all local exceptions.
- The shared route has its own labiodental [v]. The pair route uses a recorded v law when available. Otherwise it combines voicing from z with high-band friction from f. The stressed schwa keeps the stressed duration and level treatment. Northern mid vowels use the available e and o.
- [Question contours](catalan-intonation.mjs) attach pitch movements to vowel locations. The automatic heuristic excludes common question words. It cannot infer intent or distinguish every question type. The pitch offsets are hypotheses. Other sentence types retain the common prosody.
- [Tests](../../../test/genesis-catalan-dialects.test.mjs) check phoneme sequences, contour direction, speaker paths and both CLIs. These checks do not certify a native accent. The IPA forms below describe sources. The unchanged Central lexicon still differs on words including *pera*, *cadena* and *pont*.

## Evidence for the pronunciation contrasts

The linked words open Alcover and Moll’s *Diccionari català-valencià-balear* (DCVB). Each pair gives a Central form first, then a regional form. The broad IPA below simplifies the historical dictionary’s *Fon.* transcriptions. The stress mark [ˈ] precedes the stressed syllable.

| Variety | Examples from the DCVB | Where the pattern varies |
| --- | --- | --- |
| Northwestern, including Lleida | [cadena](https://dcvb.iec.cat/results.asp?word=cadena) [kəˈðɛnə] → [kaˈðenɛ], [mare](https://dcvb.iec.cat/results.asp?word=mare) [ˈmaɾə] → [ˈmaɾe], [peix](https://dcvb.iec.cat/results.asp?word=peix) [peʃ] → [pejʃ] | The final [ɛ] in *cadena* occurs in Lleida. Tortosa has [a]. |
| Valencian | [sopar](https://dcvb.iec.cat/results.asp?word=sopar) [suˈpa] → [soˈpaɾ], [gent](https://dcvb.iec.cat/results.asp?word=gent) [ʒen] → [d͡ʒent], [vi](https://dcvb.iec.cat/results.asp?word=vi) [bi] → [vi] | Castelló and Alacant have [vi]. València city has [bi] and the *apitxat* form [t͡ʃent]. |
| Balearic, especially Mallorca | [pera](https://dcvb.iec.cat/results.asp?word=pera) [ˈpɛɾə] → [ˈpəɾə], [posar](https://dcvb.iec.cat/results.asp?word=posar) [puˈza] → [poˈza], [pont](https://dcvb.iec.cat/results.asp?word=pont) [pɔn] → [pɔnt] | Maó has [ɛ] in *pera*. Sóller, Menorca and Ibiza have [u] in *posar*. Ibiza has [pɔn]. |
| Northern, Rosselló | [cançó](https://dcvb.iec.cat/results.asp?word=canco) [kənˈso] → [kənˈsu], [flor](https://dcvb.iec.cat/results.asp?word=flor) [flɔ] → [flu], [bosc](https://dcvb.iec.cat/results.asp?word=bosc) [bɔsk] → [bosk] | The dictionary records [bosk] in Elna, Catllar and Serrallonga. Central [ɔ] alone cannot predict the northern vowel. |
| Algherese, l’Alguer | [vida](https://dcvb.iec.cat/results.asp?word=vida) [ˈbiðə] → [ˈviɾa], [volar](https://dcvb.iec.cat/results.asp?word=volar) [buˈɫa] → [vuˈɾa], [porta](https://dcvb.iec.cat/results.asp?word=porta) [ˈpɔɾtə] → [ˈpɔlta] | Intervocalic *d* and *l* can surface as [ɾ]. The entry for [escala](https://dcvb.iec.cat/results.asp?word=escala) also records [asˈkala] with [l]. |

The *Gran enciclopèdia catalana* [dialect overview](https://www.enciclopedia.cat/gran-enciclopedia-catalana/catala) describes one stressed mid front vowel and one mid back vowel in Northern Catalan, alongside the raising of historical close *o* to [u]. Its entries on [Mallorcan](https://www.enciclopedia.cat/gran-enciclopedia-catalana/mallorqui) and [Algherese](https://www.enciclopedia.cat/gran-enciclopedia-catalana/algueres) explain the effects of stress and surrounding sounds. The University of Barcelona provides sound charts for [Central](https://sonsdelcatala.ub.edu/taules-de-sons-central), [Northwestern](https://sonsdelcatala.ub.edu/taules-de-sons-nord-occidental) and [Valencian](https://sonsdelcatala.ub.edu/taules-de-sons-valencia) Catalan.

## Listening to yes–no questions

In [prompt 2a1](https://prosodia.upf.edu/atlesentonacio/resultats/fitxes/2a1.html) of Prieto and Cabré’s *Atles interactiu de l’entonació del català* (UPF, 2007–2012), speakers ask a shopkeeper about fruit. The recordings share a situation, but the wording varies.

- In [Barcelona](https://prosodia.upf.edu/atlesentonacio/enquestes/catalunya/catalacentral/barcelona/frases/2a1.html), [Alboraia](https://prosodia.upf.edu/atlesentonacio/enquestes/valencia/valencia/alboraia/frases/2a1.html) and [Forques](https://prosodia.upf.edu/atlesentonacio/enquestes/catalunya_nord/catala_septentrional/forques/frases/2a1.html), pitch rises from the stressed *-ri-* of *mandarines* to the last syllable.
- In [Lleida](https://prosodia.upf.edu/atlesentonacio/enquestes/catalunya/catalanord_occidental/lleida/frases/2a1.html), *Que teniu mandarines?* ends low. In [Palma](https://prosodia.upf.edu/atlesentonacio/enquestes/illesbalears/mallorca/palma/frases/2a1.html), pitch continues falling after *-ri-*. The [l’Alguer](https://prosodia.upf.edu/atlesentonacio/enquestes/alguer/algueres/alguer/dones2/frases/2a1.html) speaker asks *Teniu taronja?* and falls through *-ron-ja*.

These contours describe individual recordings. Alboraia is near València and Forques is in Rosselló. Each link identifies the actual recording site.
