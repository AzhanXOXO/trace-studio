"""Lexer and recursive-descent parser for the regular expressions used in class."""
from dataclasses import dataclass

EPSILON = "ε"
OPERATORS = {"(": "OPEN", ")": "CLOSE", "+": "UNION", "*": "STAR", EPSILON: "EPSILON"}


class ExpressionError(ValueError):
    def __init__(self, message, position):
        self.position = position
        super().__init__(f"{message} (position {position}).")


@dataclass(frozen=True)
class Token:
    kind: str
    lexeme: str
    position: int  # One-based source position, including skipped spaces.


def tokenize(source):
    """Only real lexemes get source positions. Concatenation is implicit."""
    tokens = []
    for position, char in enumerate(source, 1):
        if char.isspace():
            continue
        if char in OPERATORS:
            kind = OPERATORS[char]
        elif char.isascii() and char.isalnum():
            kind = "LITERAL"
        else:
            raise ExpressionError(f"Unsupported symbol {char!r}", position)
        tokens.append(Token(kind, char, position))
    return tokens + [Token("END", "", len(source) + 1)]


class Parser:
    """Grammar: union of sequences of repeated atoms. Each method returns a tree."""
    def __init__(self, tokens):
        self.tokens = tokens
        self.i = 0

    @property
    def current(self):
        return self.tokens[self.i]

    def take(self, kind):
        if self.current.kind == kind:
            self.i += 1
            return True
        return False

    def parse(self):
        tree = self.union()
        if self.current.kind != "END":
            raise ExpressionError("Unexpected closing parenthesis", self.current.position)
        return tree

    def union(self):
        tree = self.sequence()
        while self.take("UNION"):
            tree = ("union", tree, self.sequence())
        return tree

    def sequence(self):
        tree = self.repetition()
        while self.current.kind in ("LITERAL", "EPSILON", "OPEN"):
            tree = ("concat", tree, self.repetition())
        return tree

    def repetition(self):
        token = self.current
        if self.take("OPEN"):
            tree = self.union()
            if not self.take("CLOSE"):
                raise ExpressionError(f"Missing ')' for '(' at position {token.position}",
                                      self.current.position)
        elif token.kind in ("LITERAL", "EPSILON"):
            self.i += 1
            tree = ("atom", token.lexeme)
        else:
            raise ExpressionError("Expected a letter, digit, ε or '('", token.position)
        if self.take("STAR"):
            tree = ("star", tree)
            if self.current.kind == "STAR":
                raise ExpressionError("Repeated '*'", self.current.position)
        return tree


def postfix(tree):
    """Postorder traversal makes implicit concatenation visible as a middle dot."""
    kind = tree[0]
    if kind == "atom":
        return [tree[1]]
    if kind == "star":
        return postfix(tree[1]) + ["*"]
    return postfix(tree[1]) + postfix(tree[2]) + ["+" if kind == "union" else "·"]
