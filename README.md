# Trace Studio

An offline automata visualizer built by Azhan Masood for Theory of Automata at Riphah International University. Enter a regular expression to construct its ε-NFA, DFA and minimal DFA, then follow a test string through the diagram one symbol at a time.

## Run locally

Install Python 3.8 or newer. On Windows, double-click **Start_Windows.bat**. On macOS or Linux, run `python3 start.py`. The launcher opens the simulator in your browser. All fonts and rendering assets are bundled.

## Try Project 13

The assigned expression is `(k + kkg + kk)*h* + kh* + kkh`. Run `kkghh` to see an accepted word, then try `kg` to see the rejecting sink. Open **Construction** to inspect tokens, Thompson fragments, reachable subsets and the states merged by Hopcroft’s algorithm.

## Explore the implementation

| File | Purpose |
| --- | --- |
| syntax_tools.py | Lexing, parsing and postfix notation |
| machines.py | Thompson construction, determinization and minimization |
| workbench.py | Machine models and simulation traces |
| start.py | Local HTTP server and launcher |
| web/ | Interactive diagrams, transition tables and playback |

Run `python verify.py` to reproduce the language checks. See the [project report and code guide](Project_13_Report_and_Code_Guide.pdf) for transition tables, diagrams and worked examples.
