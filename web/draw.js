// Makes a part of the page match a tree from view() (see column.js).
//
// draw(box, tree, before) changes only what is different from "before", the
// tree drawn last time, and gives back the tree it drew, to be handed in
// next time. A piece is taken to be the same piece as before when it has
// the same place (or the same "key") and the same type; then its box on the
// page is kept. Otherwise the old box is taken away and a new one is made.
//
// Pieces with a "ref" are told: ref(null) when their box is taken away, and
// ref(box) when it is made. Everything that is going is told first, and
// what is new is told last, once the whole page is in place. So an old game
// has always stopped before a new one starts, and a new one can measure
// where it is.

const nameOf = (kid, i) => (typeof kid === "object" ? (kid.props.key !== undefined ? "k:" + kid.props.key : "i:" + i) + ":" + kid.type : "t:" + i);
const isText = (kid) => typeof kid === "string" || typeof kid === "number";
const isPiece = (kid) => kid !== null && kid !== undefined && kid !== false && (isText(kid) || typeof kid === "object");

// Tell every piece in a tree that is going away.
function goodbye(piece) {
  if (!piece || typeof piece !== "object") return;
  (piece.kids || []).forEach((kid) => goodbye(kid && kid.piece));
  if (piece.props && piece.props.ref) { try { piece.props.ref(null); } catch (e) {} }
}

function setProps(el, props, old) {
  if (props.className !== (old && old.className)) el.className = props.className || "";
  el.__click = props.onClick || null;
  if (props.onClick && !el.__listening) {
    el.__listening = true;
    el.addEventListener("click", (e) => { if (el.__click) el.__click(e); });
  }
}

// Phase one: find what is kept, and take away what is not.
function match(box, kids, beforeKids) {
  const old = {};
  (beforeKids || []).forEach((entry) => { old[entry.name] = entry; });
  const next = [];
  kids.forEach((kid, i) => {
    if (!isPiece(kid)) return;
    const name = nameOf(kid, i);
    const was = old[name];
    if (was) delete old[name];
    next.push({ name, kid, was: was || null });
  });
  Object.keys(old).forEach((name) => {
    goodbye(old[name].piece);
    if (old[name].node.parentNode === box) box.removeChild(old[name].node);
  });
  return next;
}

function build(box, kids, beforeKids, hello) {
  const next = match(box, kids, beforeKids);
  // Phase two: make what is new, change what is different, in order.
  const done = next.map((entry) => {
    const kid = entry.kid, was = entry.was;
    if (isText(kid)) {
      const words = String(kid);
      const node = was ? was.node : document.createTextNode(words);
      if (was && was.words !== words) node.nodeValue = words;
      return { name: entry.name, node, words, piece: null };
    }
    const node = was ? was.node : document.createElement(kid.type);
    setProps(node, kid.props, was && was.piece.props);
    const piece = { type: kid.type, props: kid.props, kids: build(node, kid.kids || [], was ? was.piece.kids : null, hello) };
    const ref = kid.props.ref, oldRef = was && was.piece.props.ref;
    if (ref !== oldRef) {
      if (oldRef) { try { oldRef(null); } catch (e) {} }
      if (ref) hello.push(() => ref(node));
    }
    return { name: entry.name, node, words: null, piece };
  });
  // Put them in order. A box that is already in its place is not moved.
  let at = box.firstChild;
  done.forEach((entry) => {
    if (entry.node === at) at = at.nextSibling;
    else box.insertBefore(entry.node, at);
  });
  return done;
}

export function draw(box, tree, before) {
  const hello = [];
  const kids = build(box, [tree], before || null, hello);
  hello.forEach((say) => { try { say(); } catch (e) { if (typeof window !== "undefined" && window.__deskErrors) window.__deskErrors.push("draw: " + e.message); } });
  return kids;
}
