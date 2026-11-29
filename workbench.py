"""Build the data shared by the diagram, transition table, compiler view and player."""
from collections import defaultdict
from dataclasses import asdict
from functools import lru_cache

from machines import Thompson, determinize, minimize, epsilon_closure
from syntax_tools import EPSILON, Parser, postfix, tokenize

ASSIGNED = "(k + kkg + kk)*h* + kh* + kkh"
MAX_EXPRESSION = 180
MAX_DFA_STATES = 256
MAX_WORD = 160


def graph_source(model):
    """Generate one DOT edge per ordered state pair; IDs match Python trace events."""
    prefix = model["prefix"]
    lines = [
        'digraph automaton {',
        'graph [rankdir=LR, bgcolor="transparent", pad=.20, nodesep=.44, ranksep=.66, outputorder=edgesfirst];',
        'node [fontname="Arial", fontsize=13, shape=circle, style=filled, width=.55, '
        'color="#8a9caa", fillcolor="#edf3f6", fontcolor="#192936", penwidth=1.45];',
        'edge [fontname="Arial", fontsize=12, color="#94a9b9", fontcolor="#d3e3ed", '
        'arrowsize=.70, penwidth=1.35];',
        'entry [shape=point, width=.065, label="", color="#72e4b1", fillcolor="#72e4b1"];',
        f'entry -> s{model["start"]} [color="#72e4b1"];',
    ]
    for source, row in enumerate(model["rows"]):
        rings = 2 if source in model["finals"] else 1
        fill = "#8de8bb" if source == model["start"] else "#edf3f6"
        lines.append(f's{source} [id="state_{source}", label="{prefix}{source}", '
                     f'peripheries={rings}, fillcolor="{fill}"];')
        symbols = defaultdict(list)
        for char, targets in sorted(row.items()):
            for target in targets:
                symbols[target].append(char)
        for target, chars in sorted(symbols.items()):
            label = ", ".join(chars)
            lines.append(f's{source} -> s{target} [id="edge_{source}_{target}", label="{label}"];')
    return "\n".join(lines + ["}"])


def make_model(prefix, start, finals, rows, members=()):
    model = {"prefix": prefix, "start": start, "finals": sorted(finals),
             "rows": rows, "members": [sorted(block) for block in members]}
    model["dot"] = graph_source(model)
    return model


@lru_cache(maxsize=8)
def compile_project(source):
    if len(source) > MAX_EXPRESSION:
        raise ValueError(f"Use at most {MAX_EXPRESSION} characters in an expression.")
    tokens = tokenize(source)
    tree = Parser(tokens).parse()
    nfa = Thompson()
    start, end, _ = nfa.build(tree)
    dfa = determinize(nfa, start, end, MAX_DFA_STATES)
    minimal, splits = minimize(dfa)

    nfa_rows = [{c: sorted(targets) for c, targets in row.items()} for row in nfa.edges]
    models = {"nfa": make_model("q", start, {end}, nfa_rows)}
    for key, prefix, machine in [("dfa", "D", dfa), ("min", "M", minimal)]:
        rows = [{c: [target] for c, target in row.items()} for row in machine.rows]
        models[key] = make_model(prefix, 0, machine.finals, rows, machine.members)
    return {
        "expression": source, "alphabet": list(dfa.alphabet), "machines": models,
        "tokens": [asdict(t) for t in tokens if t.kind != "END"], "postfix": postfix(tree),
        "fragments": nfa.steps, "splits": splits,
    }


def trace_machine(model, word, alphabet):
    """One frame per input symbol plus the initial closure at index zero."""
    rows = model["rows"]
    is_nfa = model["prefix"] == "q"
    active, waves = epsilon_closure(rows, [model["start"]], record=is_nfa)
    frames = [{"symbol": None, "states": sorted(active), "moves": [], "waves": waves}]
    for position, symbol in enumerate(word, 1):
        if symbol not in alphabet:
            frames.append({"symbol": symbol, "states": [], "moves": [], "waves": []})
            return {"frames": frames, "accepted": False,
                    "reason": f"Symbol {symbol!r} at position {position} is outside the alphabet."}
        moves = [(s, t) for s in sorted(active) for t in rows[s].get(symbol, ())]
        targets = [t for _, t in moves]
        if is_nfa:
            active, waves = epsilon_closure(rows, targets, record=True)
        else:
            active, waves = frozenset(targets), []
        frames.append({"symbol": symbol, "states": sorted(active), "moves": moves, "waves": waves})
    reached_final = bool(active.intersection(model["finals"]))
    if reached_final:
        reason = "The complete input ends in an accepting state."
    elif active:
        reason = "The complete input ends in a non-final state."
    else:
        reason = "No NFA state remains reachable."
    return {"frames": frames, "accepted": reached_final, "reason": reason}


def run_word(compiled, word):
    if len(word) > MAX_WORD:
        raise ValueError(f"Use at most {MAX_WORD} symbols per test.")
    return {"word": word, "traces": {key: trace_machine(model, word, compiled["alphabet"])
                                     for key, model in compiled["machines"].items()}}
