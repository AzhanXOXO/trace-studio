// Answers /api/* requests in the browser when no local Python server is running
// (for example on GitHub Pages). It runs the same Python modules with Pyodide.
const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v0.27.2/full/";
const MODULES = ["syntax_tools.py", "machines.py", "workbench.py"];

const HANDLER = `
import json
from syntax_tools import ExpressionError
from workbench import ASSIGNED, compile_project, run_word

def handle(route, body):
    try:
        if route == "/api/assigned":
            return 200, json.dumps(compile_project(ASSIGNED), ensure_ascii=False)
        request = json.loads(body)
        if not isinstance(request, dict) or not isinstance(request.get("expression"), str):
            raise ValueError("Enter a regular expression.")
        compiled = compile_project(request["expression"])
        if route == "/api/trace":
            if not isinstance(request.get("word"), str):
                raise ValueError("Enter a test string.")
            return 200, json.dumps(run_word(compiled, request["word"]), ensure_ascii=False)
        return 200, json.dumps(compiled, ensure_ascii=False)
    except ExpressionError as err:
        return 400, json.dumps({"error": str(err), "position": err.position}, ensure_ascii=False)
    except (ValueError, RecursionError) as err:
        return 400, json.dumps({"error": str(err)}, ensure_ascii=False)
`;

let ready = null;

function load() {
  ready ??= (async () => {
    const { loadPyodide } = await import(PYODIDE + "pyodide.mjs");
    const py = await loadPyodide({ indexURL: PYODIDE });
    for (const name of MODULES) {
      const source = await (await fetch(new URL("./" + name, import.meta.url))).text();
      py.FS.writeFile(name, source);
    }
    py.runPython(HANDLER);
    return py.globals.get("handle");
  })();
  return ready;
}

export async function pythonFetch(url, options = {}) {
  const handle = await load();
  const route = new URL(url, location.href).pathname.replace(/^.*(\/api\/)/, "$1");
  const result = handle(route, options.body ?? "");
  const [status, text] = result.toJs();
  result.destroy();
  return new Response(text, { status, headers: { "Content-Type": "application/json" } });
}
