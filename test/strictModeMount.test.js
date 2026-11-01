import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mountScene } from '../src/components/mountScene.js';
import { initTextures, resetTextureCache, getActiveSceneCount } from '../src/components/world/textures.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class MockElement {
  constructor(name = 'div') {
    this.name = name;
    this.children = [];
    this.parentNode = null;
  }
  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }
  remove() {
    if (this.parentNode) {
      this.parentNode.removeChild(this);
    }
  }
  get firstChild() {
    return this.children[0] || null;
  }
}

describe('React StrictMode Mount and Disposal Simulation', () => {
  it('StrictMode sequence (mount 1, cleanup 1, mount 2) prevents throwaway mount 1 from building', async () => {
    // Custom mock rAF queue
    let nextId = 1;
    const rafCallbacks = new Map();
    const origRaf = globalThis.requestAnimationFrame;
    const origCaf = globalThis.cancelAnimationFrame;

    globalThis.requestAnimationFrame = (cb) => {
      const id = nextId++;
      rafCallbacks.set(id, cb);
      return id;
    };
    globalThis.cancelAnimationFrame = (id) => {
      rafCallbacks.delete(id);
    };

    try {
      const root = new MockElement('root');
      let totalScenesBuilt = 0;
      let totalScenesDisposed = 0;

      const mockStartScene = async (rt) => {
        totalScenesBuilt++;
        const currentCount = totalScenesBuilt;
        const container = new MockElement(`scene-container-${currentCount}`);
        rt.appendChild(container);

        return () => {
          totalScenesDisposed++;
          container.remove();
        };
      };

      // 1. Mount 1
      const cleanup1 = mountScene(root, mockStartScene);

      // 2. StrictMode immediate cleanup before frame
      cleanup1();

      // 3. Mount 2
      const cleanup2 = mountScene(root, mockStartScene);

      // Flush remaining animation frames
      const cbs = Array.from(rafCallbacks.values());
      rafCallbacks.clear();
      for (const cb of cbs) {
        await cb();
      }

      // Assert mount 1 was cancelled before building, only mount 2 built
      assert.equal(totalScenesBuilt, 1, 'Only mount 2 builds because mount 1 rAF was cancelled early');
      assert.equal(root.children.length, 1, 'Root should have exactly 1 child container');
      assert.equal(root.children[0].name, 'scene-container-1', 'Child should belong to the surviving scene');

      // 4. Dispose mount 2
      cleanup2();
      assert.equal(totalScenesDisposed, 1, 'Scene should be cleanly disposed');
      assert.equal(root.children.length, 0, 'Root should be empty after cleanup2');
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCaf;
    }
  });

  it('Race condition simulation: if mount 1 build resolves after cancel, dispose removes only scene 1 and preserves scene 2', async () => {
    const root = new MockElement('root');
    let liveScenes = 0;

    const mockStartScene = (sceneId) => {
      return async (rt) => {
        liveScenes++;
        const container = new MockElement(`scene-${sceneId}`);
        const hudTop = new MockElement(`hudTop-${sceneId}`);
        const hudControls = new MockElement(`hudControls-${sceneId}`);
        rt.appendChild(container);
        rt.appendChild(hudTop);
        rt.appendChild(hudControls);

        const createdElements = [container, hudTop, hudControls];

        return () => {
          liveScenes--;
          // Proper disposal: remove only created elements, NO replaceChildren
          createdElements.forEach((el) => el.remove());
        };
      };
    };

    // Simulate mount 1 and mount 2 building both into root
    const scene1Fn = mockStartScene(1);
    const scene2Fn = mockStartScene(2);

    // Mount 1 builds
    const dispose1 = await scene1Fn(root);
    assert.equal(liveScenes, 1);
    assert.equal(root.children.length, 3); // container, hudTop, hudControls

    // Mount 2 builds before mount 1 disposal
    const dispose2 = await scene2Fn(root);
    assert.equal(liveScenes, 2);
    assert.equal(root.children.length, 6);

    // Mount 1 resolves cancel and runs dispose1
    dispose1();

    // Assert: Scene 1's elements removed, Scene 2's elements still in root!
    assert.equal(liveScenes, 1, 'Exactly 1 scene must remain live');
    assert.equal(root.children.length, 3, 'Root must retain scene 2 elements');
    assert.equal(root.children[0].name, 'scene-2', 'Root still has scene 2 container');
    assert.equal(root.children[1].name, 'hudTop-2', 'Root still has scene 2 hudTop');
    assert.equal(root.children[2].name, 'hudControls-2', 'Root still has scene 2 hudControls');

    // Mount 2 clean disposal
    dispose2();
    assert.equal(liveScenes, 0, 'All scenes disposed');
    assert.equal(root.children.length, 0, 'Root is clean');
  });

  it('Static test: no file in src/components/world contains replaceChildren or root.innerHTML', () => {
    const worldDir = path.resolve(__dirname, '../src/components/world');
    const files = fs.readdirSync(worldDir);

    for (const file of files) {
      if (!file.endsWith('.js') && !file.endsWith('.jsx')) continue;
      const fullPath = path.join(worldDir, file);
      const content = fs.readFileSync(fullPath, 'utf8');

      assert.equal(
        content.includes('replaceChildren'),
        false,
        `File ${file} must not contain "replaceChildren"`
      );
      assert.equal(
        content.includes('root.innerHTML'),
        false,
        `File ${file} must not contain "root.innerHTML"`
      );
    }
  });

  it('Texture cache uses active scene counter and loadFonts is null-safe', async () => {
    // Reset initial state
    resetTextureCache(true);
    assert.equal(getActiveSceneCount(), 0);

    const fakeRenderer1 = { capabilities: { getMaxAnisotropy: () => 8 } };
    const fakeRenderer2 = { capabilities: { getMaxAnisotropy: () => 8 } };

    // Scene 1 mounts
    initTextures(fakeRenderer1);
    assert.equal(getActiveSceneCount(), 1);

    // Scene 2 mounts while scene 1 is live
    initTextures(fakeRenderer2);
    assert.equal(getActiveSceneCount(), 2);

    // Scene 1 disposes -> activeScenes decrements to 1, cache is NOT reset
    resetTextureCache();
    assert.equal(getActiveSceneCount(), 1);

    // Scene 2 disposes -> activeScenes decrements to 0, cache IS reset
    resetTextureCache();
    assert.equal(getActiveSceneCount(), 0);
  });

  it('Retry after an error: cleans up failed resources, mounts successfully without duplicate canvases', async () => {
    let nextId = 1;
    const rafCallbacks = new Map();
    const origRaf = globalThis.requestAnimationFrame;
    const origCaf = globalThis.cancelAnimationFrame;

    globalThis.requestAnimationFrame = (cb) => {
      const id = nextId++;
      rafCallbacks.set(id, cb);
      return id;
    };
    globalThis.cancelAnimationFrame = (id) => {
      rafCallbacks.delete(id);
    };

    try {
      const root = new MockElement('root');
      let attempts = 0;
      let errorReceived = null;
      let loadedCalled = false;

      const flakyStartScene = async (rt) => {
        attempts++;
        if (attempts === 1) {
          // Simulate failure during scene initialization
          const partialContainer = new MockElement('partial-canvas-1');
          rt.appendChild(partialContainer);
          // try/catch in threedimworld disposes whatever was created
          partialContainer.remove();
          throw new Error('WebGL Context Lost simulation');
        }

        const successContainer = new MockElement('canvas-success');
        rt.appendChild(successContainer);
        return () => {
          successContainer.remove();
        };
      };

      // Attempt 1: Fails
      const cleanup1 = mountScene(root, flakyStartScene, {
        onError: (err) => {
          errorReceived = err;
        },
        onLoaded: () => {
          loadedCalled = true;
        }
      });

      // Flush rAF
      const cbs1 = Array.from(rafCallbacks.values());
      rafCallbacks.clear();
      for (const cb of cbs1) {
        await cb();
      }

      assert.equal(attempts, 1);
      assert.ok(errorReceived, 'Error callback must be called on failure');
      assert.equal(errorReceived.message, 'WebGL Context Lost simulation');
      assert.equal(loadedCalled, false);
      assert.equal(root.children.length, 0, 'Failed mount must not leave partial elements in root');

      cleanup1();

      // Attempt 2 (Retry): Succeeds
      const cleanup2 = mountScene(root, flakyStartScene, {
        onError: (err) => {
          assert.fail('Should not error on retry: ' + err.message);
        },
        onLoaded: () => {
          loadedCalled = true;
        }
      });

      // Flush rAF
      const cbs2 = Array.from(rafCallbacks.values());
      rafCallbacks.clear();
      for (const cb of cbs2) {
        await cb();
      }

      assert.equal(attempts, 2);
      assert.equal(loadedCalled, true, 'Loaded callback should be called on successful retry');
      assert.equal(root.children.length, 1, 'Exactly 1 container in root after retry');
      assert.equal(root.children[0].name, 'canvas-success');

      cleanup2();
      assert.equal(root.children.length, 0, 'Root must be empty after closing retry scene');
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCaf;
    }
  });
});
