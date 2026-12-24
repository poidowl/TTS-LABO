import { encodeWav } from "../../../src/wav.mjs";
import { next, replay, session } from "./exchange.mjs";
import { adaptation, afterglow, histories } from "./trials.mjs";

const $ = id => document.getElementById(id);
const lines = {ja:"おかえり", en:"Welcome home."};
const stories = {ja:["おかえり","よかった"],en:["Welcome home.","Nice to see you."]};
const urls = [];
let ctx, lang = "ja", playing, calls;
const attached = (node, name, value, type) => {
  node.download = "Kokoro-" + lang + "-" + name;
  node.href = URL.createObjectURL(new Blob([value], {type}));
  urls.push(node.href);
};
const wait = ms => ({type:"wait",ms});
const attempt = {type:"try"};
const line = $("line");
const delay = () => Number($("delay").value);
const error = e => { $("msg").textContent = e.message; };

function stop() {
  if (playing) {
    for (const src of playing.nodes) {
      src.onended = null;
      src.stop();
    }
    playing = null;
  }
  for (const item of document.querySelectorAll(".on")) item.classList.remove("on");
  $("result").textContent = "";
}

// Schedule on one audio clock. A "wait" case still plays its silent gap.
// Replaying a branch does not send new events to the experiment.
async function play(sequence) {
  stop();
  const run = playing = {nodes:[]};
  try {
    ctx ??= new AudioContext();
    await ctx.resume();
    if (playing !== run) return;
    let pos = ctx.currentTime + 0.035;
    const windows = [];
    for (const item of sequence) {
      const node = ctx.createBufferSource();
      const count = item.take?.audio.length ?? Math.max(1, item.ms * 48);
      const buffer = ctx.createBuffer(1, count, 48000);
      if (item.take) buffer.copyToChannel(item.take.audio,0);
      node.buffer = buffer;
      node.connect(ctx.destination);
      node.start(pos);
      windows.push({...item, end:pos + buffer.duration});
      run.nodes.push(node);
      pos += buffer.duration;
    }
    let previous;
    function paint() {
      if (playing !== run) return;
      const current = windows.find(w => ctx.currentTime < w.end);
      if (previous !== current) {
        previous?.node?.classList.remove("on");
        current?.node?.classList.add("on");
        $("result").textContent = current?.label ?? "";
        previous = current;
      }
      if (current) requestAnimationFrame(paint);
      else playing = null;
    }
    paint();
  } catch (e) { stop(); error(e); }
}

function card(parent,title,take,name,detail) {
  const el = document.createElement("article");
  el.innerHTML = '<h3></h3><small></small><div class="row"><button>▶ 再生</button><a>WAV</a></div>';
  el.querySelector("h3").textContent = title;
  el.querySelector("small").textContent = detail;
  el.querySelector("button").onclick = () => play([{take,node:el,label:title}]);
  const a = el.querySelector("a");
  attached(a,name+".wav",encodeWav(take.audio,48000),"audio/wav");
  parent.append(el);
  return el;
}
function drawLine(result,i) {
  const title = i ? "B　最近はゆっくり" : "A　最近はすぐ";
  const el = document.createElement("div");
  el.className = "track";
  el.style.setProperty("--tone", i ? "var(--b)" : "var(--a)");
  el.innerHTML = '<div class="row"><strong></strong><b></b></div><div class="hist">過去の返事</div>' +
    '<div class="rail"><span></span><b></b></div><div class="row"><small></small><button>▶ この場合を聴く</button></div>';
  el.querySelector("strong").textContent = title;
  const hist = el.querySelector(".hist");
  for (const n of histories[i]) {
    const chip = document.createElement("i");
    chip.textContent = n;
    hist.append(chip);
  }
  hist.append(" ms");
  const target = result.next.ms;
  el.querySelector(".rail span").style.width = (100 * target / 1600)+"%";
  el.querySelector("button").onclick = () => play(sequence(i));
  $("lines").append(el);
  return { ...result, el, title };
}
function sequence(i) {
  const { first,el:node,title,quiet } = calls[i];
  const seq = [{node,take:first.take,label:title+"　ひと声目"}];
  if (delay()) seq.push({node,ms:delay(),label:title+"　返事を待つ"});
  if (quiet.take) seq.push({node,take:quiet.take,label:title+"　もう一度"});
  return seq;
}
function judge() {
  stop();
  $("amount").textContent = delay()+" ms";
  if (!calls) return;
  $("both").disabled = false;
  for (const call of calls) {
    call.el.querySelector("button").disabled = false;
    const { first,el } = call;
    const { log } = replay([wait(delay()),attempt],first.state);
    const quiet = call.quiet = log.at(-1);
    const label = quiet.take ? "もう一度呼ぶ" : "まだ待つ";
    el.querySelector(".row b").textContent = label;
    el.querySelector(".rail b").style.left = (100 * delay()/1600)+"%";
    el.querySelector("small").textContent = "目安 "+first.next.ms+" ms　"+
      (quiet.take ? "発声可" : "あと "+quiet.next.ms+" ms");
  }
  const summary = calls.map(({ title,first,quiet,history }) => ({
    title,history,ms:delay(),deadlineMs:first.next.ms,first:first.take.trace,
    state:first.state,action:quiet.action,remainingMs:quiet.next.ms,second:quiet.take?.trace,
  }));
  const a = $("log");
  if (a.hasAttribute("href")) {
    URL.revokeObjectURL(a.href);
    urls.pop(); // log is always the final URL
  }
  attached(a,"record.json",JSON.stringify(summary,null,2),"application/json");
}
function clear() {
  stop();
  calls = null;
  for (const url of urls.splice(0)) URL.revokeObjectURL(url);
  $("log").removeAttribute("href");
  for (const id of ["lines","takeList","held"]) $(id).replaceChildren();
  $("both").disabled = $("three").disabled = true;
  $("match").textContent = $("case").textContent = $("story").textContent = $("feedback").textContent = "";
}
function build() {
  clear();
  try {
    const text = line.value.trim();
    calls = histories.map((history, i) => {
      const first = replay([{type:"begin",scene:"daily",text,lang},attempt],session({history})).log[1];
      return drawLine({history,first,next:next(first.state)},i);
    });
    const [a,b] = calls.map(c => c.first.take.fs01);
    $("match").textContent = a.length===b.length && a.every((n,i)=>n===b[i])
      ? "A と B のひと声目は FS01 が完全一致" : "ひと声目が異なります";
    const first = calls[0].first;
    const quiet = replay([wait(800),attempt],first.state).log.at(-1);
    const ask = replay([wait(800),{type:"ask",turn:1},attempt],first.state).log.at(-1);
    $("case").textContent = "A が「"+text+"」と言ったあと。ここは800 msに固定。";
    const slots = [];
    for (const [title,take,key] of [
      ["🍎 ひと声目", first.take,"first"],["🦍 返事がない",quiet.take,"quiet"],
      ["🎺 「え？」と聞かれた", ask.take,"ask"],
    ]) {
      const node = card($("takeList"),title,take,key,"発話 "+take.trace.speechMs+" ms");
      if (slots.length) slots.push({ms:280});
      slots.push({node,take,label:title});
    }
    $("three").onclick = () => play(slots);
    $("feedback").textContent = "🐼 返事があれば終了。相手が話している間も口を挟みません。";
    const [greeting,follow] = stories[lang];
    $("story").textContent = "再会の「"+greeting+"」に返事が来たあと、同じ「"+follow+"」を言う。次の声を聴き比べます。";
    for (const ms of [250,5000]) {
      const {take} = afterglow({text:greeting,follow,lang,ms}).next;
      card($("held"),"返事の "+ms/1000+" 秒後",take,"after-"+ms,
        "発話 "+take.trace.speechMs+" ms　音高の指示は最高 "+Math.round(Math.max(...take.trace.pitchHz))+" Hz");
    }
    $("both").disabled = $("three").disabled = false;
    $("msg").textContent = first.take.trace.guessed.length ? "推測読み　"+first.take.trace.guessed.join("、") : "";
    judge();
  } catch (e) { clear(); error(e); }
}
$("stop").onclick = stop;
$("both").onclick = () => play([...sequence(0),{ms:480,label:"次は B"},...sequence(1)]);
$("delay").oninput = () => {
  stop();
  $("amount").textContent=delay()+" ms";
  $("both").disabled = true;
  for (const el of document.querySelectorAll(".track button")) el.disabled = true;
};
$("delay").onchange = judge;
$("reset").onclick = () => { $("delay").value=800; judge(); };
document.querySelector("form").onsubmit = e => { e.preventDefault(); build(); };
line.oninput = () => { clear(); $("msg").textContent = "台詞を反映してください。"; };
for (const id of ["ja","en"]) $(id).onclick = () => {
  lines[lang] = line.value;
  lang = id;
  for (const key of ["ja","en"]) {
    $(key).classList.toggle("active",lang===key);
    $(key).setAttribute("aria-pressed",String(lang===key));
  }
  line.value = lines[lang];
  build();
};
build();

function runTrial() {
  stop();
  const ms = Number($("lag").value);
  $("run").disabled = true;
  $("rounds").textContent = "計算中…";
  requestAnimationFrame(() => setTimeout(() => {
    try {
      const results = [false,true].map(backoff => adaptation({backoff,replies:Array(8).fill(ms)}));
      $("rounds").replaceChildren();
      for (const [i,rows] of results.entries()) {
        const heading = document.createElement("strong");
        const count = rows.filter(r=>r.retried).length;
        heading.textContent = (i ? "次の回に猶予をつける" : "猶予なし") + "　呼び直し " + count + " / 8";
        const boxes = document.createElement("div");
        boxes.className = "rounds";
        for (const r of rows) {
          const el = document.createElement("span");
          el.className = r.retried ? "retry" : "";
          el.textContent = r.threshold;
          const tag = document.createElement("b");
          tag.textContent = r.retried ? "再呼" : "学習";
          el.append(tag);
          boxes.append(el);
        }
        $("rounds").append(heading,boxes);
      }
    } catch (e) { $("rounds").textContent = e.message; }
    finally { $("run").disabled = false; $("lag").disabled = false; }
  },0));
  $("lag").disabled = true;
}
$("lag").oninput = () => {
  $("lagValue").textContent = Number($("lag").value).toLocaleString("en-US")+" ms";
  $("rounds").replaceChildren();
};
$("run").onclick = runTrial;
