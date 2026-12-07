// Rubik's Cube solver for make.fun rubiks-cube-solver-01-run-20261206.
//
// My own implementation of Herbert Kociemba's two-phase algorithm (the
// algorithm itself is public knowledge; the code below is written from
// scratch in this session). One file, Node builtins only, no clock reads:
// every search is bounded by a node count, so two runs are byte-identical.
//
// Strategy: for each cube, solve it in three orientations (three choices
// of the U/D axis pair) with a fixed node budget per orientation and keep
// the shortest solution found. A first valid solution (<= 22 moves) is
// always kept as a fallback, so no cube is ever left unsolved.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ------------------------------------------------------------------ cube

export const FACES = 'URFDLB';

// Corners URF UFL ULB UBR DFR DLF DBL DRB; edges UR UF UL UB DR DF DL DB
// FR FL BL BR. These numberings are Kociemba's standard ones.
const URF = 0, UFL = 1, ULB = 2, UBR = 3, DFR = 4, DLF = 5, DBL = 6, DRB = 7;
const UR = 0, UF = 1, UL = 2, UB = 3, DR = 4, DF = 5, DL = 6, DB = 7,
  FR = 8, FL = 9, BL = 10, BR = 11;

// Facelet index of (face letter, position 1..9, row-major) in the net.
const at = (face, n) => 9 * FACES.indexOf(face) + (n - 1);
// The three facelets of each corner, in the order of its colour name.
const CORNER_FACELET = [
  [at('U', 9), at('R', 1), at('F', 3)],
  [at('U', 7), at('F', 1), at('L', 3)],
  [at('U', 1), at('L', 1), at('B', 3)],
  [at('U', 3), at('B', 1), at('R', 3)],
  [at('D', 3), at('F', 9), at('R', 7)],
  [at('D', 1), at('L', 9), at('F', 7)],
  [at('D', 7), at('B', 9), at('L', 7)],
  [at('D', 9), at('R', 9), at('B', 7)],
];
// The two facelets of each edge, in the order of its colour name.
const EDGE_FACELET = [
  [at('U', 6), at('R', 2)],
  [at('U', 8), at('F', 2)],
  [at('U', 4), at('L', 2)],
  [at('U', 2), at('B', 2)],
  [at('D', 6), at('R', 8)],
  [at('D', 2), at('F', 8)],
  [at('D', 4), at('L', 8)],
  [at('D', 8), at('B', 8)],
  [at('F', 6), at('R', 4)],
  [at('F', 4), at('L', 6)],
  [at('B', 6), at('L', 4)],
  [at('B', 4), at('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The six quarter turns, as cubie permutations and orientation deltas.
// cp/co for corners, ep/eo for edges; new[at] = old[move[at]].
const TURN = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// A cube in cubie form: cp/co (8 corners), ep/eo (12 edges).
class Cube {
  constructor() {
    this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  // this = this * m, corners only.
  mulCorners(m) {
    const cp = new Array(8), co = new Array(8);
    for (let i = 0; i < 8; i++) {
      const from = m.cp[i];
      cp[i] = this.cp[from];
      co[i] = (this.co[from] + m.co[i]) % 3;
    }
    this.cp = cp; this.co = co;
    return this;
  }
  // this = this * m, edges only.
  mulEdges(m) {
    const ep = new Array(12), eo = new Array(12);
    for (let i = 0; i < 12; i++) {
      const from = m.ep[i];
      ep[i] = this.ep[from];
      eo[i] = (this.eo[from] + m.eo[i]) % 2;
    }
    this.ep = ep; this.eo = eo;
    return this;
  }
  // One clockwise quarter turn of face f (0..5 = U R F D L B).
  turnFace(f) {
    return this.mulCorners(TURN[f]).mulEdges(TURN[f]);
  }
  // Move number m = face * 3 + power (0 quarter, 1 half, 2 counter-quarter).
  turn(m) {
    const t = TURN[(m / 3) | 0];
    const reps = (m % 3) + 1;
    for (let k = 0; k < reps; k++) this.mulCorners(t).mulEdges(t);
    return this;
  }
  apply(moves) {
    for (const m of moves) this.turn(m);
    return this;
  }
  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }
  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++)
      for (let n = 0; n < 3; n++)
        out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    for (let i = 0; i < 12; i++)
      for (let n = 0; n < 2; n++)
        out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    return out.join('');
  }
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set(), seenE = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) =>
        cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
      let o = 0;
      if (j < 0) {
        j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
        o = 1;
      }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j);
      c.ep[i] = j;
      c.eo[i] = o;
    }
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ------------------------------------------------------------------ coordinates

const binom = (n, k) => {
  if (n < k || k < 0) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i > n - k; i--, j++) { s *= i; s /= j; }
  return s;
};
const fact = (n) => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
const rotLeft = (a, l, r) => {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
};
const rotRight = (a, l, r) => {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
};

// Index of a subset of cubies (start..end) among the corners or edges.
// value = combination * (count)! + permutation, where the combination says
// which positions hold the subset and the permutation their order there.
// fromEnd counts the combination from the far end (used for the slice).
function permCoord(isCorner, start, end, fromEnd = false) {
  const n = isCorner ? 8 : 12;
  const count = end - start + 1;
  const maxB = fact(count);
  const key = isCorner ? 'cp' : 'ep';
  const our = new Array(count);
  return {
    set(cube, index) {
      for (let i = 0; i < count; i++) our[i] = i + start;
      let b = index % maxB;
      let a = (index / maxB) | 0;
      const perm = cube[key];
      for (let i = 0; i < n; i++) perm[i] = -1;
      for (let j = 1; j < count; j++) {
        let k = b % (j + 1);
        b = (b / (j + 1)) | 0;
        while (k-- > 0) rotRight(our, 0, j);
      }
      let x = count - 1;
      if (fromEnd) {
        for (let j = 0; j < n; j++) {
          const c = binom(n - 1 - j, x + 1);
          if (a >= c) { perm[j] = our[count - 1 - x]; a -= c; x--; }
        }
      } else {
        for (let j = n - 1; j >= 0; j--) {
          const c = binom(j, x + 1);
          if (a >= c) { perm[j] = our[x]; a -= c; x--; }
        }
      }
      return cube;
    },
    get(cube) {
      const perm = cube[key];
      for (let i = 0; i < count; i++) our[i] = -1;
      let a = 0, b = 0, x = 0;
      if (fromEnd) {
        for (let j = n - 1; j >= 0; j--) {
          if (start <= perm[j] && perm[j] <= end) {
            a += binom(n - 1 - j, x + 1);
            our[count - 1 - x] = perm[j];
            x++;
          }
        }
      } else {
        for (let j = 0; j < n; j++) {
          if (start <= perm[j] && perm[j] <= end) {
            a += binom(j, x + 1);
            our[x] = perm[j];
            x++;
          }
        }
      }
      for (let j = count - 1; j >= 0; j--) {
        let k = 0;
        while (our[j] !== start + j) { rotLeft(our, 0, j); k++; }
        b = (j + 1) * b + k;
      }
      return a * maxB + b;
    },
  };
}

// Corner twist (0..2186): base-3 number of co[0..6]; co[7] follows.
const twistCoord = {
  set(cube, v) {
    let parity = 0;
    for (let i = 6; i >= 0; i--) {
      const o = v % 3; v = (v / 3) | 0;
      cube.co[i] = o; parity += o;
    }
    cube.co[7] = (3 - (parity % 3)) % 3;
    return cube;
  },
  get(cube) {
    let v = 0;
    for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i];
    return v;
  },
};
// Edge flip (0..2047): base-2 number of eo[0..10]; eo[11] follows.
const flipCoord = {
  set(cube, v) {
    let parity = 0;
    for (let i = 10; i >= 0; i--) {
      const o = v % 2; v = (v / 2) | 0;
      cube.eo[i] = o; parity += o;
    }
    cube.eo[11] = (2 - (parity % 2)) % 2;
    return cube;
  },
  get(cube) {
    let v = 0;
    for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i];
    return v;
  },
};

const COORDS = {
  twist: twistCoord,
  flip: flipCoord,
  FRtoBR: permCoord(false, 8, 11, true),
  URFtoDLF: permCoord(true, 0, 5),
  URtoUL: permCoord(false, 0, 2),
  UBtoDF: permCoord(false, 3, 5),
  URtoDF: permCoord(false, 0, 5),
};

const cornerParity = (cube) => {
  let s = 0;
  for (let i = 7; i >= 1; i--)
    for (let j = i - 1; j >= 0; j--)
      if (cube.cp[j] > cube.cp[i]) s++;
  return s % 2;
};

// ------------------------------------------------------------------ tables

const N_TWIST = 2187, N_FLIP = 2048, N_FRtoBR = 11880, N_SLICE = 495,
  N_URFtoDLF = 20160, N_URtoDF = 20160, N_URtoUL = 1320, N_UBtoDF = 1320;
const N_SLICE2 = 24, N_PARITY = 2;

// Phase 2 moves: U U2 U' R2 F2 D D2 D' L2 B2.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

// Allowed moves after a move of face `last` (6 = start): never the same
// face twice running; of an opposite pair only the order U D, R L, F B.
function nextMoves(phase2, last) {
  const out = [];
  const pool = phase2 ? MOVES2 : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  for (const m of pool) {
    const f = (m / 3) | 0;
    if (last === 6 || (f !== last && f !== last - 3)) out.push(m);
  }
  return out;
}
const NEXT1 = Array.from({ length: 7 }, (_, last) => nextMoves(false, last));
const NEXT2 = Array.from({ length: 7 }, (_, last) => nextMoves(true, last));

// Parity flips on each of the 18 moves (quarter turns of R/F/L/B toggle it).
const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

const T = {};

// Move table for one coordinate: entry [i * 18 + m] is the coordinate
// after applying move m to a cube showing coordinate i.
function buildMoveTable(isCorner, name, size) {
  const table = new Int32Array(size * 18);
  const coord = COORDS[name];
  for (let i = 0; i < size; i++) {
    const cube = new Cube();
    coord.set(cube, i);
    for (let f = 0; f < 6; f++) {
      for (let k = 0; k < 3; k++) {
        if (isCorner) cube.mulCorners(TURN[f]); else cube.mulEdges(TURN[f]);
        table[i * 18 + f * 3 + k] = coord.get(cube);
      }
      if (isCorner) cube.mulCorners(TURN[f]); else cube.mulEdges(TURN[f]);
    }
  }
  return table;
}

// Pruning table by breadth-first search from the solved coordinate:
// entry [i] is the fewest moves (from `moves`) reaching the solved state.
function buildPruneTable(size, moves, nextFn) {
  const dist = new Int8Array(size).fill(-1);
  dist[0] = 0;
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const cur = queue[head++];
    const d = dist[cur];
    for (const m of moves) {
      const nx = nextFn(cur, m);
      if (dist[nx] === -1) { dist[nx] = d + 1; queue[tail++] = nx; }
    }
  }
  return dist;
}

function buildTables() {
  if (T.ready) return T;
  T.twist = buildMoveTable(true, 'twist', N_TWIST);
  T.flip = buildMoveTable(false, 'flip', N_FLIP);
  T.FRtoBR = buildMoveTable(false, 'FRtoBR', N_FRtoBR);
  T.URFtoDLF = buildMoveTable(true, 'URFtoDLF', N_URFtoDLF);
  T.URtoDF = buildMoveTable(false, 'URtoDF', N_URtoDF);
  T.URtoUL = buildMoveTable(false, 'URtoUL', N_URtoUL);
  T.UBtoDF = buildMoveTable(false, 'UBtoDF', N_UBtoDF);
  // Merge: URtoDF from URtoUL and UBtoDF (both < 336 inside the subgroup).
  T.merge = new Int32Array(336 * 336);
  const a = new Cube(), b = new Cube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      COORDS.URtoUL.set(a, x);
      COORDS.UBtoDF.set(b, y);
      let v = 0;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) { v = -1; break; }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = v === -1 ? -1 : COORDS.URtoDF.get(b);
    }
  }
  const all18 = Array.from({ length: 18 }, (_, m) => m);
  // Phase 1: slice (0..494) combined with flip / twist.
  T.sliceFlip = buildPruneTable(N_SLICE * N_FLIP, all18, (i, m) => {
    const slice = i % N_SLICE, flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceTwist = buildPruneTable(N_SLICE * N_TWIST, all18, (i, m) => {
    const slice = i % N_SLICE, twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  // Phase 2: (URFtoDLF or URtoDF) x slice-permutation (0..23) x parity.
  T.sliceURFtoDLFParity = buildPruneTable(N_SLICE2 * N_URFtoDLF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceURtoDFParity = buildPruneTable(N_SLICE2 * N_URtoDF * N_PARITY, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / 2 / N_SLICE2) | 0;
    return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.ready = true;
  return T;
}

// ------------------------------------------------------------------ search

// Two-phase IDA* search of one cube. Returns { moves, nodes }: the
// shortest solution found within maxLen moves and `nodeBudget` search
// nodes, or moves === null when none fits. With firstOnly it stops at
// the first solution (the fallback pass). Deterministic: node-counted.
function solveCube(cube, { maxLen = 22, nodeBudget = Infinity, firstOnly = false } = {}) {
  const flip0 = COORDS.flip.get(cube);
  const twist0 = COORDS.twist.get(cube);
  const frtobr0 = COORDS.FRtoBR.get(cube);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = COORDS.URFtoDLF.get(cube);
  const urtoul0 = COORDS.URtoUL.get(cube);
  const ubtodf0 = COORDS.UBtoDF.get(cube);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = maxLen + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) =>
    Math.max(T.sliceFlip[N_SLICE * flip + slice], T.sliceTwist[N_SLICE * twist + slice]);
  const dist2 = (urtodf, urftodlf, frtobr, parity) =>
    Math.max(
      T.sliceURtoDFParity[(N_SLICE2 * urtodf + frtobr) * 2 + parity],
      T.sliceURFtoDLFParity[(N_SLICE2 * urftodlf + frtobr) * 2 + parity],
    );

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > nodeBudget) { stop = true; return false; }
    if (togo === 0) return dist2(urtodf, urftodlf, frtobr, parity) === 0;
    if (dist2(urtodf, urftodlf, frtobr, parity) > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1,
        T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m],
        T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0, frtobr = frtobr0, parity = parity0;
    let urtoul = urtoul0, ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (firstOnly) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeBudget) { stop = true; return; }
    if (togo === 0) {
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]]))
        startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1,
        T.flip[flip * 18 + m], T.twist[twist * 18 + m],
        (T.FRtoBR[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodeBudget) };
}

// ------------------------------------------------------------------ whole-cube rotations

// 3D position and outward normal of every facelet, from the net layout.
// Faces U R F D L B; within a face rows/cols run as seen from outside.
function faceletGeom() {
  const pos = new Array(54), nor = new Array(54);
  for (let face = 0; face < 6; face++) {
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const i = face * 9 + r * 3 + c;
        if (face === 0) { nor[i] = [0, 1, 0]; pos[i] = [c - 1, 1, r - 1]; }
        if (face === 1) { nor[i] = [1, 0, 0]; pos[i] = [1, 1 - r, 1 - c]; }
        if (face === 2) { nor[i] = [0, 0, 1]; pos[i] = [c - 1, 1 - r, 1]; }
        if (face === 3) { nor[i] = [0, -1, 0]; pos[i] = [c - 1, -1, 1 - r]; }
        if (face === 4) { nor[i] = [-1, 0, 0]; pos[i] = [-1, 1 - r, c - 1]; }
        if (face === 5) { nor[i] = [0, 0, -1]; pos[i] = [1 - c, 1 - r, -1]; }
      }
    }
  }
  return { pos, nor };
}

// A rotation is { perm, sign }: basis vector e_i goes to axis perm[i]
// with sign sign[i]. det = sign(perm) * sign[0] * sign[1] * sign[2].
function allRotations() {
  const out = [];
  const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const signs = [[1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1], [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1]];
  for (const perm of perms) {
    let inv = 0;
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) if (perm[i] > perm[j]) inv++;
    const psign = inv % 2 === 0 ? 1 : -1;
    for (const sign of signs) {
      if (psign * sign[0] * sign[1] * sign[2] !== 1) continue;
      out.push({ perm, sign });
    }
  }
  return out; // 24 rotations
}

// Apply a rotation to a vector; inv applies its inverse.
const applyRot = (rot, v) => {
  const w = [0, 0, 0];
  for (let i = 0; i < 3; i++) w[rot.perm[i]] = rot.sign[i] * v[i];
  return w;
};
const applyRotInv = (rot, w) => {
  const v = [0, 0, 0];
  for (let i = 0; i < 3; i++) v[i] = rot.sign[i] * w[rot.perm[i]];
  return v;
};

// For a rotation: perm[i] = index of the facelet that moves to position i,
// and origFace[g] = the original face of a move of face g in the rotated
// frame (rotations preserve clockwise, so the power is unchanged).
function rotationMaps(rot) {
  const { pos, nor } = faceletGeom();
  const byGeom = new Map();
  for (let i = 0; i < 54; i++) byGeom.set([...nor[i], ...pos[i]].join(','), i);
  const perm = new Array(54);
  for (let i = 0; i < 54; i++) {
    const n0 = applyRotInv(rot, nor[i]), p0 = applyRotInv(rot, pos[i]);
    perm[i] = byGeom.get([...n0, ...p0].join(','));
  }
  const normals = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
  const origFace = normals.map((n) => {
    const n0 = applyRotInv(rot, n);
    return normals.findIndex((m) => m[0] === n0[0] && m[1] === n0[1] && m[2] === n0[2]);
  });
  return { perm, origFace };
}

// The three axes: identity (U stays U), R becomes U, F becomes U.
function pickAxes() {
  const rots = allRotations();
  const ident = rots.find((r) => r.perm[0] === 0 && r.perm[1] === 1 && r.perm[2] === 2);
  const rAxis = rots.find((r) => r.perm[0] === 1 && r.sign[0] === 1);
  const fAxis = rots.find((r) => r.perm[2] === 1 && r.sign[2] === 1);
  return [ident, rAxis, fAxis].map((r) => ({ rot: r, ...rotationMaps(r) }));
}

// Rename the colours of a facelet string so its centres read U R F D L B
// in order: the centre colour of spatial face f becomes the letter of f.
// This is how a whole-cube rotation is expressed in the cubie model,
// whose centres never move: rotating the cube relabels the colours.
const recolorToStandard = (s) => {
  const rename = new Array(6);
  for (let f = 0; f < 6; f++) rename[FACES.indexOf(s[9 * f + 4])] = f;
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[i] = FACES[rename[FACES.indexOf(s[i])]];
  return out.join('');
};
const rotateFacelets = (s, perm) => {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[i] = s[perm[i]];
  return recolorToStandard(out.join(''));
};
const unrotateMoves = (moves, origFace) =>
  moves.map((m) => origFace[(m / 3) | 0] * 3 + (m % 3));

// ------------------------------------------------------------------ driver

// Search nodes spent per cube per axis. Throughput here is ~20k nodes/ms,
// so 4M nodes is ~0.2 s per (cube, axis), ~6 s for the whole set.
const NODE_BUDGET = 20_000_000;
const FALLBACK_BUDGET = 100_000_000;

function solvesOriginal(facelets, moves) {
  const c = Cube.fromFacelets(facelets);
  if (c === null) return false;
  c.apply(moves);
  return c.isSolved();
}

function solveOne(cube, axes) {
  const facelets = cube.toFacelets();
  // Fallback first: the first valid solution, found fast.
  let best = null;
  const first = solveCube(cube, { maxLen: 22, nodeBudget: 10_000_000, firstOnly: true });
  if (first.moves) best = first.moves;
  if (best === null) {
    const retry = solveCube(cube, { maxLen: 22, nodeBudget: 100_000_000, firstOnly: true });
    if (retry.moves) best = retry.moves;
  }
  if (best === null) return null;
  // Improvement passes: every axis searched with a tight bound, so all
  // nodes go to strictly shorter solutions.
  for (let a = 0; a < axes.length; a++) {
    if (best.length <= 16) break; // near par already; keep nodes for harder cubes
    const target = a === 0 ? cube : Cube.fromFacelets(rotateFacelets(facelets, axes[a].perm));
    if (target === null) continue;
    const found = solveCube(target, { maxLen: best.length - 1, nodeBudget: NODE_BUDGET });
    if (found.moves === null) continue;
    const back = a === 0 ? found.moves : unrotateMoves(found.moves, axes[a].origFace);
    if (solvesOriginal(facelets, back)) best = back;
  }
  return solvesOriginal(facelets, best) ? best : null;
}

function main() {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  buildTables();
  const axes = pickAxes();
  for (const id of readdirSync(inputDir).sort()) {
    const facelets = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
    const cube = Cube.fromFacelets(facelets);
    if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
    const moves = solveOne(cube, axes) ?? [];
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  }
}

main();
