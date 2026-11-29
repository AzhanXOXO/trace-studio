"""Finite-automaton construction. All conversion and minimization logic is local."""
from collections import defaultdict, deque
from dataclasses import dataclass

from syntax_tools import EPSILON as EPS


def epsilon_closure(edges, seeds, record=False):
    """Breadth-first expansion; optional waves show how each new state was reached."""
    active = set(seeds)
    frontier = sorted(active)
    waves = []
    while frontier:
        following, links = [], []
        for source in frontier:
            for target in sorted(edges[source].get(EPS, ())):
                if target not in active:
                    active.add(target)
                    following.append(target)
                    if record:
                        links.append((source, target))
        if links:
            waves.append(links)
        frontier = following
    return frozenset(active), waves


class Thompson:
    def __init__(self):
        self.edges = []
        self.steps = []

    def state(self):
        self.edges.append(defaultdict(set))
        return len(self.edges) - 1

    def link(self, source, symbol, target):
        self.edges[source][symbol].add(target)

    def build(self, node):
        kind = node[0]
        if kind == "atom":
            a, b = self.state(), self.state()
            label = node[1]
            self.link(a, label, b)
            rule = "literal" if label != EPS else "epsilon"
        else:
            ls, le, left = self.build(node[1])
            if kind == "star":
                a, b = self.state(), self.state()
                for source, target in [(a, ls), (a, b), (le, ls), (le, b)]:
                    self.link(source, EPS, target)
                label = f"{left}*"
            else:
                rs, re, right = self.build(node[2])
                if kind == "concat":
                    a, b = ls, re
                    self.link(le, EPS, rs)
                    label = left + right
                else:
                    a, b = self.state(), self.state()
                    for source, target in [(a, ls), (a, rs), (le, b), (re, b)]:
                        self.link(source, EPS, target)
                    label = f"({left}+{right})"
            rule = kind
        self.steps.append((rule, label, a, b))
        return a, b, label

    def closure(self, states):
        return epsilon_closure(self.edges, states)[0]

    def move(self, states, symbol):
        return self.closure(t for s in states for t in self.edges[s].get(symbol, ()))


@dataclass
class DFA:
    alphabet: tuple
    rows: list
    finals: set
    members: list  # NFA subsets for D states, DFA blocks for M states. Start is index 0.


def determinize(nfa, start, end, state_limit=None):
    sigma = tuple(sorted({c for row in nfa.edges for c in row if c != EPS}))
    initial = nfa.closure([start])
    subsets, indices, rows = [initial], {initial: 0}, []
    # The growing list is a BFS queue. The empty subset becomes a real sink if reached.
    for subset in subsets:
        row = {}
        for symbol in sigma:
            target = nfa.move(subset, symbol)
            if target not in indices:
                if state_limit is not None and len(subsets) >= state_limit:
                    raise ValueError(f"Diagram exceeds {state_limit} reachable DFA states. Try a shorter expression.")
                indices[target] = len(subsets)
                subsets.append(target)
            row[symbol] = indices[target]
        rows.append(row)
    return DFA(sigma, rows, {i for i, s in enumerate(subsets) if end in s}, subsets)


def minimize(dfa):
    """Hopcroft partition refinement with reverse edges and smaller-half worklist."""
    states = set(range(len(dfa.rows)))
    groups = [set(g) for g in (dfa.finals, states - dfa.finals) if g]
    owner = {s: i for i, group in enumerate(groups) for s in group}
    reverse = {c: defaultdict(set) for c in dfa.alphabet}
    for source, row in enumerate(dfa.rows):
        for symbol, target in row.items():
            reverse[symbol][target].add(source)
    smallest = min(range(len(groups)), key=lambda i: len(groups[i]))
    work = deque([smallest])
    pending = {smallest}
    splits = []
    while work:
        block = work.popleft()
        pending.remove(block)
        splitter = groups[block].copy()  # Preserve the splitter across all symbols.
        for c in dfa.alphabet:
            hits = defaultdict(set)
            for target in splitter:
                for source in reverse[c].get(target, ()):
                    hits[owner[source]].add(source)
            for i, part in sorted(hits.items()):
                if len(part) == len(groups[i]):
                    continue
                groups[i].difference_update(part)
                j = len(groups)
                groups.append(part)
                for state in part:
                    owner[state] = j
                splits.append((c, sorted(groups[i]), sorted(part)))
                new = j if i in pending or len(part) <= len(groups[i]) else i
                if new not in pending:
                    work.append(new)
                    pending.add(new)
    # Canonical numbering: the block containing D0 comes first.
    blocks = sorted(groups, key=min)
    index = {s: i for i, block in enumerate(blocks) for s in block}
    rows = [{c: index[t] for c, t in dfa.rows[min(block)].items()} for block in blocks]
    finals = {i for i, block in enumerate(blocks) if block & dfa.finals}
    return DFA(dfa.alphabet, rows, finals, blocks), splits
