import {parseConversation,subtitles,speechPlan,names} from "./radio-script.mjs";
import {readingOptions} from "./context.mjs";
import {parseSpelling} from "./words.mjs";
import {validateClock} from "./clock.mjs";
import {coarticulationVersion} from "./coarticulation.mjs";
import {validateContrast} from "./contrast.mjs";
import {scenes} from "./scenes.mjs";
import {renderDialogue,replayDialogue} from "./dialogue.mjs";
import {parsePackedCMU} from "./slim-dict.mjs";
import {encodeWav} from "../../../src/wav.mjs";

const $ = id => document.getElementById(id);
const japanese = /^ja\b/i.test(navigator.language);
const t = (en, ja) => japanese ? ja : en;
const pad = n => String(n).padStart(2,"0");
const clock = ms => Math.floor(ms/60000) + ":" + pad(Math.floor(ms/1000)%60);
const player = new Audio();
const library = [...scenes];
let selection, timing, planURL, captionURL;
let useContrast=false, motion=false, linking=false, contour, pace="plain";
let spelling, contrast, dictionary, scene = scenes[0], acted = true;
let turns, duration, current = -1, frame, wavURL, activeWord;
let inspect = false;
const readingName = {
  edited:t("Your reading","指定した読み"), cmu:t("CMUdict","発音辞書"), lexicon:t("Vocabulary","基本語"),
  symbol:t("Symbol","記号"), number:t("Number","数字の読み"), title:t("Title","敬称"),
  context:t("Context","前後の語"), echo:t("Echo","前のセリフ"),
  letters:t("Spelled out","字の名前"), morphology:t("Word ending","語尾の規則"),
  spelling:t("Estimated from spelling","綴りから推定"), guess:t("Rule estimate","簡易規則で推定"),
};

document.documentElement.lang = t("en","ja");
if (japanese) {
  for (const el of document.querySelectorAll("[data-ja]")) el.textContent = el.dataset.ja;
  for (const [id, label] of Object.entries({
    seek:"再生位置", replay:"最初から再生", prev:"前の会話", next:"次の会話", scene:"会話を選ぶ"
  })) $(id).setAttribute("aria-label",label);
}
for (const id of ["prev","next","replay"]) $(id).title = $(id).getAttribute("aria-label");
for (const item of scenes) $("scene").add(new Option(item.title,item.id));

function error(message = "") {
  $("error").textContent = message;
  $("error").hidden = !message;
}

function direction({cue,focusWord,ending}) {
  if (cue==="plain") return t("Plain reading with even pauses between speakers.","話者が交代する間を一定にして、淡々と読みます。");
  if (focusWord) {
    const en = {echo:"Echoes a word from the last line",contrast:"Stresses what changed",reply:"Picks one of the choices"};
    const ja = {echo:"前のセリフの言葉を聞き返します",contrast:"前と違う言葉を強調します",reply:"選んだ答えを強調します"};
    return t((en[cue] || "Emphasizes the word") + " “" + focusWord + "”.",
      "「" + focusWord + "」にアクセント。" + (ja[cue] || "大文字の語を強調します。"));
  }
  switch(cue) {
    case "question": return ending==="rise" ?
      t("Hear the pitch lift at the end of the question.","質問の最後で声が上がります。") :
      t("Hear the pitch fall at the end of the question.","質問の最後で声が下がります。");
    case "agreement": return t("A quick acknowledgment keeps the exchange moving.","短い相づちで会話が弾みます。");
    case "hesitation": return t("The speaker slows down to think.","考えながら、ゆっくりと話します。");
    case "exclamation": return t("A livelier rhythm brings out the exclamation.","弾むリズムで感情を込めます。");
    case "opening": return t("Listen to the opening line, then the pause before the reply.","最初のセリフと、返事の前の間に耳を傾けてみましょう。");
    default: return t("Listen for the timing of the reply.","返事が入るタイミングに注目しましょう。");
  }
}

// Keep the author's spelling and punctuation, including in user-edited scripts.
function pronunciation(w) {
  const label=w.spoken?.join(" ") ?? w.word;
  return [label, w.phones.join(" "), readingName[w.source], japanese ? reasonJA[w.cue] ?? w.cue : w.cue].filter(Boolean).join("  ·  ");
}

function showWords() {
  const list=$("turns");
  for (let i=0; i<turns.length; i++) {
    const line=list.children[i], words=turns[i].words;
    line.querySelectorAll(".word").forEach((token,j) => {
      const label=pronunciation(words[j]);
      token.title=label;
      if (!inspect) return;
      const note=document.createElement("small");
      note.className="reading";
      note.textContent=words[j].spoken?.join(" ") ?? words[j].phones.join(" ");
      token.append(note);
    });
  }
  list.classList.toggle("inspect",inspect);
}

function transcript() {
  const rows = turns.map(({speaker,text,words},i) => {
    const row = document.createElement(inspect ? "div" : "button");
    row.className="line";
    const name = document.createElement(inspect ? "button" : "span");
    const play = inspect ? name : row;
    play.title = t("Play from this line","このセリフから再生");
    play.setAttribute("aria-label",names[speaker]+" · "+text);
    name.className = "name";
    name.dataset.speaker = speaker;
    name.textContent = names[speaker];
    const line = document.createElement("span");
    let end = 0;
    for (const [j,{word,offset,focus,source,spoken}] of words.entries()) {
      line.append(text.slice(end,offset));
      const editable = inspect && !spoken;
      const token = document.createElement(editable ? "button" : "span");
      const punctuation = inspect ? text.slice(offset+word.length).match(/^[.,:;!?…”’"]+/)?.[0] ?? "" : "";
      token.textContent = word + punctuation;
      token.className = focus ? "word focus" : "word";
      if (editable) {
        token.setAttribute("aria-haspopup","dialog");
        token.onclick=()=>openReading(i,j);
      }
      if (source==="edited") token.dataset.edited="true";
      if (source==="spelling" || source==="guess") token.dataset.estimate="true";
      line.append(token);
      end = offset + word.length + punctuation.length;
    }
    line.append(text.slice(end));
    row.append(name,line);
    play.onclick = () => playAt(turns[i].startMs);
    return row;
  });
  $("turns").replaceChildren(...rows);
  current = -1;
  activeWord = null;
  showWords();
}

function waveform(audio) {
  // Aggregate into a fixed number of bars so long scripts stay inexpensive to seek.
  let path = "";
  for (let i = 0; i < 90; i++) {
    const end = Math.floor((i+1)*audio.length/90);
    let peak = 0;
    for (let j = Math.floor(i*audio.length/90); j < end; j++) peak = Math.max(peak,Math.abs(audio[j]));
    const h = Math.max(1,Math.round(23*Math.sqrt(peak)));
    path += "M" + (4*i) + " " + (24-h) + "h2.6v" + (2*h) + "h-2.6Z";
  }
  $("peaks").setAttribute("d",path);
}

function position(ms) {
  const progress = Math.min(1,ms/duration);
  $("seek").value = ms;
  $("seek").setAttribute("aria-valuetext",clock(ms));
  $("seek").parentElement.style.setProperty("--progress",progress*100+"%");
  $("fill").setAttribute("width",360*progress);
  $("time").textContent = clock(ms);
  const index = Math.max(0,turns.findLastIndex(turn => turn.startMs<=ms));
  const list = $("turns");
  const word=turns[index].words.findIndex(w => w.startMs<=ms && ms<w.endMs);
  const wordNode=word<0 ? null : list.children[index].querySelectorAll(".word")[word];
  if (activeWord!==wordNode) {
    activeWord?.removeAttribute("data-playing");
    activeWord=wordNode;
    activeWord?.setAttribute("data-playing","true");
    if (activeWord && current===index) followText(activeWord);
  }
  if (index===current) return;
  list.children[current]?.removeAttribute("aria-current");
  current = index;
  const row = list.children[current];
  row.setAttribute("aria-current","true");
  $("cue").textContent = inspect ?
    t("Select a word to change its sound. Select a name to play the line.",
      "単語を押すと発音を変更。名前を押すと、その行から再生します。") : direction(turns[index]);
  followText(row);
}

function followText(row) {
  // Scroll just the transcript. Never move the page away from the controls.
  const list=$("turns");
  const line = row.getBoundingClientRect(), box = list.getBoundingClientRect();
  if (line.top < box.top || line.bottom > box.bottom)
    list.scrollTop += line.top - box.top - Math.max(0,(box.height-line.height)/2);
}

function updatePlayer() {
  cancelAnimationFrame(frame);
  const playing = !player.paused && !player.ended;
  $("play").setAttribute("aria-pressed",String(playing));
  $("playText").textContent = playing ? t("Pause","一時停止") :
    player.ended ? t("Replay","もう一度") : t("Play","再生");
  if (!turns) return;
  position(player.ended ? duration : player.currentTime*1000);
  if (playing) frame = requestAnimationFrame(updatePlayer);
}

function playAt(ms) {
  error();
  if (ms!=null) player.currentTime = ms/1000;
  player.play().catch(e => {
    // Switching scenes may cancel a still-pending play request.
    if (e.name!=="AbortError") error(t("Playback failed. Try saving the WAV.","再生できません。WAV を保存してお試しください。"));
    updatePlayer();
  });
  updatePlayer();
}
player.onpause = updatePlayer;
player.onended = () => {
  updatePlayer();
  const i = $("scene").selectedIndex + 1;
  // Play through the published set once. Never enter a custom script uninvited.
  if (!player.ended || !$("autoplay").checked || i<1 || i>=scenes.length ||
      !$("editor").hidden || document.querySelector("dialog[open]")) return;
  try {
    load(library[i],acted);
    playAt(0);
  } catch (e) { error(e.message); }
};
$("play").onclick = () => player.paused ? playAt(player.ended ? 0 : null) : player.pause();
$("replay").onclick = () => playAt(0);
$("seek").oninput = () => {
  player.currentTime = Number($("seek").value)/1000;
  position(Number($("seek").value));
};

// The player and the download share exactly the same WAV. Only retain the current take.
function load(next, performance, compare = false, prepared) {
  error();
  const resume = compare && !player.paused;
  const startTurn = compare && !player.ended && player.currentTime>0 ? current : -1;
  player.pause();
  const result = prepared ?? renderDialogue(next.lines,{acted:performance,dictionary,spelling,linking,
    contrast:motion ? contour : useContrast ? contrast : undefined,
    rhythm:pace==="plain" ? undefined : timing, keepTempo:pace==="fixed"});
  const wav = encodeWav(result.audio,result.sampleRate);
  const url = URL.createObjectURL(new Blob([wav],{type:"audio/wav"}));
  if (wavURL) URL.revokeObjectURL(wavURL);
  player.src = wavURL = $("save").href = url;
  player.load();
  scene = next;
  acted = performance;
  turns = result.turns;
  const count=turns.flatMap(t=>t.words).filter(w=>["spelling","guess"].includes(w.source)).length;
  $("estimated").hidden=!count;
  $("estimated").textContent=count ? t(count+" estimated","推定 "+count+" 語") : "";
  duration = result.audio.length*1000/result.sampleRate;
  const suffix=(pace==="plain" ? "" : "-"+pace)+
    (motion ? "-motion" : contrast && !useContrast ? "-base" : "")+(linking ? "-linked" : "");
  $("save").download = "Genesis-" + scene.id + "-" + (acted ? "acted" : "plain") + suffix + ".wav";
  $("rules").classList.toggle("active",Boolean(suffix));
  $("originalVoice").setAttribute("aria-pressed",String(useContrast && !motion && !linking && pace==="plain"));
  $("connectedVoice").setAttribute("aria-pressed",String(motion && !linking && pace==="clock"));
  $("acted").setAttribute("aria-pressed",String(acted));
  $("plain").setAttribute("aria-pressed",String(!acted));
  $("scene").value = scene.id;
  $("title").textContent = scene.title;
  $("counter").textContent = scene.id === "custom" ? t("Custom","自作") :
    t("Scene ","会話 ") + pad(scenes.findIndex(s=>s.id===scene.id)+1) + " / " + pad(scenes.length);
  $("duration").textContent = clock(duration);
  $("seek").max = duration;
  waveform(result.audio);
  transcript();
  if (startTurn>=0) player.currentTime = turns[startTurn].startMs/1000;
  updatePlayer();
  if (resume) playAt();
}

function choose(index, performance = acted) {
  try {
    const next = library[(index + library.length)%library.length];
    load(next,performance,next===scene && performance!==acted);
  } catch (e) {
    $("scene").value = scene.id;
    error(e.message);
  }
}
$("scene").onchange = () => choose($("scene").selectedIndex);
$("prev").onclick = () => choose($("scene").selectedIndex-1);
$("next").onclick = () => choose($("scene").selectedIndex+1);
$("acted").onclick = () => !acted && choose($("scene").selectedIndex,true);
$("plain").onclick = () => acted && choose($("scene").selectedIndex,false);

$("showWords").onclick = () => {
  inspect=!inspect;
  $("showWords").setAttribute("aria-pressed",String(inspect));
  transcript();
  position(player.ended ? duration : player.currentTime*1000);
};

// Compare from the same turn, even when the phone durations change.
// The selected script, reading edits and performance stay in place.
function compareVoice(connected) {
  const old={useContrast,motion,linking,pace};
  const index=player.ended ? 0 : Math.max(0,current);
  try {
    useContrast=true;
    motion=connected;
    linking=false;
    pace=connected ? "clock" : "plain";
    load(scene,acted);
    playAt(turns[index].startMs);
  } catch (e) {
    ({useContrast,motion,linking,pace}=old);
    error(e.message);
  }
}
$("originalVoice").onclick=()=>compareVoice(false);
$("connectedVoice").onclick=()=>compareVoice(true);

function editing(open) {
  error();
  player.pause();
  for (const id of ["tools","chooser","turns","note"]) $(id).hidden = open;
  $("controls").disabled = open;
  $("rules").disabled = open;
  $("compare").disabled = open;
  $("editor").hidden = !open;
  if (open) {
    $("save").removeAttribute("href");
    $("script").value = scene.lines.map(line=>line.speaker+": "+line.text).join("\n");
    $("script").focus();
  } else {
    $("save").href = wavURL;
    $("edit").focus();
  }
}
$("edit").onclick = () => editing(true);
$("cancel").onclick = () => editing(false);
$("script").onkeydown = e => { if (e.key==="Escape" && !e.isComposing) editing(false); };
$("apply").onclick = () => {
  try {
    const lines=parseConversation($("script").value,{previous:scene.lines,japanese});
    loadCustom(lines,acted);
    editing(false);
  } catch (e) {
    error(e.message);
  }
};

function loadCustom(lines,performance,prepared) {
  const custom = {id:"custom",title:t("My conversation","自分の会話"),lines};
  load(custom,performance,false,prepared);
  if (library.length===scenes.length) $("scene").add(new Option(custom.title,custom.id));
  library[scenes.length]=custom;
  $("scene").value=custom.id;
}

// A pronunciation changes one occurrence in this tab. The next line can
// still quote it. Rendering always starts from the selected script.
const reasonJA={
  "base form":"原形","past participle":"過去分詞","past time":"過去の出来事",
  "present default":"現在形","live broadcast or adjective":"生放送・形容詞","verb default":"動詞",
  "plural noun":"複数名詞","material":"素材","guide or front":"先導・先頭",
  "eye":"涙","rip":"引き裂く","music":"音楽","fish":"魚","very small":"微小","time unit":"時間の単位",
  "compound":"複合語","singular past":"単数主語の過去形","music default":"音楽の読みを推定",
  "end of a period":"期間の終わり","plural or relative clause":"複数の主語・関係節",
  "near":"近い","moving air":"風","noun":"名詞","object to":"反対する",
  "verb cue":"動詞","noun or adjective default":"名詞・形容詞",
};

function openReading(i,j) {
  player.pause();
  const w=turns[i].words[j];
  selection={i,j};
  $("target").textContent=w.word;
  const reason=japanese ? reasonJA[w.cue] ?? w.cue : w.cue;
  $("source").textContent=[names[turns[i].speaker],readingName[w.source],reason].filter(Boolean).join(" · ");
  $("timings").replaceChildren(...w.timing.map(({phone,startMs,endMs,link})=>{
    const chip=document.createElement("span");
    chip.textContent=phone;
    const ms=document.createElement("small");
    ms.textContent=(endMs-startMs)+" ms";
    if (link) ms.textContent+=t(" · "+link.movedMs+" ms to "+link.next,
      " · "+link.next+" に "+link.movedMs+" ms 移動");
    chip.append(ms);
    return chip;
  }));
  const pairs=new Map();
  for (const part of w.timing) {
    for (const [key,n] of part.contrast?.matches ?? []) {
      const [kind,left,right]=key.split("/");
      if ((kind==="before" || kind==="after") && left!=="#" && right!=="#")
        pairs.set(left+" → "+right,n);
    }
  }
  $("adjacent").hidden=!pairs.size;
  $("adjacent").textContent=t("Observed sound pairs","朗読で隣り合った回数")+" · "+
    [...pairs].map(([key,n])=>key+" × "+n).join("　");
  $("resetReading").hidden=w.source!=="edited";
  $("phoneError").hidden=true;
  $("phones").value=w.phones.join(" ");
  const choices=readingOptions(w.word).map(value=>{
    const button=document.createElement("button");
    button.type="button";
    button.textContent=value;
    button.onclick=()=>setReading(value);
    return button;
  });
  $("choices").replaceChildren(...choices);
  $("wordEditor").showModal();
  $("phones").select();
}
function setReading(value) {
  const {i,j}=selection;
  const word=turns[i].words[j].word;
  const lines=[...scene.lines];
  const pronunciations=(lines[i].pronunciations ?? []).filter(p=>p.index!==j);
  if (value!==null)
    pronunciations.push({index:j,word,phones:value.toUpperCase().trim().split(/\s+/)});
  lines[i]={...lines[i],pronunciations};
  const index=library.indexOf(scene);
  try {
    load({...scene,lines},acted);
  } catch(e) {
    $("phoneError").hidden=false;
    $("phoneError").textContent=/Invalid pronunciation/.test(e.message)
      ? t("Use English sounds separated by spaces. Add 0, 1 or 2 to vowels.",
          "音をスペースで区切り、母音に 0・1・2 のどれかを付けてください。") : e.message;
    return;
  }
  library[index]=scene;
  $("wordEditor").close();
  const token=$("turns").children[i].querySelectorAll(".word")[j];
  token.focus({preventScroll:true});
  playAt(turns[i].startMs);
}
$("pronounce").onsubmit=e=>{e.preventDefault();setReading($("phones").value);};
$("resetReading").onclick=()=>setReading(null);
$("cancelReading").onclick=()=>$("wordEditor").close();

$("rules").onclick=()=>{
  player.pause();
  $("planError").hidden=true;
  $("ruleForm").elements.tone.value=motion ? "motion" : useContrast ? "center" : "base";
  $("ruleForm").elements.pace.value=pace;
  $("linking").checked=linking;
  const joins=turns.flatMap(row=>row.words.flatMap((word,i)=>
    word.timing.filter(p=>p.link).map(p=>word.word+" → "+row.words[i+1].word+" · "+p.link.movedMs+" ms")));
  $("linkDetail").textContent=joins.length ? joins.join(" / ") :
    linking ? t("No change here. Try A perfect fit.","ここでは変化なし。A perfect fit で試せます。") :
    t("Try “need a” in A perfect fit.","A perfect fit の “need a” で試せます。");
  if (planURL) URL.revokeObjectURL(planURL);
  const plan=speechPlan(scene.lines,turns,{acted,useContrast,motion,linking,pace});
  $("plan").href=planURL=URL.createObjectURL(new Blob([plan],{type:"application/json"}));
  $("plan").download=$("save").download.replace(/\.wav$/,".json");
  if (captionURL) URL.revokeObjectURL(captionURL);
  $("captions").href=captionURL=URL.createObjectURL(new Blob([subtitles(turns)],{type:"application/x-subrip"}));
  $("captions").download=$("save").download.replace(/\.wav$/,".srt");
  $("ruleEditor").showModal();
};
$("openPlan").onclick=()=>$("planFile").click();
$("planFile").onchange=async e=>{
  const file=e.target.files[0];
  e.target.value="";
  if (!file) return;
  const dialog=$("ruleEditor");
  const old={useContrast,motion,linking,pace};
  try {
    if (file.size>8*1024*1024) throw Error("Invalid speech plan");
    const plan=JSON.parse(await file.text());
    if (!dialog.open) return;
    const result=replayDialogue(plan,{dictionary,spelling,contrast,contour,rhythm:timing});
    useContrast=plan.useContrast;
    motion=!!plan.motion;
    linking=!!plan.linking;
    pace=plan.pace;
    loadCustom(plan.lines,plan.acted,result);
    dialog.close();
    $("play").focus();
  } catch (err) {
    ({useContrast,motion,linking,pace}=old);
    $("planError").hidden=false;
    $("planError").textContent=t("Cannot restore this plan. Use the JSON saved by this player.",
      "復元できません。このプレイヤーで保存した発声計画を選んでください。");
  }
};
$("cancelRules").onclick=()=>$("ruleEditor").close();
$("ruleForm").onsubmit=e=>{
  e.preventDefault();
  const old={useContrast,motion,linking,pace}, i=Math.max(0,current);
  motion=$("useContour").checked;
  linking=$("linking").checked;
  useContrast=motion || $("useContrast").checked;
  pace=$("ruleForm").elements.pace.value;
  $("ruleEditor").close();
  try {
    load(scene,acted);
    playAt(turns[i].startMs);
  } catch (e) {
    ({useContrast,motion,linking,pace}=old);
    error(e.message);
  }
};

async function unpack(id) {
  const encoded=$(id).textContent;
  if (!encoded) return null;
  const data = Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0));
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).text();
}

async function start() {
  const [entries,rules,corrections,clockText,motionText]=await Promise.all(["dict","spelling","contrast","clockTable","contour"].map(unpack));
  dictionary=parsePackedCMU(entries);
  if (rules) spelling=parseSpelling(JSON.parse(rules));
  if (corrections) {
    contrast=JSON.parse(corrections);
    validateContrast(contrast);
    useContrast=true;
  }
  if (motionText) {
    contour=JSON.parse(motionText);
    validateContrast(contour);
  }
  $("motionOption").hidden=!contour;
  if (clockText) timing=validateClock(JSON.parse(clockText));
  $("toneOptions").hidden=!contrast;
  $("clockOptions").hidden=!timing;
  if (contour?.version===coarticulationVersion) {
    $("motionLabel").textContent=t("Follow the sounds on both sides for tone, breath and volume",
      "前後の音に合わせて響き、息、強さを変える");
    motion=true;
    if (timing) {
      pace="clock";
      $("compare").hidden=$("compare").disabled=false;
    }
  }
  $("rules").hidden=false;
  load(scene,acted);
  for (const id of ["scene","tools","controls"]) $(id).disabled = false;
}
start().catch(e=>{
  $("playText").textContent = t("Unavailable","利用不可");
  error(t("Could not start. Please use a recent browser. ","起動できません。最新のブラウザでお試しください。") + e.message);
});
