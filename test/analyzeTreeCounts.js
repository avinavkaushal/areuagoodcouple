import * as THREE from 'three';

const botanicalProfiles = {
  rain_tree: {
    trunkH: 2.4, trunkRBot: 0.28, trunkRTop: 0.18, lean: 0.11,
    branchCount: 5, branchSpread: 1.45, branchRise: 1.35,
    hasFlowers: true, flowerProb: 0.18,
    flowers: ['#f472b6', '#fbcfe8', '#fb7185', '#fda4af'],
    sunlitGreens: ['#427f32', '#4c9039', '#57a342', '#3d752e', '#62b44a'],
    shadyGreens: ['#255424', '#2b602a', '#326d30', '#224d21'],
    barkRGB: [0.22, 0.17, 0.14],
    petalColor: 0xf472b6
  },
  gulmohar: {
    trunkH: 2.3, trunkRBot: 0.23, trunkRTop: 0.15, lean: 0.09,
    branchCount: 5, branchSpread: 1.40, branchRise: 1.25,
    hasFlowers: true, flowerProb: 0.22,
    flowers: ['#ff3b1f', '#ff7b29', '#e62e4d', '#ff5233', '#f97316'],
    sunlitGreens: ['#427f32', '#4c9039', '#57a342', '#3d752e', '#62b44a'],
    shadyGreens: ['#255424', '#2b602a', '#326d30', '#224d21'],
    barkRGB: [0.30, 0.23, 0.18],
    petalColor: 0xff3b1f
  },
  tabebuia_rosea: {
    trunkH: 2.7, trunkRBot: 0.21, trunkRTop: 0.14, lean: 0.06,
    branchCount: 4, branchSpread: 1.15, branchRise: 1.65,
    hasFlowers: true, flowerProb: 0.24,
    flowers: ['#e84a7f', '#ff85b3', '#f472b6', '#ec4899', '#db2777'],
    sunlitGreens: ['#427f32', '#4c9039', '#57a342', '#3d752e', '#62b44a'],
    shadyGreens: ['#255424', '#2b602a', '#326d30', '#224d21'],
    barkRGB: [0.25, 0.20, 0.17],
    petalColor: 0xe84a7f
  },
  honge_pongamia: {
    trunkH: 2.1, trunkRBot: 0.23, trunkRTop: 0.15, lean: 0.08,
    branchCount: 4, branchSpread: 1.10, branchRise: 1.15,
    hasFlowers: true, flowerProb: 0.15,
    flowers: ['#84cc16', '#a3e635', '#65a30d', '#d9f99d', '#e2e8f0'],
    sunlitGreens: ['#427f32', '#4c9039', '#57a342', '#3d752e', '#62b44a'],
    shadyGreens: ['#255424', '#2b602a', '#326d30', '#224d21'],
    barkRGB: [0.24, 0.20, 0.17],
    petalColor: 0xa3e635
  }
};

function createTreeRNG(seed) {
  let s = (Math.abs(seed) + 1) * 1103515245;
  return function() {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function countFoliageForTree({ species, x, z, scale = 1.0, seed = 1, isPark = false, depth2FarCount = 3 }) {
  const p = botanicalProfiles[species] || botanicalProfiles.rain_tree;
  const rng = createTreeRNG(seed);
  const distToCenter = Math.hypot(x, z);
  const isBeyond40m = distToCenter > 40;
  const isDistant = isBeyond40m || Math.abs(x) > 30 || z > 15;

  const trunkH = p.trunkH;
  const leanAngle = rng() * Math.PI * 2;
  const leanMag = (0.08 + rng() * 0.08) * p.lean;
  const leanX = Math.cos(leanAngle) * leanMag;
  const leanZ = Math.sin(leanAngle) * leanMag;

  // Simulate rng consumption in trunk
  for (let i = 0; i < (isBeyond40m ? 21 : 54); i++) {
    // doesn't consume rng
  }
  // surface root rng
  if (!isBeyond40m) {
    // rib = Math.cos(ang * 5 + seed * 2.3) * 0.4 + 0.6
  }

  const trunkTop = new THREE.Vector3(leanX, trunkH, leanZ);
  let totalSprigs = 0;
  const foliageAnchors = [];

  function branchRecursively(start, dir, length, rBase, rTip, depth, isCrown = false) {
    const end = start.clone().addScaledVector(dir, length);
    // rng calls in addCurvedBranch
    rng(); rng();

    if (isBeyond40m && depth === 2) {
      foliageAnchors.push({ count: depth2FarCount });
      return;
    }

    if (depth === 2) {
      foliageAnchors.push({ count: isDistant ? 1 : 2 });
    } else if (depth === 3) {
      foliageAnchors.push({ count: isDistant ? 2 : 3 });
    } else if (depth === 4) {
      foliageAnchors.push({ count: isDistant ? 2 : 4 });
      return;
    }

    if (depth === 1) {
      for (let c = 0; c < 2; c++) {
        const splitAngle = (c === 0 ? 1 : -1) * (0.38 + rng() * 0.18);
        const childDir = dir.clone();
        childDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), splitAngle);
        childDir.y = Math.max(0.18, childDir.y + (rng() - 0.4) * 0.20);
        childDir.normalize();

        const childLen = length * (0.68 + rng() * 0.16);
        branchRecursively(end, childDir, childLen, rTip, rTip * 0.58, 2, isCrown);
      }
      if (!isCrown) {
        const inDir = new THREE.Vector3(-dir.x * 0.45, 0.88, -dir.z * 0.45).normalize();
        const inLen = length * (0.58 + rng() * 0.15);
        branchRecursively(end, inDir, inLen, rTip * 0.75, rTip * 0.45, 2, true);
      }
    } else if (depth === 2) {
      for (let c = 0; c < 2; c++) {
        const splitAngle = (c === 0 ? 1 : -1) * (0.40 + rng() * 0.20);
        const childDir = dir.clone();
        childDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), splitAngle);
        childDir.y = Math.max(0.14, childDir.y + (rng() - 0.4) * 0.18);
        childDir.normalize();

        const childLen = length * (0.65 + rng() * 0.18);
        branchRecursively(end, childDir, childLen, rTip, rTip * 0.54, 3, isCrown);
      }
    } else if (depth === 3) {
      const termCount = rng() < 0.6 ? 2 : 1;
      for (let c = 0; c < termCount; c++) {
        const splitAngle = (c === 0 ? 1 : -1) * (0.32 + rng() * 0.18);
        const childDir = dir.clone();
        childDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), splitAngle);
        childDir.y = Math.max(0.10, childDir.y + (rng() - 0.4) * 0.15);
        childDir.normalize();

        const childLen = length * (0.60 + rng() * 0.18);
        branchRecursively(end, childDir, childLen, rTip, Math.max(0.012, rTip * 0.50), 4, isCrown);
      }
    }
  }

  const boughCount = p.branchCount;
  for (let b = 0; b < boughCount; b++) {
    const boughAngle = (b / boughCount) * Math.PI * 2 + (seed * 0.73) + (rng() - 0.5) * 0.25;
    const spreadDist = p.branchSpread * (0.92 + rng() * 0.25);
    const riseDist = p.branchRise * (0.85 + rng() * 0.30);
    const boughDir = new THREE.Vector3(
      Math.cos(boughAngle) * spreadDist,
      riseDist,
      Math.sin(boughAngle) * spreadDist
    ).normalize();
    const boughLen = 1.35 * (0.9 + rng() * 0.25);
    branchRecursively(trunkTop, boughDir, boughLen, p.trunkRTop * 0.75, p.trunkRTop * 0.46, 1, false);
  }

  const crownCount = 3;
  for (let cb = 0; cb < crownCount; cb++) {
    const cAng = (cb / crownCount) * Math.PI * 2 + (seed * 0.85) + 0.4;
    const cSpread = p.branchSpread * (0.35 + rng() * 0.22);
    const cRise = p.branchRise * (1.15 + rng() * 0.28);
    const crownDir = new THREE.Vector3(
      Math.cos(cAng) * cSpread,
      cRise,
      Math.sin(cAng) * cSpread
    ).normalize();
    const crownLen = 1.30 * (0.9 + rng() * 0.22);
    branchRecursively(trunkTop, crownDir, crownLen, p.trunkRTop * 0.75 * 0.85, p.trunkRTop * 0.46 * 0.82, 1, true);
  }

  totalSprigs = foliageAnchors.reduce((acc, a) => acc + a.count, 0);
  return {
    totalSprigs,
    anchorsCount: foliageAnchors.length,
    isBeyond40m,
    isDistant,
    distToCenter
  };
}

const speciesCycle = ['honge_pongamia', 'tabebuia_rosea', 'gulmohar', 'rain_tree'];
const allTreeSpecs = [];

const nearTreeX = [
  -145, -132, -119, -106, -93, -80, -67, -55, -42, -26, -15, -6.5,
  8.2, 19.5, 30.2, 42, 55, 67, 80, 93, 106, 119, 132, 145
];
nearTreeX.forEach((tx, i) => {
  const s = 0.92 + ((i * 7) % 5) * 0.04;
  const sp = speciesCycle[i % speciesCycle.length];
  allTreeSpecs.push({
    x: tx + ((i % 3) - 1) * 0.4,
    z: 3.8,
    scale: s,
    species: sp,
    paintedTrunk: i % 3 !== 2,
    seed: i + 1,
    type: 'nearAvenue'
  });
});

const farTreeX = [
  -144, -131, -118, -105, -92, -79, -66, -53, -40, -28, -15, -3,
  10, 22, 35, 48, 61, 74, 87, 100, 113, 126, 139
];
farTreeX.forEach((tx, i) => {
  const s = 0.94 + ((i * 11) % 5) * 0.04;
  const sp = speciesCycle[(i + 2) % speciesCycle.length];
  allTreeSpecs.push({
    x: tx + ((i % 2 === 0 ? 1 : -1) * 0.6),
    z: 28.2,
    scale: s,
    species: sp,
    paintedTrunk: i % 2 === 0,
    seed: i + 50,
    type: 'farAvenue'
  });
});

const parkTrees = [
  { x: 18.7, z: 38.8, species: 'tabebuia_rosea', scale: 1.15, paintedTrunk: false, seed: 101, isPark: true, type: 'park' },
  { x: 33.6, z: 32.0, species: 'gulmohar', scale: 1.20, paintedTrunk: false, seed: 102, isPark: true, type: 'park' },
  { x: 23.2, z: 44.8, species: 'honge_pongamia', scale: 1.10, paintedTrunk: false, seed: 103, isPark: true, type: 'park' },
  { x: 30.0, z: 44.8, species: 'rain_tree', scale: 1.30, paintedTrunk: false, seed: 104, isPark: true, type: 'park' },
  { x: 40.95, z: 35.2, species: 'gulmohar', scale: 1.20, paintedTrunk: false, seed: 105, isPark: true, type: 'park' }
];
allTreeSpecs.push(...parkTrees);

console.log('Total trees:', allTreeSpecs.length);
let totalBaselineSprigs = 0;
let totalProposedSprigs = 0;

let avenueTreesBeyond40 = 0;
let avenueTreesWithin40 = 0;

const details = [];

allTreeSpecs.forEach((tree, idx) => {
  const baseRes = countFoliageForTree({ ...tree, depth2FarCount: 3 });
  const propRes = countFoliageForTree({ ...tree, depth2FarCount: 8 });

  totalBaselineSprigs += baseRes.totalSprigs;
  totalProposedSprigs += propRes.totalSprigs;

  if (tree.type !== 'park') {
    if (baseRes.isBeyond40m) avenueTreesBeyond40++;
    else avenueTreesWithin40++;
  }

  details.push({
    idx,
    type: tree.type,
    species: tree.species,
    x: tree.x.toFixed(1),
    z: tree.z.toFixed(1),
    dist: baseRes.distToCenter.toFixed(1),
    isBeyond40m: baseRes.isBeyond40m,
    isDistant: baseRes.isDistant,
    baseSprigs: baseRes.totalSprigs,
    propSprigs: propRes.totalSprigs,
    delta: propRes.totalSprigs - baseRes.totalSprigs
  });
});

console.log('\n--- SUMMARY ---');
console.log('Total avenue trees:', nearTreeX.length + farTreeX.length);
console.log('Avenue trees beyond 40m:', avenueTreesBeyond40);
console.log('Avenue trees within 40m:', avenueTreesWithin40);
console.log('Park trees:', parkTrees.length);

const nearTrees = details.filter(d => !d.isBeyond40m && !d.isDistant);
const midTrees = details.filter(d => !d.isBeyond40m && d.isDistant);
const farTrees = details.filter(d => d.isBeyond40m);

console.log('\n--- FOLIAGE INSTANCE COUNTS ---');
console.log('Near trees (within 40m, not distant) sprig range:', Math.min(...nearTrees.map(t => t.baseSprigs)), 'to', Math.max(...nearTrees.map(t => t.baseSprigs)), 'avg:', (nearTrees.reduce((a, t) => a + t.baseSprigs, 0) / nearTrees.length).toFixed(1));
if (midTrees.length > 0) {
  console.log('Mid trees (within 40m, distant) sprig range:', Math.min(...midTrees.map(t => t.baseSprigs)), 'to', Math.max(...midTrees.map(t => t.baseSprigs)), 'avg:', (midTrees.reduce((a, t) => a + t.baseSprigs, 0) / midTrees.length).toFixed(1));
}
console.log('Far trees (beyond 40m) baseline sprig range:', Math.min(...farTrees.map(t => t.baseSprigs)), 'to', Math.max(...farTrees.map(t => t.baseSprigs)), 'avg:', (farTrees.reduce((a, t) => a + t.baseSprigs, 0) / farTrees.length).toFixed(1));
console.log('Far trees (beyond 40m) proposed (8 sprigs) range:', Math.min(...farTrees.map(t => t.propSprigs)), 'to', Math.max(...farTrees.map(t => t.propSprigs)), 'avg:', (farTrees.reduce((a, t) => a + t.propSprigs, 0) / farTrees.length).toFixed(1));

console.log('\n--- TOTAL INSTANCES & BUDGET ---');
console.log('Total baseline foliage instances:', totalBaselineSprigs);
console.log('Total proposed foliage instances:', totalProposedSprigs);
const addedInstances = totalProposedSprigs - totalBaselineSprigs;
console.log('Added foliage instances:', addedInstances);
console.log('Budget limit: <= 2500 added instances');
console.log('Passes budget check?:', addedInstances <= 2500 ? 'YES' : 'NO - EXCEEDS BUDGET!');
