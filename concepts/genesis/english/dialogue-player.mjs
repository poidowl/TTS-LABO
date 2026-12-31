import {scenes} from "./scenes.mjs";
import {renderDialogue} from "./dialogue.mjs";
import {parsePackedCMU} from "./slim-dict.mjs";
import {encodeWav} from "../../../src/wav.mjs";

const $ = id => document.getElementById(id);
const japanese = /^ja\b/i.test(navigator.language);
const t = (en, ja) => japanese ? ja : en;
const names = {A:"June", B:"Max"};
const pad = n => String(n).padStart(2,"0");
const clock = ms => Math.floor(ms/60000) + ":" + pad(Math.floor(ms/1000)%60);
const player = new Audio();
const library = [...scenes];
let dictionary, scene = scenes[0], acted = true;
let turns, duration, current = -1, frame, wavURL;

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
function transcript() {
  const rows = turns.map(({speaker,text,focusWord},i) => {
    const row = document.createElement("button");
    row.title = t("Play from this line","このセリフから再生");
    const name = document.createElement("span");
    name.className = "name";
    name.dataset.speaker = speaker;
    name.textContent = names[speaker];
    const line = document.createElement("span");
    const match = focusWord && [...text.matchAll(/[a-z0-9]+(?:['’][a-z0-9]+)*/gi)]
      .find(m => m[0].toLowerCase().replaceAll("’","'") === focusWord.toLowerCase().replaceAll("’","'"));
    if (match) {
      const mark = document.createElement("mark");
      mark.textContent = match[0];
      line.append(text.slice(0,match.index), mark, text.slice(match.index + match[0].length));
    } else line.textContent = text;
    row.append(name,line);
    row.onclick = () => playAt(turns[i].startMs);
    return row;
  });
  $("turns").replaceChildren(...rows);
  current = -1;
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
  if (index===current) return;
  const list = $("turns");
  list.children[current]?.removeAttribute("aria-current");
  current = index;
  const row = list.children[current];
  row.setAttribute("aria-current","true");
  $("cue").textContent = direction(turns[index]);
  // Scroll just the transcript. Never move the page away from the controls.
  const line = row.getBoundingClientRect(), box = list.getBoundingClientRect();
  if (line.top < box.top || line.bottom > box.bottom)
    list.scrollTop += line.top - box.top - (box.height-line.height)/2;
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
player.onended = player.onpause = updatePlayer;
$("play").onclick = () => player.paused ? playAt(player.ended ? 0 : null) : player.pause();
$("replay").onclick = () => playAt(0);
$("seek").oninput = () => {
  player.currentTime = Number($("seek").value)/1000;
  position(Number($("seek").value));
};

// The player and the download share exactly the same WAV. Only retain the current take.
function load(next, performance, compare = false) {
  error();
  const resume = compare && !player.paused;
  const startTurn = compare && !player.ended && player.currentTime>0 ? current : -1;
  player.pause();
  const result = renderDialogue(next.lines,{acted:performance,dictionary});
  const wav = encodeWav(result.audio,result.sampleRate);
  const url = URL.createObjectURL(new Blob([wav],{type:"audio/wav"}));
  if (wavURL) URL.revokeObjectURL(wavURL);
  player.src = wavURL = $("save").href = url;
  player.load();
  scene = next;
  acted = performance;
  turns = result.turns;
  duration = result.audio.length*1000/result.sampleRate;
  $("save").download = "Genesis-" + scene.id + "-" + (acted ? "acted" : "plain") + ".wav";
  $("acted").setAttribute("aria-pressed",String(acted));
  $("plain").setAttribute("aria-pressed",String(!acted));
  $("scene").value = scene.id;
  $("title").textContent = scene.title;
  $("counter").textContent = scene.id === "custom" ? t("Custom","自作") :
    t("Scene ","会話 ") + pad(scenes.indexOf(scene)+1) + " / " + pad(scenes.length);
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

function editing(open) {
  error();
  player.pause();
  for (const id of ["tools","chooser","turns","note"]) $(id).hidden = open;
  $("controls").disabled = open;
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
  const lines = [];
  for (const [i,line] of $("script").value.split("\n").entries()) {
    if (!line.trim()) continue;
    const match = line.trim().match(/^([ab])\s*[:：]\s*(.+)$/i);
    if (!match) return error(t("Start line "+(i+1)+" with A: or B: and add English text.",
      (i+1)+" 行目の先頭に A: または B: を付け、英文を書いてください。"));
    lines.push({speaker:match[1].toUpperCase(),text:match[2]});
  }
  if (!lines.length || lines.length>40)
    return error(t("Write 1 to 40 lines.","1～40 行で書いてください。"));
  if (lines.some(l=>l.text.length>240) || lines.reduce((sum,l)=>sum+l.text.length,0)>2400)
    return error(t("Use up to 240 characters per line and 2,400 in total.","各行 240 文字以内、合計 2,400 文字以内で書いてください。"));
  const custom = {id:"custom",title:t("My conversation","自分の会話"),lines};
  try {
    load(custom,acted);
    if (library.length===scenes.length) $("scene").add(new Option(custom.title,custom.id));
    library[scenes.length] = custom;
    $("scene").value = custom.id;
    editing(false);
  } catch (e) {
    error(e.message);
  }
};

async function start() {
  const data = Uint8Array.from(atob($("dict").textContent),ch=>ch.charCodeAt(0));
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("gzip"));
  dictionary = parsePackedCMU(await new Response(stream).text());
  load(scene,acted);
  for (const id of ["scene","tools","controls"]) $(id).disabled = false;
}
start().catch(e=>{
  $("playText").textContent = t("Unavailable","利用不可");
  error(t("Could not start. Please use a recent browser. ","起動できません。最新のブラウザでお試しください。") + e.message);
});
