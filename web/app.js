// Python supplies all transition data and verdicts. The browser presents and plays them.
import { StateGraph } from "./graph.js";
import { pythonFetch } from "./python_api.js";
// start.py serves on localhost; anywhere else (GitHub Pages) Python runs in the browser.
const LOCAL_SERVER = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const $ = (id) => document.getElementById(id);
const buttons = (selector) => Array.from(document.querySelectorAll(selector));
const graph = new StateGraph($("viewport"), $("svgHost"), $("graphStatus"));
const titles = { nfa: "ε-NFA", dfa: "DFA", min: "Minimized DFA" };
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let project = null,
  run = null,
  assigned = "",
  machineKey = "min",
  view = "diagram";
let section = "sim",
  stage = "lexer",
  cursor = 0,
  fraction = 0,
  started = false;
let playing = false,
  animation = 0,
  previousTime = null;
let buildTicket = 0,
  runTicket = 0;

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function table(headers, rows) {
  const node = el("table"),
    head = node.createTHead().insertRow(),
    body = node.createTBody();
  for (const header of headers) {
    const th = el("th", header);
    th.scope = "col";
    head.append(th);
  }
  for (const cells of rows) {
    const row = body.insertRow();
    cells.forEach((value) => row.append(el("td", value)));
  }
  return node;
}
function dataTable(headers, rows) {
  const box = el("div", undefined, "table-scroll");
  box.tabIndex = 0;
  box.append(table(headers, rows));
  return box;
}
async function request(url, payload) {
  const options = payload
    ? {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    : {};
  const response = LOCAL_SERVER ? await fetch(url, options) : await pythonFetch(url, options);
  const result = await response.json();
  if (!response.ok)
    throw Object.assign(new Error(result.error || "Request failed."), {
      position: result.position,
    });
  return result;
}
const machine = () => project.machines[machineKey];
const trace = () => run?.traces[machineKey];
const names = (values, prefix) => (values.length ? values.map((x) => prefix + x).join(", ") : "∅");
function pressed(selector, key, value) {
  buttons(selector).forEach((b) =>
    b.setAttribute("aria-pressed", String(b.dataset[key] === value)),
  );
}

function setVerdict(name, detail, style = "") {
  $("verdict").className = "verdict" + (style ? " " + style : "");
  $("verdictName").textContent = name;
  $("verdictDetail").textContent = detail;
}
function displayVerdict() {
  if (!run || !started) {
    setVerdict(
      "Ready",
      project ? "Run a string to see its result." : "Build an expression to test a string.",
    );
    return;
  }
  const result = trace();
  setVerdict(
    result.accepted ? "Accepted" : "Rejected",
    result.reason,
    result.accepted ? "good" : "bad",
  );
}

function transitionTable() {
  const m = machine(),
    cols = [...project.alphabet];
  if (machineKey === "nfa") cols.push("ε");
  const rows = m.rows.map((row, i) => [
    (i === m.start ? "→ " : "") + (m.finals.includes(i) ? "◎ " : "") + m.prefix + i,
    ...cols.map((c) => names(row[c] || [], m.prefix)),
  ]);
  $("tableHost").replaceChildren(table(["State", ...cols], rows));
}
function markTable(states, origins, symbol) {
  const rows = $("tableHost").querySelectorAll("tbody tr");
  const active = new Set(states),
    past = new Set(origins);
  const column = project ? project.alphabet.indexOf(symbol) + 1 : 0;
  rows.forEach((row, i) => {
    row.classList.toggle("on", active.has(i));
    [...row.cells].forEach((cell, j) =>
      cell.classList.toggle("traversed", j > 0 && j === column && past.has(i)),
    );
  });
}
function makeTape() {
  const word = Array.from($("word").value);
  const cells = (word.length ? word : ["ε"]).map((symbol, i) => {
    const b = el("button", symbol, "cell");
    b.type = "button";
    b.disabled = !run;
    b.title = word.length ? "Jump to step " + (i + 1) : "Initial state";
    b.setAttribute(
      "aria-label",
      word.length ? "Step " + (i + 1) + ", symbol " + symbol : "Empty input",
    );
    b.onclick = () => {
      started = true;
      seek(word.length ? i + 1 : 0);
      displayVerdict();
    };
    // An invalid symbol stops the machine early. Later symbols are never consumed.
    if (run && i + 1 >= trace().frames.length && word.length) b.disabled = true;
    return b;
  });
  $("tape").replaceChildren(...cells);
}
function makeLog() {
  if (!run) {
    $("logBody").replaceChildren();
    $("logCount").textContent = "";
    return;
  }
  const m = machine(),
    result = trace();
  const rows = result.frames.map((frame, i) => [
    i,
    i ? frame.symbol : "start",
    i ? names(result.frames[i - 1].states, m.prefix) : "—",
    names(frame.states, m.prefix),
  ]);
  $("logBody").replaceChildren(table(["Step", "Input", "Before", "After ε-closure / move"], rows));
  $("logCount").textContent = rows.length - 1 + " input steps";
}
function controls() {
  const frames = trace()?.frames || [],
    last = frames.length - 1;
  $("previous").disabled = !run || (cursor === 0 && fraction === 0);
  $("next").disabled = !run || cursor >= last;
  $("play").disabled = !run || last === 0;
  const label = playing ? "Pause trace" : cursor === last ? "Replay trace" : "Play trace";
  $("play").setAttribute("aria-label", label);
  $("play").title = label;
  $("playPath").setAttribute("d", playing ? "M6 4h2v12H6zM12 4h2v12h-2z" : "M6 3l10 7-10 7z");
}
function updateMarkers(index) {
  const cells = $("tape").children;
  [...cells].forEach((b, i) => {
    b.classList.toggle("visited", i < index - 1);
    b.classList.toggle("current", i === index - 1);
  });
  const current = cells[index - 1];
  if (current) {
    const list = $("tape");
    const delta = current.getBoundingClientRect().right - list.getBoundingClientRect().right;
    const left = current.getBoundingClientRect().left - list.getBoundingClientRect().left;
    if (delta > 0) list.scrollLeft += delta + 8;
    if (left < 0) list.scrollLeft += left - 8;
  }
}
function updateFrame() {
  const m = project && machine(),
    frames = trace()?.frames;
  if (!frames) {
    graph.paint(m ? [m.start] : []);
    markTable(m ? [m.start] : [], [], null);
    $("stepCounter").textContent = "0 / 0";
    $("stepSummary").textContent = "Run a string to build its trace.";
    controls();
    return;
  }
  const frame = frames[cursor],
    before = cursor ? frames[cursor - 1].states : [];
  graph.paint(frame.states, frame.moves);
  markTable(frame.states, before, frame.symbol);
  updateMarkers(cursor);
  $("stepCounter").textContent = cursor + " / " + (frames.length - 1);
  const invalid = cursor > 0 && !project.alphabet.includes(frame.symbol);
  $("stepSummary").textContent = invalid
    ? trace().reason
    : !cursor
      ? (machineKey === "nfa" ? "Start ε-closure" : "Start state") +
        " → " +
        names(frame.states, m.prefix)
      : names(before, m.prefix) + "  —" + frame.symbol + "→  " + names(frame.states, m.prefix);
  $("logBody")
    .querySelectorAll("tbody tr")
    .forEach((row, i) => row.classList.toggle("on", i === cursor));
  controls();
}
function pause() {
  playing = false;
  cancelAnimationFrame(animation);
  previousTime = null;
  controls();
}
function seek(index) {
  pause();
  fraction = 0;
  const last = trace().frames.length - 1;
  cursor = Math.max(0, Math.min(index, last));
  updateFrame();
}
function animate(time) {
  if (!playing || !run) return;
  const frames = trace().frames;
  const elapsed = previousTime === null ? 0 : Math.min(90, time - previousTime);
  previousTime = time;
  const next = frames[cursor + 1];
  const duration = (machineKey === "nfa" ? 1450 : 950) / Number($("rate").value);
  if (fraction === 0) {
    updateMarkers(cursor + 1);
    markTable(frames[cursor].states, frames[cursor].states, next.symbol);
  }
  fraction += elapsed / duration;
  if (fraction >= 1) {
    cursor++;
    fraction = 0;
    updateFrame();
    if (cursor === frames.length - 1) {
      pause();
      return;
    }
  } else if (view === "diagram" && !reducedMotion.matches) graph.moveDots(next, fraction);
  animation = requestAnimationFrame(animate);
}
function play() {
  if (playing) {
    pause();
    return;
  }
  if (!run || trace().frames.length < 2) return;
  if (cursor === trace().frames.length - 1) seek(0);
  started = true;
  displayVerdict();
  playing = true;
  previousTime = null;
  controls();
  animation = requestAnimationFrame(animate);
}

function renderMachine() {
  if (!project) return;
  const m = machine();
  pressed("[data-machine]", "machine", machineKey);
  $("machineTitle").textContent = titles[machineKey];
  transitionTable();
  makeLog();
  makeTape();
  updateFrame();
  displayVerdict();
  graph.render(m).then((ok) => {
    if (ok && project && machine() === m) updateFrame();
  });
}
function examples() {
  const a = project.alphabet;
  const own = project.expression.replace(/\s/g, "") === assigned.replace(/\s/g, "");
  const options = own ? ["kkghh", "kg", ""] : Array.from(new Set([a[0] || "", a.join(""), ""]));
  $("samples").replaceChildren(
    ...options.map((word) => {
      const b = el("button", word || "ε");
      b.type = "button";
      b.title = "Test " + (word || "the empty string");
      b.onclick = () => {
        $("word").value = word;
        loadTrace(true);
      };
      return b;
    }),
  );
}
async function loadTrace(test) {
  if (!project) return;
  const ticket = ++runTicket,
    current = project,
    word = $("word").value;
  pause();
  cursor = 0;
  fraction = 0;
  run = null;
  started = false;
  makeTape();
  makeLog();
  updateFrame();
  displayVerdict();
  try {
    const result = await request("/api/trace", { expression: current.expression, word });
    if (ticket !== runTicket || project !== current || $("word").value !== word) return;
    run = result;
    started = test;
    makeTape();
    makeLog();
    updateFrame();
    displayVerdict();
    if (test && trace().frames.length > 1 && !reducedMotion.matches) play();
    else if (test && reducedMotion.matches) seek(trace().frames.length - 1);
  } catch (error) {
    if (ticket === runTicket) setVerdict("Test error", error.message, "bad");
  }
}
function resetProject() {
  ++runTicket;
  pause();
  project = null;
  run = null;
  cursor = 0;
  fraction = 0;
  started = false;
  graph.clear("Build an expression to draw the machine.");
  for (const id of ["tableHost", "samples", "bookBody", "alphabet"]) $(id).replaceChildren();
  buttons("[data-machine] b").forEach((b) => (b.textContent = "–"));
  $("runButton").disabled = true;
  makeTape();
  makeLog();
  updateFrame();
  displayVerdict();
}
async function build(initial = false) {
  const ticket = ++buildTicket;
  resetProject();
  $("buildError").hidden = true;
  $("buildButton").disabled = true;
  try {
    const data = initial
      ? await request("/api/assigned")
      : await request("/api/build", { expression: $("expression").value });
    if (ticket !== buildTicket) return;
    project = data;
    if (initial) {
      assigned = data.expression;
      $("expression").value = assigned;
    }
    $("alphabet").replaceChildren(
      document.createTextNode("Σ "),
      ...data.alphabet.map((c) => el("b", c)),
    );
    if (!data.alphabet.length) $("alphabet").append(el("b", "∅"));
    buttons("[data-machine]").forEach(
      (b) => (b.querySelector("b").textContent = data.machines[b.dataset.machine].rows.length),
    );
    $("runButton").disabled = false;
    examples();
    renderMachine();
    renderBook();
    await loadTrace(false);
  } catch (error) {
    if (ticket !== buildTicket) return;
    $("buildError").textContent = error.message;
    $("buildError").hidden = false;
    if (error.position) {
      $("expression").focus();
      $("expression").setSelectionRange(error.position - 1, error.position);
    }
  } finally {
    if (ticket === buildTicket) $("buildButton").disabled = false;
  }
}
function renderBook() {
  if (!project) return;
  const box = $("bookBody"),
    m = project.machines;
  pressed("[data-stage]", "stage", stage);
  box.replaceChildren();
  function heading(title, text) {
    box.append(el("h2", title), el("p", text, "intro-text"));
  }
  if (stage === "lexer") {
    heading(
      "Lexer & parser",
      "Each row is one lexeme in the source. Positions count from 1, including spaces. The parser groups symbols using star, concatenation, then union.",
    );
    box.append(
      el("h3", "Parsed expression in postfix"),
      el("p", project.postfix.join("  "), "postfix"),
      el("p", "The middle dot (·) represents implicit concatenation.", "intro-text"),
      dataTable(
        ["Position", "Lexeme", "Token type"],
        project.tokens.map((t) => [t.position, t.lexeme, t.kind]),
      ),
    );
  } else if (stage === "nfa") {
    heading(
      "Thompson fragments",
      "Read the rows in build order. Concatenation joins exits to entries by ε. Union and star add new entry and exit states.",
    );
    box.append(
      dataTable(
        ["Step", "Rule", "Fragment", "Entry", "Exit"],
        project.fragments.map(([r, s, a, b], i) => [i + 1, r, s, "q" + a, "q" + b]),
      ),
    );
  } else if (stage === "dfa") {
    heading(
      "Subset construction",
      "Each D state contains every NFA state reachable after a common input prefix. A subset accepts when it includes the NFA exit.",
    );
    box.append(
      dataTable(
        ["DFA state", "ε-closed NFA subset", "Role"],
        m.dfa.members.map((group, i) => ["D" + i, names(group, "q"), role(m.dfa, i)]),
      ),
    );
  } else {
    heading(
      "Hopcroft refinement",
      "Each M state represents one final equivalence class. States in a class accept exactly the same continuations.",
    );
    box.append(
      dataTable(
        ["Minimized state", "Original DFA states", "Role"],
        m.min.members.map((group, i) => ["M" + i, names(group, "D"), role(m.min, i)]),
      ),
    );
    box.append(el("h3", "Refinement history"));
    const states = m.dfa.rows.map((_, i) => i);
    box.append(
      el(
        "p",
        "Initial blocks: final {" +
          names(m.dfa.finals, "D") +
          "}; non-final {" +
          names(
            states.filter((i) => !m.dfa.finals.includes(i)),
            "D",
          ) +
          "}.",
        "intro-text",
      ),
    );
    if (project.splits.length)
      box.append(
        dataTable(
          ["Symbol", "One block after split", "Other block"],
          project.splits.map(([c, a, b]) => [c, names(a, "D"), names(b, "D")]),
        ),
      );
    else box.append(el("p", "The initial nonempty blocks are already stable.", "intro-text"));
  }
}
function role(model, i) {
  const roles = [];
  if (i === model.start) roles.push("start");
  if (model.finals.includes(i)) roles.push("final");
  return roles.join(" + ") || "non-final";
}
function switchSection(to) {
  pause();
  section = to;
  const sim = section === "sim";
  $("simulator").hidden = !sim;
  $("construction").hidden = sim;
  $("navSim").classList.toggle("active", sim);
  $("navBuild").classList.toggle("active", !sim);
  $("navSim").setAttribute("aria-pressed", String(sim));
  $("navBuild").setAttribute("aria-pressed", String(!sim));
  $("pageTitle").textContent = sim ? "Automaton simulator" : "Automaton construction";
  if (sim) graph.resize();
  else renderBook();
}
$("compiler").onsubmit = (e) => {
  e.preventDefault();
  build();
};
$("expression").oninput = () => {
  ++buildTicket;
  resetProject();
  $("buildError").hidden = true;
  $("buildButton").disabled = false;
};
$("tester").onsubmit = (e) => {
  e.preventDefault();
  loadTrace(true);
};
$("word").oninput = () => {
  ++runTicket;
  pause();
  run = null;
  cursor = 0;
  fraction = 0;
  started = false;
  makeTape();
  makeLog();
  updateFrame();
  displayVerdict();
};
buttons("[data-machine]").forEach(
  (button) =>
    (button.onclick = () => {
      if (!project || machineKey === button.dataset.machine) return;
      pause();
      fraction = 0;
      machineKey = button.dataset.machine;
      renderMachine();
    }),
);
buttons("[data-view]").forEach(
  (button) =>
    (button.onclick = () => {
      view = button.dataset.view;
      pressed("[data-view]", "view", view);
      $("graphPane").hidden = view !== "diagram";
      $("tablePane").hidden = view !== "table";
      graph.resize();
    }),
);
buttons("[data-stage]").forEach(
  (button) =>
    (button.onclick = () => {
      stage = button.dataset.stage;
      renderBook();
    }),
);
$("navSim").onclick = () => switchSection("sim");
$("navBuild").onclick = () => switchSection("construction");
$("zoomOut").onclick = () => graph.magnify(1 / 1.45);
$("zoomFit").onclick = () => graph.magnify(0);
$("zoomIn").onclick = () => graph.magnify(1.45);
$("previous").onclick = () => {
  if (run) {
    started = true;
    seek(fraction > 0 ? cursor : cursor - 1);
    displayVerdict();
  }
};
$("next").onclick = () => {
  if (run) {
    started = true;
    seek(cursor + 1);
    displayVerdict();
  }
};
$("play").onclick = play;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pause();
});
build(true);
