(() => {
  const $ = (id) => document.getElementById(id);
  const { model, units, modelHash, unitsHash, example, readings, movements } = JSON.parse(
    $("data").textContent,
  );
  const icons = ["🍎", "🦍", "🎺", "🐼"];
  const names = {
    want: "返事がほしい",
    doubt: "確信がない",
    arousal: "昂り",
    valence: "うれしさの向き",
    contact: "相手の注目",
    repair: "言い直す必要",
    due: "返事を待った度合い",
    echo: "同じ台詞の記憶",
    load: "声の負荷",
  };
  const status = {
    idle: "用件なし",
    ready: "準備済み",
    await: "返事を待つ",
    settled: "もう伝わった",
    cancelled: "取りやめ",
    speak: "言う",
    hold: "もう言わない",
    rest: "ひと息つく",
    wait: "待つ",
    yield: "相手に譲る",
  };
  const action = {
    ...status,
    begin: "用件",
    result: "結果を見た",
    say: "発話",
    ask: "聞き返し",
    notice: "自分で気づく",
    busy: "相手が話す",
    free: "話し終わる",
    orient: "こっちを向く",
    ack: "伝わった",
    probe: "仮に聞く",
    cancel: "中止",
    feel: "気持ちを変える",
    ending: "語尾を指定",
    delivery: "節の言い方",
    intonation: "節の四つの動き",
  };
  const digits = (n, d = 2) => Number(n.toFixed(d)).toString();
  function elem(tag, cls = "", label) {
    const el = document.createElement(tag);
    el.className = cls;
    if (label != null) el.textContent = String(label);
    return el;
  }
  function button(label, fn, kind = "") {
    const el = elem("button", kind, label);
    el.type = "button";
    el.onclick = () => guard(fn);
    return el;
  }
  function note(x = "") {
    $("error").textContent = x;
  }
  function guard(fn) {
    note();
    try {
      return fn();
    } catch (e) {
      note(e.message);
      return false;
    }
  }
  function save(name, data, mime = "application/json") {
    const a = elem("a");
    a.href = URL.createObjectURL(new Blob([data], { type: mime }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function json(name, data) {
    save(name + ".json", JSON.stringify(data, null, 2));
  }
  const delay = () => +$("delay").value;
  const focus = () => ($("focus").value === "" ? null : +$("focus").value);
  const route = () => $("route").value;
  const mask = () =>
    Array.from("UAP")
      .filter((k) => document.querySelector('#mask input[value="' + k + '"]').checked)
      .join("");
  const api = () => stories.session(model, units, mask());
  const defs = { want: 1, doubt: 0, arousal: 1, valence: 1, contact: 0 };
  const settings = { ...defs };
  let tab = "four",
    text = "できた！",
    steps = [],
    usingExample = false,
    serial = -1;
  let list = [],
    dialog = [],
    clocked = null,
    aka = null,
    active = null,
    playingURL = null,
    timer = 0,
    blind = null,
    trialId = 0,
    votes = [];
  const player = new Audio();
  function stop() {
    cancelAnimationFrame(timer);
    player.pause();
    player.onended = null;
    if (playingURL) {
      URL.revokeObjectURL(playingURL);
      playingURL = null;
    }
    if (active) {
      active.classList.remove("running");
      active = null;
    }
    document.querySelectorAll(".needle").forEach((e) => {
      e.hidden = true;
    });
    $("track").textContent = "";
  }
  function playPCM(data, sync) {
    stop();
    playingURL = URL.createObjectURL(new Blob([data], { type: "audio/wav" }));
    const which = playingURL;
    player.src = which;
    player.onended = stop;
    player.play().catch((e) => {
      if (which === playingURL) {
        stop();
        note("音声を再生できません　" + e.message);
      }
    });
    function tick() {
      if (which !== playingURL) return;
      const pos = sync(Math.floor(player.currentTime * 48000));
      if (pos?.node !== active) {
        if (active) active.classList.remove("running");
        active = pos?.node;
        if (active) active.classList.add("running");
      }
      if (pos?.needle) {
        pos.needle.hidden = false;
        pos.needle.style.left = pos.part * 100 + "%";
      }
      timer = requestAnimationFrame(tick);
    }
    tick();
  }
  function config() {
    const { contact, ...intent } = settings;
    const story = [{ type: "begin", text, ...intent }];
    if (contact) story.push({ type: "orient", strength: contact });
    return story;
  }
  function setupDials() {
    const el = $("dials");
    el.replaceChildren();
    for (const [key, value] of Object.entries(settings)) {
      const l = elem("label", "control"),
        legend = elem("span", "", names[key]),
        out = elem("output", "", digits(value)),
        input = elem("input");
      legend.append(out);
      input.id = "d-" + key;
      input.type = "range";
      input.min = key === "valence" ? -1 : 0;
      input.max = 1;
      input.step = ".05";
      input.value = value;
      input.oninput = () => {
        out.value = digits(+input.value);
      };
      input.onchange = () =>
        guard(() => {
          settings[key] = +input.value;
          resetTurns();
          redraw();
        });
      l.append(legend, input);
      el.append(l);
    }
  }
  function endings() {
    return [...$("tilts").querySelectorAll("select")].flatMap((node) => {
      const group = +node.dataset.group,
        key = node.dataset.axis;
      if (node.value === "") return [];
      return [{ type: key === "slope" ? "ending" : "delivery", group, [key]: Number(node.value) }];
    });
  }
  function phrases(check) {
    const labels = [];
    let prev = -1;
    for (const e of check.events) {
      if (e.group < 0 || prev === e.focusIndex) continue;
      labels[e.group] = (labels[e.group] || "") + check.names[e.focusIndex];
      prev = e.focusIndex;
    }
    $("tilts").replaceChildren(
      ...labels.map((clause, i) => {
        const f = elem("fieldset", "phrase");
        f.append(elem("legend", "", i + 1 + "　" + clause));
        for (const [axis, name] of [
          ["height", "高さ"],
          ["level", "強さ"],
          ["slope", "語尾の傾き"],
        ]) {
          const l = elem("label", "control"),
            select = elem("select");
          select.dataset.axis = axis;
          select.dataset.group = i;
          for (const [n, v] of [
            ["自動", ""],
            ["下げる", -1],
            ["少し下げる", -0.5],
            ["足さない", 0],
            ["少し上げる", 0.5],
            ["上げる", 1],
          ])
            select.add(new Option(n, String(v)));
          select.onchange = () => guard(redraw);
          l.append(elem("span", "", name), select);
          f.append(l);
        }
        return f;
      }),
    );
  }
  function setText(value, where) {
    const check = api().plan({ ...mind.fresh(), text: value });
    const names = check.names;
    const valid = names.map((n, i) => (n !== "っ" ? i : null)).filter((i) => i !== null);
    if (!valid.length) throw Error("読み方を確認してください");
    const near = voice.middle(names);
    const sel = $("focus");
    sel.replaceChildren(new Option("全体", ""));
    for (const i of valid) sel.add(new Option(i + 1 + "　" + names[i], i));
    sel.value = where === null ? "" : String(valid.includes(where) ? where : near);
    phrases(check);
    $("text").value = text = value;
    resetTurns();
  }
  function resetTurns() {
    steps = [...config(), { type: "try" }];
    usingExample = false;
  }
  const moveTab = document.querySelector('nav [data-tab="move"]');
  moveTab.hidden = $("movementNote").hidden = !movements.length;
  for (const [i, src] of movements.entries())
    $("source").add(new Option((src.subset === "train" ? "学習側の節 " : "後半の節 ") + src.group, i));
  $("source").onchange = () => guard(redraw);
  $("moveDemo").onclick = () => guard(() => apply("あのね、できた！"));
  function evaluation() {
    return { explicit: $("separate").checked, intensity: Number($("worth").value) };
  }
  $("resultDemo").onclick = () => guard(() => apply("そうなんや。"));
  for (const id of ["separate", "worth", "pair"]) $(id).onchange = () => guard(redraw);
  function movedEvents() {
    const t = list[2].output.info.transfer;
    return transfer.script(text, t.group, t.source.wide);
  }
  $("moveScript").onclick = () => guard(() => json("intonation", movedEvents()));
  $("moveAct").onclick = () =>
    guard(() => {
      steps = movedEvents();
      usingExample = true;
      $("mask")
        .querySelectorAll("input")
        .forEach((a) => (a.checked = a.value !== "A"));
      switchTab("act");
      $("actor").scrollIntoView({ block: "start" });
    });
  function moved() {
    const src = movements[+$("source").value];
    const events = [{ type: "begin", text, want: 0 }, { type: "probe" }];
    const { before, output } = stories.session(model, units, "").sequence(events).log.at(-1);
    const takes = transfer.transplant(output, src, units);
    const { projected, near, group, lo, hi } = takes[0].info.transfer;
    const reasons = {
      height_range: "高さが範囲外",
      level_range: "強さが範囲外",
      slope_range: "傾きが範囲外",
      bow_range: "膨らみが範囲外",
      falling: "傾きを下げられない",
      needs_rest: "負荷が高すぎて休む",
      level_above_height: "強さを高さから独立して上げられない",
      reduction_range: "強さを高さから離して下げすぎる",
    };
    const phrase = output.events.filter((e) => e.group === group).map((e) => e.focusIndex);
    const label = [...new Set(phrase)].map((i) => output.names[i]).join("");
    $("limits").textContent =
      "最後の節「" +
      label +
      "」の " +
      lo * 10 +
      " 〜 " +
      hi * 10 +
      " ms に移す。" +
      (projected.reasons.length
        ? "自動の式で届かない理由は " + projected.reasons.map((k) => reasons[k]).join("、") + "。"
        : "四つの値は自動の式で表せる範囲。🦍と🎺の指示は重なる。");
    const line = (q) => ["height", "level", "slope", "bow"].map((k) => q[k]);
    $("pointData").replaceChildren(
      elem("p", "small", "節番号は記録と同じ0始まり。録音と学習側の代表曲線との差。単位は半音と dB。"),
      tabulate(
        ["載せる動き", "平均の高さ", "平均の強さ", "傾き", "膨らみ"],
        [
          ["🦍 制約あり", ...line(near)],
          ["🎺 実測から", ...line(src.wide)],
        ],
      ),
      tabulate(
        ["位置", "🎺 高さ", "🐼 高さ", "🎺 強さ", "🐼 強さ"],
        src.knots.map(([h, g], i) => {
          const q = takes[2].info.transfer.applied[i];
          return [i + "/12", q[0], h, q[1], g];
        }),
      ),
    );
    return takes.map((output, i) => ({
      before,
      output,
      events,
      name: transfer.transferLabels[i],
      decision: mind.decision(before),
      desc: [
        "かなから合成した声",
        "四つの値を範囲内に寄せる",
        "高さ・強さ・傾き・膨らみ",
        "13点の残りも移す",
      ][i],
    }));
  }
  function shots() {
    const story = config(),
      first = [...story, ...endings(), { type: "try" }],
      common = [...first, { type: "wait", ms: delay() }],
      probe = { type: "probe" };
    const branches = [
      first,
      [...common, ...endings(), probe],
      [...common, { type: "ask", focus: focus() }, ...endings(), probe],
      [...common, { type: "ack" }, { type: "try" }, ...endings(), probe],
    ];
    const o = branches.map((events, k) => {
      const { before, output } = api().sequence(events).log.at(-1);
      return { name: stories.labels[k], events, before, output, decision: mind.decision(before) };
    });
    o[0].desc = "まだ相手の返事はない";
    o[1].desc = "何も聞こえず、" + delay() + " ms";
    o[2].desc = focus() == null ? "全体をもう一度" : "「" + o[2].output.names[focus()] + "」をもう一度";
    o[3].desc = "本来は黙る。試聴用の声";
    return o;
  }
  function pairs() {
    const data = observe.twins(api(), text, delay());
    return data.map((s, i) => ({
      ...s,
      name: icons[i] + [" 返事がほしい", " 思わず声が出た", " 返事がほしい", " 思わず声が出た"][i],
      desc: i < 2 ? "最初の声" : "振り向いたあとに仮に聞く",
      decision: mind.decision(s.before),
    }));
  }
  function tabulate(labels, rows) {
    const wrap = elem("div", "scroll"),
      table = elem("table"),
      head = elem("thead"),
      tr = elem("tr");
    for (const v of labels) tr.append(elem("th", "", v));
    head.append(tr);
    const body = elem("tbody");
    for (const row of rows) {
      const line = elem("tr");
      for (const v of row) line.append(elem("td", typeof v === "number" ? "num" : "", v));
      body.append(line);
    }
    table.append(head, body);
    wrap.append(table);
    return wrap;
  }
  function meters(s) {
    const grid = elem("div", "grid9");
    for (const k of mind.axes) {
      const x = s[k],
        box = elem("div", "meter" + (x < 0 ? " neg" : "")),
        bar = elem("div", "rail"),
        fill = elem("i");
      fill.style.width = Math.abs(x) * 100 + "%";
      bar.append(fill);
      box.append(elem("span", "", names[k]), elem("output", "", digits(x, 4)), bar);
      box.title = k + " = " + x;
      grid.append(box);
    }
    return grid;
  }
  function entry(t) {
    const { event: e, action: a } = t;
    if (e.type === "intonation") return "第" + (e.group + 1) + "節の四つの動き";
    if (e.type === "delivery")
      return (
        "第" +
        (e.group + 1) +
        "節" +
        (e.height === undefined ? "" : "　高さ " + (e.height ?? "自動")) +
        (e.level === undefined ? "" : "　強さ " + (e.level ?? "自動"))
      );
    if (e.type === "ending") return "第" + (e.group + 1) + "節の傾き " + (e.slope ?? "自動");
    if (e.type === "wait") return e.ms + " ms";
    if (e.type === "try" && a !== "say") return "→ " + status[a];
    return action[a] ?? a;
  }
  function nextReason(s) {
    const q = mind.horizon(s, api().clock);
    if (q.ms === 0) return "今、発話できる";
    if (q.ms !== null) return "このまま静かなら、あと " + q.ms + " ms で発話できる";
    if (q.action === "yield") return "相手の話が終わるまで待つ";
    if (q.action === "hold")
      return s.want ? "自分からの繰り返しは一度まで。聞き返しがあれば言い直せる" : "返事は求めていない";
    return { settled: "受領ずみ。次の用件を待つ", idle: "用件を待つ", cancelled: "用件を取り下げた" }[
      q.action
    ];
  }
  function readTurns() {
    const log = [],
      itinerary = [],
      out = [];
    let s = mind.fresh(),
      sum = 0;
    const processor = api();
    for (const [i, e] of steps.entries()) {
      const b = processor.sequence([e], s).log[0];
      itinerary.push(b);
      s = b.state;
      const { output, ...short } = b;
      log.push({ ...short, next: mind.horizon(b.state, processor.clock) });
      if (output) {
        sum += output.frames.length;
        if (sum > 12000 || out.length >= 24) throw Error("24声か120秒を超えます。最初から試してください");
        out.push({
          events: steps.slice(0, i + 1),
          before: b.before,
          output,
          decision: mind.decision(b.before),
          name:
            icons[out.length % 4] +
            " " +
            (i + 1) +
            "手目　" +
            (e.type === "probe" ? "仮に聞く" : "発話 " + s.turn),
          desc: b.before.text + "　" + entry(log[i - 1] || b) + "のあと",
        });
      }
    }
    dialog = log;
    clocked = timeline.arrange(itinerary);
    const silent = !clocked.track.length,
      long = clocked.samples > 48000 * 180;
    $("realPlay").disabled = $("realSave").disabled = silent || long;
    $("realInfo").textContent = silent
      ? "仮の声を除くと、まだ発話はない。"
      : long
        ? "間を含む再生は3分まで。"
        : "台本の時間 " +
          digits(clocked.logicalMs, 3) +
          " ms。実際の発話 " +
          clocked.track.length +
          " 回と待ち時間だけを再生。相手の声は無音。" +
          (clocked.extraSamples
            ? "音を重ねず前後の余白を守るため、間を計 " + digits(clocked.extraSamples / 48, 4) + " ms 延長。"
            : "");

    const d = mind.decision(s);
    $("next").replaceChildren(
      elem("b", "", "次は　" + status[d] + "　／　発話 " + s.turn + " 回"),
      elem("p", "small", nextReason(s)),
      meters(s),
    );
    $("history").replaceChildren(
      ...log.map((b, i) =>
        elem("span", b.output || b.action === "say" ? "spoken" : "", i + 1 + " " + entry(b)),
      ),
    );
    $("undo").disabled = steps.length <= 1;
    const opts = [
      ["待つ", { type: "wait", ms: delay() }],
      ["言ってみる", { type: "try" }],
      ["こっちを向く", { type: "orient" }],
      ["聞き返された", { type: "ask", focus: focus() }],
      ["自分で気づく", { type: "notice", focus: focus() }],
      [s.busy ? "相手が話し終える" : "相手が話す", { type: s.busy ? "free" : "busy" }],
      ["伝わった", { type: "ack" }],
      ["取りやめ", { type: "cancel" }],
      ["仮に聞く", { type: "probe" }],
      ["用件をもう一度", steps.findLast((e) => e.type === "begin" || e.type === "result") ?? config()[0]],
    ];
    const q = mind.horizon(s, processor.clock);
    if (q.ms > 0 && q.ms !== delay())
      opts.push(["発話できるまで待つ　" + q.ms + " ms", { type: "wait", ms: q.ms }]);
    const actions = opts.map(([label, e]) => {
      const b = button(
        label,
        () => {
          if (steps.length >= 256) throw Error("一度に256手まで");
          steps.push(e);
          try {
            redraw();
          } catch (err) {
            steps.pop();
            redraw();
            throw err;
          }
        },
        e.type === "try" ? "primary" : "",
      );
      b.dataset.event = e.type === "wait" && e.ms !== delay() ? "until" : e.type;
      if (["ask", "notice", "ack", "cancel"].includes(e.type)) {
        try {
          mind.step(s, e, processor.clock);
        } catch {
          b.disabled = true;
        }
      }
      return b;
    });
    $("historyButtons").replaceChildren(...actions);
    return out;
  }
  function layout() {
    if (!list.length) return;
    const maxFrames = Math.max(...list.map((x) => x.output.frames.length));
    let lo = 1e9,
      hi = -1e9,
      down = 0,
      up = -1e9;
    for (const x of list)
      for (const f of x.output.frames)
        if (f) {
          lo = Math.min(lo, f.hz);
          hi = Math.max(hi, f.hz);
          down = Math.min(down, f.row[140]);
          up = Math.max(up, f.row[140]);
        }
    const lower = Math.floor(lo / 25) * 25,
      upper = Math.ceil(hi / 25) * 25;
    const quiet = Math.floor(down / 5) * 5,
      loud = Math.ceil(up / 5) * 5;
    const scale = (lower, upper, y, top, h) => top + h - (h * (y - lower)) / (upper - lower || 1);
    $("legend").textContent =
      "横軸 0 〜 " +
      maxFrames * 10 +
      " ms　高さ " +
      lower +
      " 〜 " +
      upper +
      " Hz　強さ " +
      quiet +
      " 〜 " +
      loud +
      " dB。右の時間は前後の無音と文中の間を除く。図をなぞると10 msごとの指示が見える。";
    for (const item of list) {
      const { canvas, output: o } = item;
      const w = canvas.clientWidth,
        h = canvas.clientHeight,
        dpr = Math.min(3, window.devicePixelRatio || 1);
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      if (!w || !h) continue;
      const ctx = canvas.getContext("2d");
      ctx.scale(dpr, dpr);
      const x = (t) => (w * t) / maxFrames;
      ctx.strokeStyle = "#dce3dc";
      ctx.fillStyle = "#506663";
      ctx.lineWidth = 1;
      const step = [5, 10, 20, 50, 100, 200, 500, 1000, 2000].find((t) => x(t) > 48) || 2000;
      ctx.font = "11px monospace";
      ctx.textAlign = "left";
      for (let i = 0; i < maxFrames; i += step) {
        ctx.fillText(i * 10, x(i) + 2, h - 1);
        ctx.beginPath();
        ctx.moveTo(x(i), h - 14);
        ctx.lineTo(x(i), 22);
        ctx.stroke();
      }
      for (const e of o.events) {
        if (e.group < 0) continue;
        const width = x(e.hi - e.lo);
        if (
          e.focusIndex === item.before.focus &&
          item.before.repair &&
          ["a", "i", "u", "e", "o", "N"].includes(e.spelling)
        ) {
          ctx.fillStyle = "#fce4c5";
          ctx.fillRect(x(e.lo), 2, width, h - 16);
        }
      }
      const groups = new Map();
      for (const e of o.events)
        if (e.group >= 0) {
          const g = groups.get(e.focusIndex) || [e.lo, e.hi];
          g[1] = e.hi;
          groups.set(e.focusIndex, g);
        }
      ctx.font = "bold 14px sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "#142d2b";
      for (const [k, [a, b]] of groups) {
        const value = o.names[k];
        if (x(b - a) > ctx.measureText(value).width + 1) ctx.fillText(value, x((a + b) / 2), 15);
      }
      for (const [route, color, y] of [
        ["hz", "#086854", (f) => scale(lower, upper, f.hz, 21, h - 39)],
        ["db", "#bf4a2b", (f) => scale(quiet, loud, f.row[140], 21, h - 39)],
      ]) {
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = route === "hz" ? 2.7 : 1.8;
        let open = false;
        o.frames.forEach((f, i) => {
          if (!f) {
            open = false;
            return;
          }
          const a = x(i + 0.5),
            b = y(f);
          if (!open) ctx.moveTo(a, b);
          else ctx.lineTo(a, b);
          open = true;
        });
        ctx.stroke();
      }
      canvas.onpointermove = (e) => {
        if (!playingURL) {
          const i = Math.min(
              maxFrames - 1,
              Math.floor(((e.clientX - canvas.getBoundingClientRect().left) * maxFrames) / w),
            ),
            f = o.frames[i];
          $("legend").textContent =
            icons[list.indexOf(item) % 4] +
            "　" +
            i * 10 +
            " ms　" +
            (f
              ? (o.names[o.events.find((v) => v.lo <= i && v.hi > i)?.focusIndex] || "") +
                "　" +
                f.hz +
                " Hz　" +
                f.row[140] +
                " dB　変化量 " +
                f.shift +
                " 半音、" +
                f.db +
                " dB"
              : "無音または範囲外");
        }
      };
      canvas.onpointerleave = () => {
        if (!playingURL) $("legend").textContent = plotLegend;
      };
    }
    const plotLegend = $("legend").textContent;
  }

  function renderAll() {
    if (!list.length) throw Error("まだ音を出していません");
    if (aka) return aka;
    const takes = list.map((x) => voice.synth(x.output, route()));
    const sounds = takes.map((x) => x.samples);
    const gain = stories.volume(sounds);
    aka = { takes, sounds, gain };
    return aka;
  }
  function series(which) {
    const { sounds, gain } = renderAll();
    const chosen = which.map((k) => sounds[k]);
    const s = stories.sequence(chosen, gain);
    let off = 0;
    const spans = which.map((k) => {
      const pos = off;
      off += sounds[k].length + 14400;
      return { k, pos, n: sounds[k].length };
    });
    playPCM(s, (time) => {
      const key = spans.find((x) => time >= x.pos && time < x.pos + x.n);
      for (const f of list) f.needle.hidden = true;
      if (!key) {
        $("track").textContent = "";
        return null;
      }
      const take = list[key.k];
      $("track").textContent = take.name;
      return {
        node: take.node,
        needle: take.needle,
        part: (time - key.pos) / Math.max(...sounds.map((x) => x.length)),
      };
    });
  }
  function timed() {
    // A preview cannot affect the output level of the delivered utterances.
    const sounds = [];
    for (const { take } of clocked.track)
      sounds[take] = aka?.sounds[take] ?? voice.synth(list[take].output, route()).samples;
    return timeline.timeline(clocked, sounds);
  }
  $("realPlay").onclick = () =>
    guard(() => {
      const frames = Math.max(...list.map((q) => q.output.frames.length));
      playPCM(timed().wav, (at) => {
        const t = clocked.track.find((x) => x.offset <= at && at < x.stop);
        for (const x of list) x.needle.hidden = true;
        if (!t) {
          $("track").textContent = "間";
          return null;
        }
        const q = list[t.take];
        $("track").textContent = q.name;
        return { node: q.node, needle: q.needle, part: (at - t.offset) / (frames * 480) };
      });
    });
  $("realSave").onclick = () => guard(() => save("timed-" + route() + ".wav", timed().wav, "audio/wav"));
  function more(i) {
    const el = $("trace");
    el.replaceChildren();
    el.hidden = false;
    const { output: o, before: s, events, name } = list[i],
      m = o.info;
    list.forEach((x, k) => x.node.classList.toggle("chosen", k === i));
    const headline = elem("div", "strip");
    headline.append(
      elem("h2", "", name + " の直前"),
      button("この声を再生", () => series([i]), "primary"),
      button("この声を保存", () => {
        const { sounds, gain } = renderAll();
        save(
          "utterance-" + (i + 1) + "-" + route() + ".wav",
          stories.sequence([sounds[i]], gain),
          "audio/wav",
        );
      }),
    );
    const port = observe.samplePort(s, s.last || undefined);
    const inverse = observe.solvePort(port, !!s.last);
    const inverseDetails = elem("details");
    inverseDetails.append(
      elem("summary", "", "仮の条件を五通り試すと、指示からどこまで戻せる？"),
      elem(
        "p",
        "",
        "同じ直前の状態を複製し、言い方を決める六つの数を読む。声を録音して人の気持ちを推測する機能はない。",
      ),
    );
    inverseDetails.append(
      tabulate(
        ["同じ所からの枝", "高さ", "強さ", "長さ", "傾き", "山", "言い直し"],
        Object.entries(port).map(([k, v]) => [
          {
            now: "変更なし",
            looked: "注目と迷いを最大に",
            calm: "昂りと迷いをゼロに",
            quiet: "直前の台詞を用件なしで",
            call: "直前の台詞を呼びかけで",
          }[k],
          ...Object.values(v).map((x) => digits(x, 5)),
        ]),
      ),
    );
    inverseDetails.append(
      tabulate(
        ["状態", "指示から逆算", "設定した値"],
        mind.axes.map((k) => [names[k], inverse.values[k] ?? "判別できない", s[k]]),
      ),
    );
    const asks = elem("details");
    asks.append(elem("summary", "", "音ごとの長さと発音の変更"));
    asks.append(
      tabulate(
        [
          "かな",
          "読みの音素",
          "使う音",
          "開始 ms",
          "変更前 ms",
          "変更後 ms",
          "前音を弱める量",
          "FS01 輪郭差の最大 dB",
        ],
        o.events.map((e) => [
          e.group < 0 ? "間" : o.names[e.focusIndex],
          e.requested ?? "―",
          e.symbol,
          e.lo * 10,
          (e.baseHi - e.baseLo) * 10,
          (e.hi - e.lo) * 10,
          e.clear ?? 0,
          digits(e.articulationDb ?? 0, 4),
        ]),
      ),
    );
    const requested = m.requested;
    const p = elem(
      "p",
      "panel",
      "自動値　高さの中心 " +
        digits(requested.height, 4) +
        " 半音　語尾と出だしの差の自動値 " +
        digits(requested.slope, 4) +
        " 半音　中央の膨らみ " +
        digits(requested.bow, 4) +
        " 半音　強さ " +
        digits(requested.gain, 4) +
        " dB",
    );
    for (const [g, x] of Object.entries(m.endings))
      p.append(
        elem("div", "", "第" + (Number(g) + 1) + "節は傾きを " + digits(x * units.slope, 4) + " 半音に指定"),
      );
    for (const [g, x] of Object.entries(m.delivery))
      p.append(
        elem(
          "div",
          "",
          "第" +
            (+g + 1) +
            "節の指定" +
            (x.height == null ? "" : "　高さ " + digits(x.height * units.height, 4) + " 半音") +
            (x.level == null ? "" : "　強さ " + digits(x.level * units.level, 4) + " dB"),
        ),
      );
    for (const [g, x] of Object.entries(m.intonation))
      p.append(
        elem(
          "div",
          "",
          "第" +
            (+g + 1) +
            "節の指定　高さ " +
            x.height +
            " 半音　強さ " +
            x.level +
            " dB　傾き " +
            x.slope +
            " 半音　中央の膨らみ " +
            x.bow +
            " 半音",
        ),
      );
    const l = elem("div", "row history");
    l.append(
      ...events.map((e) =>
        elem(
          "span",
          "",
          e.type === "wait" ? e.ms + " ms" : e.type === "try" ? "発声を判断" : (action[e.type] ?? e.type),
        ),
      ),
    );
    const card = elem(
      "p",
      "small",
      "表の値はこの声を出す前。高さと強さの数は譜面に加える予定量で、局所の強調は別。高さと強さを切ると反映しない。保存した記録には10 msごとの指示が残る。",
    );
    if (m.transfer) {
      const t = m.transfer;
      p.textContent =
        "第" +
        (t.group + 1) +
        "節の譜面に「" +
        t.name +
        "」の動きを適用。指示に使った13点は画面上部で比較できる。";
      card.textContent =
        "声を出す直前の状態、長さと音色の指定は四つとも同じ。高さと強さは譜面に対して直接操作する。音に出た変化はそれぞれの合成器に依存する。";
    }
    const buttons = elem("div", "row");
    buttons.append(
      button("この条件から一手ずつ", () => {
        const script = structuredClone(events);
        // Reopen the state immediately before this particular vocalisation.
        script.pop();
        steps = script;
        usingExample = true;
        switchTab("act");
        $("actor").scrollIntoView({ block: "start" });
      }),
      button("記録を閉じる", () => {
        el.hidden = true;

        list.forEach((k) => k.node.classList.remove("chosen"));
      }),
    );
    buttons.firstElementChild.hidden = !!m.transfer;
    el.append(
      headline,
      l,
      elem("p", "small", nextReason(s)),
      meters(s),
      p,
      card,
      asks,
      inverseDetails,
      buttons,
    );
  }
  function show(item, i) {
    const el = elem("div", "take"),
      listen = button("", () => series([i]), "listen");
    const label = elem("span");
    label.append(elem("strong", "", item.name), elem("small", "", item.desc));
    listen.append(elem("span", "ico", "▶"), label);
    const plot = elem("div", "plot"),
      canvas = elem("canvas"),
      needle = elem("div", "needle");
    needle.hidden = true;
    plot.append(canvas, needle);
    const close = elem("div", "end"),
      t = button(
        "内訳を見る",
        () => {
          more(i);
          $("trace").scrollIntoView({ block: "nearest" });
        },
        "inspect",
      );
    t.setAttribute("aria-label", item.name + "の内訳を見る");
    close.append(
      elem("output", "", item.output.info.phoneMs + " ms"),
      elem("span", "info", status[item.decision]),
      t,
    );
    el.append(listen, plot, close);
    Object.assign(item, { node: el, needle, canvas });
    return el;
  }
  function logData() {
    const { takes, gain } = renderAll();
    return {
      modelHash,
      unitsHash,
      units,
      tab,
      route: route(),
      mask: tab === "move" ? "" : mask(),
      gain,
      history: tab === "act" ? dialog : null,
      clocked:
        tab === "act"
          ? {
              ...clocked,
              gain: clocked.track.length
                ? stories.volume(clocked.track.map((t) => takes[t.take].samples))
                : null,
            }
          : null,
      items: list.map((e, i) => ({
        name: e.name,
        events: e.events,
        decision: e.decision,
        before: e.before,
        ready: mind.horizon(e.before, api().clock),
        score: stories.trace(e.output),
        render: takes[i].audit,
        port: observe.samplePort(e.before, e.before.last || undefined),
      })),
    };
  }
  function startBlind() {
    stop();
    const condition = crypto.getRandomValues(new Uint8Array(1))[0] & 7;
    const ids = [
      [1, 1],
      [2, 2],
      [1, 2],
      [2, 1],
      [1, 2],
      [2, 1],
      [1, 2],
      [2, 1],
    ][condition];
    const comparison = $("pair").value;
    const pool = comparison === "retry" ? shots() : stories.outcomes(api(), text, evaluation());
    const selected = (comparison === "retry" ? [1, 2] : comparison === "value" ? [2, 3] : [0, 2]).map(
      (i) => pool[i],
    );
    const labels = selected.map((t) => t.name.split(" ").slice(1).join(" "));
    $("blindInfo").textContent =
      labels.join("と") +
      "の声を比較。順番を伏せ、ときどき同じ条件を二度出す。一組のまま質問を切り替えられる。";
    const audio = selected.map((t) => voice.synth(t.output, route()).samples),
      gain = stories.volume(audio);
    blind = {
      id: ++trialId,
      ids,
      data: ids.map((i) => stories.sequence([audio[i - 1]], gain)),
      gain,
      comparison,
      labels,
      events: ids.map((i) => selected[i - 1].events),
      heard: [false, false],
      seen: false,
    };
    $("answer").textContent = "第 " + trialId + " 組　甲と乙の両方を聴くと記録できる。";
    $("reveal").disabled = true;
    voteButtons();
  }
  function voteButtons() {
    const locked = blind.seen || !blind.heard.every(Boolean);
    $("votes")
      .querySelectorAll("button")
      .forEach((b) => {
        b.disabled = locked;
        b.setAttribute(
          "aria-pressed",
          String(
            votes.some(
              (v) => v.id === trialId && v.criterion === $("criterion").value && v.vote === b.textContent,
            ),
          ),
        );
      });
    $("reveal").disabled = locked;
  }
  function listenBlind(k) {
    const curr = blind,
      node = $(k ? "y" : "x");
    playPCM(curr.data[k], () => ({ node }));
    player.onended = () => {
      stop();
      if (curr === blind) {
        blind.heard[k] = true;
        voteButtons();
      }
    };
  }
  function vote(answer) {
    if (blind.seen || !blind.heard.every(Boolean)) return;
    const { id, ids, events, gain, data } = blind;
    const exact = data[0].length === data[1].length && data[0].every((v, k) => v === data[1][k]);
    const criterion = $("criterion").value;
    votes = votes.filter((v) => v.id !== id || v.criterion !== criterion);
    votes.push({
      id,
      route: route(),
      mask: mask(),
      comparison: blind.comparison,
      labels: blind.labels,
      criterion,
      vote: answer,
      exact,
      ids,
      events,
      gain,
    });
    $("answer").textContent =
      "第 " + id + " 組　「" + criterion + "」を「" + answer + "」で記録。別の質問も選べる。";
    voteButtons();
  }
  function switchTab(name) {
    const old = tab;
    tab = name;
    try {
      redraw();
    } catch (e) {
      tab = old;
      redraw();
      throw e;
    }
  }
  function redraw() {
    stop();
    note();
    aka = null;

    list = [];
    $("trace").hidden = true;
    $("takes").replaceChildren();
    $("experiment").hidden = tab === "blind";
    $("blind").hidden = tab !== "blind";
    $("actor").hidden = tab !== "act";
    $("feeling").hidden = tab === "twins" || (tab === "act" && usingExample);
    const moving = tab === "move";
    const outcome = tab === "outcome" || (tab === "blind" && $("pair").value !== "retry");
    $("results").hidden = !outcome;
    $("magnitude").hidden = !evaluation().explicit;
    $("resultRule").textContent = evaluation().explicit
      ? "驚きは予想と結果のずれ。声の高さと強さを動かす。評価は自分で与えて、節の真ん中の高さを膨らませるか、へこませる。"
      : "予想と結果のずれだけで両方を決める。予想どおりなら、成功と失敗は同じ声になる。";
    $("place").hidden = tab === "twins" || moving || outcome;
    $("moves").hidden = !moving;
    document.querySelector(".tuning").hidden = moving || outcome;
    $("mask").hidden = moving;
    $("delay").closest("label").hidden = moving || outcome;
    $("endings").hidden = tab === "twins" || tab === "act";
    document
      .querySelectorAll("nav button")
      .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === tab)));
    $("ms").textContent = delay() + " ms";
    if (tab === "blind") {
      startBlind();
      return;
    }
    if (tab === "four") {
      list = shots();
      $("explain").textContent =
        "🍎 を言った時点から三つに分岐。🦍 🎺 🐼 はそれぞれ別の続きで、黙る場面の声も試しに鳴らせる。";
    } else if (outcome) {
      list = stories.outcomes(api(), text, evaluation());
      $("explain").textContent = mask().includes("P")
        ? "相手に返事は求めない。🍎と🦍は驚きなし、🎺と🐼は同じ強さで驚いた。長さと音色の指示は全て同じ。"
        : "高さと強さを切っているので、四つの声は同じ。";
    } else if (moving) {
      list = moved();
      $("explain").textContent =
        "最後の節だけで比較。録音で測った高さと強さの動きを移す。心理と長さは全て同じ。";
    } else if (tab === "twins") {
      list = pairs();
      $("explain").textContent =
        "🍎 と 🦍 は動機が違っても同じ第一声。" +
        delay() +
        " ms 後に相手がこっちを向くと、🎺 は「" +
        status[list[2].decision] +
        "」、🐼 は「" +
        status[list[3].decision] +
        "」。両方とも声にした場合を比べる。";
    } else {
      list = readTurns();
      $("explain").textContent = "下は発話と試聴だけを順に並べたもの。間は比較用に300 msでそろえる。";
    }
    const absent = list.length === 0;
    for (const k of ["play", "save", "log"]) $(k).disabled = absent;
    if (absent) {
      $("legend").textContent = "まだ声がない。「言ってみる」で発話を判断する。";
      return;
    }
    const proxy = new Set(list.flatMap((e) => e.output.info.substitutes.map((x) => x.join(" → "))));
    if (proxy.size) note("実例が足りず代理を使用　" + [...proxy].join("、"));
    $("takes").append(...list.map(show));
    layout();
  }
  function apply(t) {
    const old = {
      text,
      focus: focus(),
      steps,
      usingExample,
      directions: [...$("tilts").querySelectorAll("select")].map((n) => n.value),
    };
    try {
      setText(t);
      redraw();
    } catch (e) {
      setText(old.text, old.focus);
      steps = old.steps;
      usingExample = old.usingExample;
      $("tilts")
        .querySelectorAll("select")
        .forEach((n, i) => {
          n.value = old.directions[i];
        });
      redraw();
      throw e;
    }
  }
  $("setup").onsubmit = (e) => {
    e.preventDefault();
    guard(() => apply($("text").value.trim()));
  };
  $("text").oninput = () => {
    const dirty = $("text").value.trim() !== text;
    if (dirty) {
      stop();
      note("入力中。下は「" + text + "」の声。「反映」で変更する。");
    } else note();
  };
  $("delay").oninput = () => {
    $("ms").textContent = delay() + " ms";
  };
  for (const id of ["route", "focus", "delay", "mask"])
    $(id).onchange = () =>
      guard(() => {
        $("text").value = text;
        redraw();
      });
  $("init").onclick = () =>
    guard(() => {
      Object.assign(settings, defs);
      setupDials();
      $("delay").max = Math.max(5000, units.longMs * 2);
      $("delay").value = units.longMs;
      $("route").value = "fs";
      $("mask")
        .querySelectorAll("input")
        .forEach((a) => (a.checked = a.value !== "A"));
      $("source").selectedIndex = 0;
      $("separate").checked = true;
      $("worth").selectedIndex = 0;
      $("pair").selectedIndex = 0;
      setText("できた！");
      redraw();
    });
  $("presets").onclick = () => guard(() => apply(readings[(serial = (serial + 1) % readings.length)]));
  $("play").onclick = () => guard(() => series(list.map((_, i) => i)));
  $("stop").onclick = $("blindStop").onclick = stop;
  $("save").onclick = () =>
    guard(() => {
      const { sounds, gain } = renderAll();
      save("kokoro-" + tab + "-" + route() + ".wav", stories.sequence(sounds, gain), "audio/wav");
    });
  $("log").onclick = () => guard(() => json("kokoro-" + tab + "-" + route(), logData()));
  $("undo").onclick = () =>
    guard(() => {
      if (steps.length > 1) {
        steps.pop();
        redraw();
      }
    });
  $("clear").onclick = () =>
    guard(() => {
      resetTurns();
      redraw();
    });
  $("example").onclick = () =>
    guard(() => {
      setText(example[0].text);
      steps = structuredClone(example);
      usingExample = true;
      redraw();
    });
  $("events").onclick = () => json("events", steps);
  $("x").onclick = () => guard(() => listenBlind(0));
  $("y").onclick = () => guard(() => listenBlind(1));
  $("criterion").onchange = voteButtons;
  $("reveal").onclick = () => {
    const title = (k) => blind.labels[k - 1];
    const [a, b] = blind.ids,
      [x, y] = blind.data;
    blind.seen = true;
    voteButtons();
    $("answer").textContent =
      "甲は「" +
      title(a) +
      "」　乙は「" +
      title(b) +
      "」　" +
      (x.length === y.length && x.every((v, k) => v === y[k]) ? "同じ音声データ" : "異なる音声データ");
  };
  $("again").onclick = () => guard(startBlind);
  $("answers").onclick = () => json("listening", { unitsHash, modelHash, votes });
  $("votes")
    .querySelectorAll("button")
    .forEach((b) => (b.onclick = () => vote(b.textContent)));
  document
    .querySelectorAll("nav button")
    .forEach((b) => (b.onclick = () => guard(() => switchTab(b.dataset.tab))));
  window.addEventListener("resize", () => guard(layout));
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") stop();
  });
  $("scale").textContent =
    "今回の目盛り　高さ " +
    digits(units.height, 3) +
    " 半音、強さ " +
    digits(units.level, 3) +
    " dB、長さの倍率 " +
    digits(Math.exp(units.logLength), 3) +
    "、節の中央値 " +
    units.phraseMs +
    " ms。初期の待ち時間は " +
    units.longMs +
    " ms。";
  guard(() => {
    setupDials();
    $("delay").max = Math.max(5000, units.longMs * 2);
    $("delay").value = units.longMs;
    setText(text);
    redraw();
  });
})();
