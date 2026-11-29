"""Reproduce language-equivalence, minimality and parser checks with python verify.py."""
from collections import deque
from itertools import product
import re

from machines import epsilon_closure
from syntax_tools import ExpressionError, Parser, postfix, tokenize
from workbench import ASSIGNED, compile_project, run_word


def specification(state, symbol):
    """Independent five-case interpretation of the printed expression."""
    if state == "dead":
        return "dead"
    if state == "tail":
        return "tail" if symbol == "h" else "dead"
    if symbol == "h":
        return "tail"
    if symbol == "g":
        return "zero" if state == "two+" else "dead"
    return "one" if state == "zero" else "two+"


def follow(model, word, state=0):
    for symbol in word:
        state = model["rows"][state][symbol][0]
    return state


def check():
    book = compile_project(ASSIGNED)
    n, d, m = (book["machines"][key] for key in ("nfa","dfa","min"))
    alphabet = book["alphabet"]
    assert [len(z["rows"]) for z in (n,d,m)] == [38,10,5]
    # Walk all reachable combinations. No disagreement is possible at any length
    # unless some reachable combination has different final-state flags.
    start = (epsilon_closure(n["rows"], [n["start"]])[0], 0, 0, "zero")
    queue, seen = deque([start]), {start}
    while queue:
        group, ds, ms, ref = queue.popleft()
        assert bool(group.intersection(n["finals"])) == (ds in d["finals"]) == (ms in m["finals"]) == (ref != "dead")
        for char in alphabet:
            dest = [t for s in group for t in n["rows"][s].get(char,[])]
            closure = epsilon_closure(n["rows"],dest)[0]
            next_tuple = (closure,d["rows"][ds][char][0],m["rows"][ms][char][0],specification(ref,char))
            if next_tuple not in seen:
                seen.add(next_tuple)
                queue.append(next_tuple)
    assert len(seen) == 10
    # A second oracle uses Python re only in the tests, never in the converter.
    pattern = re.compile(r"(?:(?:k|kkg|kk)*h*|kh*|kkh)")
    count = 0
    for length in range(10):
        for chars in product(alphabet,repeat=length):
            word = "".join(chars)
            assert bool(pattern.fullmatch(word)) == (follow(m,word) in m["finals"]) == (follow(d,word) in d["finals"])
            count += 1
    signatures = {tuple(follow(m,w,s) in m["finals"] for w in ("","k","g","kg"))
                  for s in range(len(m["rows"]))}
    assert len(signatures) == 5
    for word in ("", "k", "kk", "kkg", "h", "kkghh", "kg", "g", "hkk", "kkgg", "K", " ", "kkx", "ggg"):
        traces=run_word(book,word)["traces"]
        assert all(t["accepted"] == bool(pattern.fullmatch(word)) for t in traces.values())
        for key, trace in traces.items():
            model=book["machines"][key]
            for frame in trace["frames"][1:]:
                for a,b in frame["moves"]:
                    assert b in model["rows"][a][frame["symbol"]]
                for wave in frame["waves"]:
                    for a,b in wave:
                        assert b in model["rows"][a]["ε"]
    tokens=tokenize(" k + g ")
    assert [t.position for t in tokens]==[2,4,6,8]
    assert postfix(Parser(tokenize("a + bc*")).parse())==["a","b","c","*","·","+"]
    for bad,pos in [("",1),("(k+h",5),("k++h",3),("k**",3),("()",2),("g)",2),("$",1)]:
        try:
            compile_project(bad)
        except ExpressionError as exc:
            assert exc.position == pos
        else:
            raise AssertionError(f"Should reject {bad!r}")
    for expression,oracle in [("ε",""),("a+a","a"),("(a+b)*abb","(a|b)*abb"),
                              ("(a+b)*","(a|b)*"),("(ε+a)b*","(|a)b*")]:
        model=compile_project(expression)
        for length in range(6):
            for chars in product("ab",repeat=length):
                word="".join(chars)
                assert all(v["accepted"]==bool(re.fullmatch(oracle,word))
                           for v in run_word(model,word)["traces"].values())
    print(f"PASS: {count:,} words of lengths 0 through 9. All {len(seen)} reachable product states agree.")
    print("PASS: all five minimal states are distinguishable. Parser, trace and custom-expression checks passed.")


if __name__ == "__main__":
    check()
