import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';

export function mergeStaticByMaterial(group, options = {}) {
  if (!group) return [];
  const { exclude, ctx } = options;

  group.updateMatrixWorld(true);
  const invGroupMatrix = new THREE.Matrix4().copy(group.matrixWorld).invert();

  // Collect candidate meshes
  const candidates = [];
  group.traverse((o) => {
    if (!o.isMesh) return;
    if (o.isInstancedMesh) return;
    if (o.isSprite || o.isPoints) return;

    // Check custom exclusion
    if (exclude && exclude(o)) return;

    // Default safety exclusions
    if (
      o.userData.excludeFromMerge ||
      o.userData.jenga ||
      o.userData.mug ||
      o.userData.interactive ||
      o.userData.hasUpdater ||
      o.userData.collider ||
      o.userData.gate
    ) {
      return;
    }

    // Skip if part of special groups (flaps, tuktuk, animated parts)
    let p = o;
    let isSpecial = false;
    while (p && p !== group) {
      if (
        p.name === 'topFlapPivot' ||
        p.name === 'sideFlapPivot' ||
        p.name === 'tukTukGroup' ||
        p.name === 'smallProps' ||
        p.name === 'charactersGroup' ||
        p.userData.excludeFromMerge
      ) {
        isSpecial = true;
        break;
      }
      p = p.parent;
    }
    if (isSpecial) return;

    // Mesh must have valid geometry and standard material
    if (!o.geometry || !o.material) return;
    if (Array.isArray(o.material)) return; // skip multi-material meshes

    candidates.push(o);
  });

  // Group candidate meshes by material + shadow flags
  const buckets = new Map();
  candidates.forEach((mesh) => {
    const key = `${mesh.material.uuid}_${mesh.castShadow ? 1 : 0}_${mesh.receiveShadow ? 1 : 0}`;
    if (!buckets.has(key)) {
      buckets.set(key, {
        material: mesh.material,
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
        meshes: []
      });
    }
    buckets.get(key).meshes.push(mesh);
  });

  const mergedMeshes = [];

  buckets.forEach((bucket) => {
    if (bucket.meshes.length < 2) return;

    const geometries = [];
    const meshesToRemove = [];

    bucket.meshes.forEach((mesh) => {
      // Clone geometry
      let geom = mesh.geometry.clone();

      // Convert to non-indexed for consistent attribute topology across geometries
      if (geom.index) {
        geom = geom.toNonIndexed();
      }

      // Compute relative transform to group
      const relMatrix = new THREE.Matrix4().multiplyMatrices(invGroupMatrix, mesh.matrixWorld);
      geom.applyMatrix4(relMatrix);

      // Ensure vertex normals exist
      if (!geom.attributes.normal) {
        geom.computeVertexNormals();
      }

      // Ensure UVs exist if another geometry has them to prevent merge mismatch
      if (!geom.attributes.uv && geom.attributes.position) {
        const uvs = new Float32Array(geom.attributes.position.count * 2);
        geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      }

      geometries.push(geom);
      meshesToRemove.push(mesh);
    });

    try {
      const mergedGeom = BufferGeometryUtils.mergeGeometries(geometries, false);
      if (mergedGeom) {
        const mergedMesh = new THREE.Mesh(mergedGeom, bucket.material);
        mergedMesh.castShadow = bucket.castShadow;
        mergedMesh.receiveShadow = bucket.receiveShadow;
        mergedMesh.name = `merged_${bucket.material.name || bucket.material.type}`;

        group.add(mergedMesh);
        mergedMeshes.push(mergedMesh);

        // Remove old meshes and dispose individual cloned & original geometries
        meshesToRemove.forEach((oldMesh) => {
          if (oldMesh.parent) {
            oldMesh.parent.remove(oldMesh);
          }
          oldMesh.geometry.dispose();
        });

        // Register merged geometry for cleanup
        if (ctx && typeof ctx.addDisposer === 'function') {
          ctx.addDisposer(() => mergedGeom.dispose());
        }
      }
    } catch (err) {
      console.warn('[mergeStaticByMaterial] Merge failed for material:', bucket.material.uuid, err);
      // Clean up cloned geometries on error
      geometries.forEach((g) => g.dispose());
    }
  });

  return mergedMeshes;
}
