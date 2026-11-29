// The local Viz.js bundle includes the Graphviz layout engine (WebAssembly).
import { instance } from "./vendor/viz.mjs";
const svgNS = "http://www.w3.org/2000/svg";
const renderer = instance();

export class StateGraph {
  constructor(viewport, host, status) {
    this.viewport = viewport;
    this.host = host;
    this.status = status;
    this.revision = 0;
    this.nodes = new Map();
    this.edges = new Map();
    this.packets = [];
    this.zoom = 1;
    this.installPan();
    new ResizeObserver(() => this.resize()).observe(viewport);
  }

  installPan() {
    let drag = null;
    this.viewport.addEventListener("pointerdown", (event) => {
      if (event.pointerType !== "mouse" || event.button !== 0) return;
      const area = this.viewport;
      drag = { x: event.clientX, y: event.clientY, left: area.scrollLeft, top: area.scrollTop };
      area.setPointerCapture(event.pointerId);
      area.classList.add("dragging");
    });
    this.viewport.addEventListener("pointermove", (event) => {
      if (!drag) return;
      this.viewport.scrollLeft = drag.left + drag.x - event.clientX;
      this.viewport.scrollTop = drag.top + drag.y - event.clientY;
    });
    this.viewport.addEventListener("lostpointercapture", () => {
      drag = null;
      this.viewport.classList.remove("dragging");
    });
  }

  clear(message) {
    this.revision++;
    this.stopMotion();
    this.host.replaceChildren();
    this.svg = null;
    this.nodes.clear();
    this.edges.clear();
    this.status.textContent = message;
    this.status.hidden = false;
  }

  async render(model) {
    this.clear("Drawing machine…");
    const revision = this.revision;
    try {
      const viz = await renderer;
      if (revision !== this.revision) return false;
      const svg = viz.renderSVGElement(model.dot);
      svg.classList.add("machine-graph");
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", "State transition diagram");
      this.host.replaceChildren(svg);
      this.svg = svg;
      this.zoom = 1;
      this.viewport.scrollTo(0, 0);
      for (const node of svg.querySelectorAll(".node[id^=state_]"))
        this.nodes.set(Number(node.id.slice(6)), node);
      this.nodes.get(model.start)?.classList.add("entry-state");
      for (const edge of svg.querySelectorAll(".edge[id^=edge_]")) {
        const path = edge.querySelector("path");
        this.edges.set(edge.id.slice(5), { group: edge, path, length: path.getTotalLength() });
      }
      this.status.hidden = true;
      this.resize();
      return true;
    } catch (error) {
      if (revision === this.revision)
        this.clear("Diagram could not load. The transition table is available.");
      return false;
    }
  }

  resize() {
    if (!this.svg || !this.viewport.clientWidth || !this.viewport.clientHeight) return;
    const box = this.svg.viewBox.baseVal;
    const available = Math.min(
      (this.viewport.clientWidth - 26) / box.width,
      (this.viewport.clientHeight - 20) / box.height,
    );
    const factor = Math.max(0.03, available) * this.zoom;
    const width = Math.round(box.width * factor) + "px";
    const height = Math.round(box.height * factor) + "px";
    if (this.svg.style.width !== width) this.svg.style.width = width;
    if (this.svg.style.height !== height) this.svg.style.height = height;
  }

  magnify(factor) {
    this.zoom = factor === 0 ? 1 : Math.min(14, Math.max(0.5, this.zoom * factor));
    this.resize();
    if (!factor) this.viewport.scrollTo(0, 0);
  }

  stopMotion() {
    for (const item of this.packets) item.dot.remove();
    this.packets = [];
    this.phaseKey = null;
  }

  paint(states, links = []) {
    this.stopMotion();
    const nodes = new Set(states),
      edges = new Set(links.map((pair) => pair.join("_")));
    this.nodes.forEach((group, id) => group.classList.toggle("active", nodes.has(id)));
    this.edges.forEach((edge, id) => edge.group.classList.toggle("used", edges.has(id)));
  }

  moveDots(frame, progress) {
    if (!this.svg) return;
    // Read the labeled transition first; then spread the remaining time across ε waves.
    let phase = 0,
      fraction = progress;
    if (frame.waves.length) {
      if (progress < 0.47) fraction = progress / 0.47;
      else {
        const time = Math.min(0.999999, (progress - 0.47) / 0.53) * frame.waves.length;
        phase = 1 + Math.floor(time);
        fraction = time - Math.floor(time);
      }
    }
    const links = phase ? frame.waves[phase - 1] : frame.moves;
    const phaseKey = phase + ":" + links.map((pair) => pair.join("_")).join(",");
    if (this.phaseKey !== phaseKey) {
      this.stopMotion();
      this.phaseKey = phaseKey;
      this.edges.forEach((edge) => edge.group.classList.remove("used"));
      for (const pair of links) {
        const edge = this.edges.get(pair.join("_"));
        if (!edge) continue;
        edge.group.classList.add("used");
        const dot = document.createElementNS(svgNS, "circle");
        dot.setAttribute("r", "3.6");
        dot.classList.add("packet");
        edge.group.append(dot);
        this.packets.push({ edge, dot });
      }
    }
    for (const { edge, dot } of this.packets) {
      const point = edge.path.getPointAtLength(edge.length * fraction);
      dot.setAttribute("cx", String(point.x));
      dot.setAttribute("cy", String(point.y));
    }
  }
}
