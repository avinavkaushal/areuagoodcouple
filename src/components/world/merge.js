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
    if (!o.visible) return; // preserve hidden state
    if (o.children && o.children.length > 0) return; // don't drop child objects

    candidates.push(o);
  });

  // Group candidate meshes by material + shadow flags + layer/renderOrder
  const buckets = new Map();
  candidates.forEach((mesh) => {
    const layerMask = mesh.layers?.mask ?? 1;
    const renderOrder = mesh.renderOrder ?? 0;
    const key = `${mesh.material.uuid}_${mesh.castShadow ? 1 : 0}_${mesh.receiveShadow ? 1 : 0}_${layerMask}_${renderOrder}`;
    if (!buckets.has(key)) {
      buckets.set(key, {
        material: mesh.material,
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
        layerMask,
        renderOrder,
        meshes: []
      });
    }
    buckets.get(key).meshes.push(mesh);
  });

  const mergedMeshes = [];
  const geometriesToDispose = new Set();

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
        if (mergedMesh.layers) mergedMesh.layers.mask = bucket.layerMask;
        mergedMesh.renderOrder = bucket.renderOrder;
        mergedMesh.name = `merged_${bucket.material.name || bucket.material.type}`;

        group.add(mergedMesh);
        mergedMeshes.push(mergedMesh);

        // Remove old meshes and queue non-shared geometries for safe disposal
        meshesToRemove.forEach((oldMesh) => {
          if (oldMesh.parent) {
            oldMesh.parent.remove(oldMesh);
          }
          if (!oldMesh.userData?.sharedGeo && oldMesh.geometry) {
            geometriesToDispose.add(oldMesh.geometry);
          }
        });

        // Register merged geometry for cleanup
        if (ctx && typeof ctx.addDisposer === 'function') {
          ctx.addDisposer(() => mergedGeom.dispose());
        }
      } else {
        geometries.forEach((g) => g.dispose());
        if (ctx?.debug) {
          console.warn('[mergeStaticByMaterial] Merge returned null for material:', bucket.material.uuid);
        }
      }
    } catch (err) {
      console.warn('[mergeStaticByMaterial] Merge failed for material:', bucket.material.uuid, err);
      // Clean up cloned geometries on error
      geometries.forEach((g) => g.dispose());
    }
  });

  // Dispose only geometries no longer referenced by any remaining mesh in the scene/group
  if (geometriesToDispose.size > 0) {
    const searchRoot = ctx?.scene || group;
    const liveGeos = new Set();
    searchRoot.traverse((o) => {
      if (o.geometry) liveGeos.add(o.geometry);
    });
    geometriesToDispose.forEach((g) => {
      if (!liveGeos.has(g)) {
        g.dispose();
      }
    });
  }

  return mergedMeshes;
}
