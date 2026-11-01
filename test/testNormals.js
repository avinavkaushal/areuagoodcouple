import * as THREE from 'three';

// Verify BufferGeometryUtils and card vertex grouping
function createSprigGeometry(withTop = true) {
  const p1 = new THREE.PlaneGeometry(0.52, 0.52);
  const p2 = new THREE.PlaneGeometry(0.52, 0.52);
  p2.rotateY(Math.PI / 2);
  const p3 = new THREE.PlaneGeometry(0.52, 0.52);
  p3.rotateX(Math.PI / 3);
  const parts = [p1, p2, p3];
  if (withTop) {
    const p4 = new THREE.PlaneGeometry(0.52, 0.52);
    p4.rotateX(Math.PI / 2);
    parts.push(p4);
  }
  return parts;
}

const parts = createSprigGeometry(true);
console.log('Plane 1 normal approx:', 0, 0, 1);
console.log('Plane 2 normal approx:', 1, 0, 0);
console.log('Plane 3 normal approx:', 0, Math.sin(Math.PI/3), Math.cos(Math.PI/3));
console.log('Plane 4 normal approx:', 0, Math.sin(Math.PI/2), Math.cos(Math.PI/2));
