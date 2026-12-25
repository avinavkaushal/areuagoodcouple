import * as THREE from 'three';

export function setupUI(ctx) {
  const { scene, camera, controls, root } = ctx;

  const createdElements = [];

  const style = document.createElement('style');
  createdElements.push(style);
  style.textContent = `
    .env3d-root { user-select: none; font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; }
    .env3d-root #canvas-container, .env3d-root .canvas-container { width: 100%; height: 100%; position: relative; }

    /* Top Branding Badge */
    .env3d-root .hud-key-badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: rgba(255, 255, 255, 0.22);
      border: 1px solid rgba(255, 255, 255, 0.38);
      border-radius: 4px;
      padding: 1px 6px;
      font-size: 11px;
      font-weight: 700;
      font-family: inherit;
      line-height: 1.2;
      margin-left: 4px;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
    }

    /* Full-screen HUD controls overlay (transparent to pointer events) */
    .env3d-root .hud-controls {
      position: absolute; inset: 0; pointer-events: none; z-index: 10;
    }

    /* 1. SEPARATED 3-WAY SEGMENTED SWITCH (Bottom-Left) [ Orbit | Fly | Walk ] */
    .env3d-root .hud-mode-container {
      position: absolute; bottom: 22px; left: 20px;
      pointer-events: auto; z-index: 20;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 3px;
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.12) 0%, rgba(249, 115, 22, 0.16) 100%), rgba(2, 26, 84, 0.45);
      backdrop-filter: blur(12px) saturate(140%);
      -webkit-backdrop-filter: blur(12px) saturate(140%);
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 9999px;
      box-shadow: 0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.25);
    }
    .env3d-root .hud-btn-mode {
      background: transparent;
      border: 1px solid transparent;
      border-radius: 9999px;
      padding: 8px 14px;
      color: #fed7aa;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 0.4px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      box-shadow: none;
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
      user-select: none;
      -webkit-user-select: none;
    }
    .env3d-root .hud-btn-mode:hover {
      background: rgba(255, 255, 255, 0.14);
      color: #ffffff;
      transform: translateY(-1px);
    }
    .env3d-root .hud-btn-mode:active {
      transform: translateY(0);
    }
    .env3d-root .hud-btn-mode.active,
    .env3d-root .hud-btn-mode.is-walking {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.28) 0%, rgba(249, 115, 22, 0.60) 50%, rgba(194, 65, 12, 0.75) 100%), rgba(2, 26, 84, 0.35);
      border-color: rgba(253, 186, 116, 0.70);
      color: #ffffff;
      box-shadow: 0 4px 16px -2px rgba(234, 88, 12, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.65), inset 0 -4px 8px -2px rgba(255, 237, 213, 0.60);
      filter: brightness(1.08);
      transform: none;
    }
    @media (max-width: 1400px) {
      .env3d-root .hud-mode-label {
        display: none;
      }
      .env3d-root .hud-btn-mode {
        padding: 8px 11px;
      }
    }
    .env3d-root .hud-controls.is-flying .hud-menu-container {
      display: block;
    }
    .env3d-root .hud-controls.is-flying ~ .hud-walk-hint,
    .env3d-root .hud-controls.is-flying .hud-walk-hint {
      display: none !important;
    }

    /* 4. FLIGHT HINT PILL (Bottom-Center, ABOVE contextual actions) */
    .env3d-root .hud-fly-hint {
      position: absolute;
      bottom: 124px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 24;
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 7px 18px;
      max-width: min(92vw, 680px);
      box-sizing: border-box;
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.16) 0%, rgba(249, 115, 22, 0.22) 100%), rgba(2, 26, 84, 0.65);
      backdrop-filter: blur(12px) saturate(140%);
      -webkit-backdrop-filter: blur(12px) saturate(140%);
      border: 1px solid rgba(255, 255, 255, 0.20);
      border-radius: 9999px;
      box-shadow: 0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.35);
      color: #fed7aa;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.3px;
      white-space: nowrap;
      user-select: none;
      -webkit-user-select: none;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.35s ease, transform 0.35s ease;
    }
    @media (max-width: 600px) {
      .env3d-root .hud-fly-hint {
        white-space: normal;
        text-align: center;
        flex-wrap: wrap;
        justify-content: center;
        border-radius: 18px;
        padding: 6px 12px;
        font-size: 11px;
        line-height: 1.35;
        gap: 3px;
        bottom: 110px;
      }
      .env3d-root .hud-fly-hint-divider {
        display: none;
      }
    }
    .env3d-root .hud-fly-hint.visible {
      opacity: 1;
    }
    .env3d-root .hud-fly-hint-icon {
      font-size: 13px;
    }
    .env3d-root .hud-fly-hint-speed {
      color: #ffffff;
      font-weight: 700;
      background: rgba(249, 115, 22, 0.40);
      padding: 1px 6px;
      border-radius: 6px;
      border: 1px solid rgba(253, 186, 116, 0.45);
    }

    /* 2. CONTEXTUAL SPARK LOVE BUTTON (Bottom-Center, appears ONLY when near couple) */
    .env3d-root .hud-love-container {
      position: absolute; bottom: 22px; left: 50%;
      transform: translateX(-50%);
      pointer-events: auto; z-index: 25;
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .env3d-root .hud-love-container .hud-btn,
    .env3d-root .hud-btn.love,
    .env3d-root .hud-btn.gate-action,
    .env3d-root .hud-btn.vinyl-action,
    .env3d-root .hud-btn.animal-action {
      white-space: nowrap;
      min-width: max-content;
      flex-shrink: 0;
    }
    .env3d-root .hud-btn.love {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.22) 0%, rgba(249, 115, 22, 0.34) 100%), rgba(2, 26, 84, 0.35);
      backdrop-filter: blur(8px) saturate(140%);
      -webkit-backdrop-filter: blur(8px) saturate(140%);
      border: 1px solid rgba(255, 255, 255, 0.22);
      color: #ffffff;
      padding: 11px 22px; border-radius: 9999px;
      font-size: 13.5px; font-weight: 700; letter-spacing: 0.4px;
      white-space: nowrap; min-width: max-content;
      cursor: pointer;
      display: flex; align-items: center; gap: 8px;
      box-shadow: 0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.40), inset 0 -7px 12px -6px rgba(249, 115, 22, 0.40);
      opacity: 0; visibility: hidden; pointer-events: none;
      transform: translateY(12px) scale(0.92);
      transition: opacity 0.3s cubic-bezier(0.16, 1, 0.3, 1),
                  transform 0.3s cubic-bezier(0.16, 1, 0.3, 1),
                  box-shadow 0.22s ease,
                  filter 0.22s ease,
                  visibility 0.3s ease;
      user-select: none;
      -webkit-user-select: none;
    }
    .env3d-root .hud-btn.love:hover {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.28) 0%, rgba(249, 115, 22, 0.42) 100%), rgba(2, 26, 84, 0.40);
      border-color: rgba(255, 255, 255, 0.32);
      color: #ffffff;
      filter: brightness(1.14);
    }
    .env3d-root .hud-btn.love.visible {
      opacity: 1; visibility: visible; pointer-events: auto;
      transform: translateY(0) scale(1);
      animation: hudLovePulse 2.2s infinite ease-in-out;
    }
    @keyframes hudLovePulse {
      0%, 100% {
        box-shadow: 0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.45), inset 0 -7px 12px -6px rgba(249, 115, 22, 0.45), 0 0 18px rgba(249, 115, 22, 0.40);
      }
      50% {
        box-shadow: 0 20px 48px -8px rgba(234, 88, 12, 0.65), inset 0 1px 0 rgba(255, 255, 255, 0.70), inset 0 -9px 16px -6px rgba(255, 237, 213, 0.75), 0 0 28px rgba(251, 146, 60, 0.70);
      }
    }

    /* Contextual Counter Gate Button (appears ONLY when near counter gate) */
    .env3d-root .hud-btn.gate-action {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.20) 0%, rgba(249, 115, 22, 0.28) 100%), rgba(2, 26, 84, 0.30);
      backdrop-filter: blur(8px) saturate(140%);
      -webkit-backdrop-filter: blur(8px) saturate(140%);
      border: 1px solid rgba(255, 255, 255, 0.20);
      color: #fed7aa;
      padding: 11px 22px; border-radius: 9999px;
      font-size: 13.5px; font-weight: 700; letter-spacing: 0.4px;
      white-space: nowrap; min-width: max-content;
      cursor: pointer;
      display: flex; align-items: center; gap: 8px;
      box-shadow: 0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.35), inset 0 -7px 12px -6px rgba(249, 115, 22, 0.30);
      opacity: 0; visibility: hidden; pointer-events: none;
      transform: translateY(12px) scale(0.92);
      transition: opacity 0.3s cubic-bezier(0.16, 1, 0.3, 1),
                  transform 0.3s cubic-bezier(0.16, 1, 0.3, 1),
                  box-shadow 0.22s ease,
                  filter 0.22s ease,
                  visibility 0.3s ease;
      user-select: none;
      -webkit-user-select: none;
    }
    .env3d-root .hud-btn.gate-action:hover {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.26) 0%, rgba(249, 115, 22, 0.38) 100%), rgba(2, 26, 84, 0.35);
      border-color: rgba(255, 255, 255, 0.30);
      color: #ffffff;
      filter: brightness(1.12);
    }
    .env3d-root .hud-btn.gate-action.visible {
      opacity: 1; visibility: visible; pointer-events: auto;
      transform: translateY(0) scale(1);
    }
    .env3d-root .hud-btn.gate-action.active {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.28) 0%, rgba(249, 115, 22, 0.60) 50%, rgba(194, 65, 12, 0.75) 100%), rgba(2, 26, 84, 0.35);
      border-color: rgba(253, 186, 116, 0.70);
      color: #ffffff;
      box-shadow: 0 16px 40px -6px rgba(234, 88, 12, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.65), inset 0 -9px 14px -6px rgba(255, 237, 213, 0.70);
    }

    /* Contextual Vinyl Player Button (appears ONLY when near vinyl turntable) */
    .env3d-root .hud-btn.vinyl-action {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.20) 0%, rgba(249, 115, 22, 0.28) 100%), rgba(2, 26, 84, 0.30);
      backdrop-filter: blur(8px) saturate(140%);
      -webkit-backdrop-filter: blur(8px) saturate(140%);
      border: 1px solid rgba(255, 255, 255, 0.20);
      color: #fed7aa;
      padding: 11px 22px; border-radius: 9999px;
      font-size: 13.5px; font-weight: 700; letter-spacing: 0.4px;
      white-space: nowrap; min-width: max-content;
      cursor: pointer;
      display: flex; align-items: center; gap: 8px;
      box-shadow: 0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.35), inset 0 -7px 12px -6px rgba(249, 115, 22, 0.30);
      opacity: 0; visibility: hidden; pointer-events: none;
      transform: translateY(12px) scale(0.92);
      transition: opacity 0.3s cubic-bezier(0.16, 1, 0.3, 1),
                  transform 0.3s cubic-bezier(0.16, 1, 0.3, 1),
                  box-shadow 0.22s ease,
                  filter 0.22s ease,
                  visibility 0.3s ease;
      user-select: none;
      -webkit-user-select: none;
    }
    .env3d-root .hud-btn.vinyl-action:hover {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.26) 0%, rgba(249, 115, 22, 0.38) 100%), rgba(2, 26, 84, 0.35);
      border-color: rgba(255, 255, 255, 0.30);
      color: #ffffff;
      filter: brightness(1.12);
    }
    .env3d-root .hud-btn.vinyl-action.visible {
      opacity: 1; visibility: visible; pointer-events: auto;
      transform: translateY(0) scale(1);
    }
    .env3d-root .hud-btn.vinyl-action.active {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.28) 0%, rgba(249, 115, 22, 0.60) 50%, rgba(194, 65, 12, 0.75) 100%), rgba(2, 26, 84, 0.35);
      border-color: rgba(253, 186, 116, 0.70);
      color: #ffffff;
      box-shadow: 0 16px 40px -6px rgba(234, 88, 12, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.65), inset 0 -9px 14px -6px rgba(255, 237, 213, 0.70);
    }

    /* Contextual Animal Pet/Purr Button (appears ONLY when near an animal) */
    .env3d-root .hud-btn.animal-action {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.20) 0%, rgba(249, 115, 22, 0.28) 100%), rgba(2, 26, 84, 0.30);
      backdrop-filter: blur(8px) saturate(140%);
      -webkit-backdrop-filter: blur(8px) saturate(140%);
      border: 1px solid rgba(255, 255, 255, 0.20);
      color: #fed7aa;
      padding: 11px 22px; border-radius: 9999px;
      font-size: 13.5px; font-weight: 700; letter-spacing: 0.4px;
      white-space: nowrap; min-width: max-content;
      cursor: pointer;
      display: flex; align-items: center; gap: 8px;
      box-shadow: 0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.35), inset 0 -7px 12px -6px rgba(249, 115, 22, 0.30);
      opacity: 0; visibility: hidden; pointer-events: none;
      transform: translateY(12px) scale(0.92);
      transition: opacity 0.3s cubic-bezier(0.16, 1, 0.3, 1),
                  transform 0.3s cubic-bezier(0.16, 1, 0.3, 1),
                  box-shadow 0.22s ease,
                  filter 0.22s ease,
                  visibility 0.3s ease;
      user-select: none;
      -webkit-user-select: none;
    }
    .env3d-root .hud-btn.animal-action:hover {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.26) 0%, rgba(249, 115, 22, 0.38) 100%), rgba(2, 26, 84, 0.35);
      border-color: rgba(255, 255, 255, 0.30);
      color: #ffffff;
      filter: brightness(1.12);
    }
    .env3d-root .hud-btn.animal-action.visible {
      opacity: 1; visibility: visible; pointer-events: auto;
      transform: translateY(0) scale(1);
    }
    .env3d-root .hud-btn.animal-action.active {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.28) 0%, rgba(249, 115, 22, 0.60) 50%, rgba(194, 65, 12, 0.75) 100%), rgba(2, 26, 84, 0.35);
      border-color: rgba(253, 186, 116, 0.70);
      color: #ffffff;
      box-shadow: 0 16px 40px -6px rgba(234, 88, 12, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.65), inset 0 -9px 14px -6px rgba(255, 237, 213, 0.70);
    }

    /* 3. SLEEK MENU SYSTEM (Bottom-Right) */
    .env3d-root .hud-menu-container {
      position: absolute; bottom: 22px; right: 20px;
      pointer-events: auto; z-index: 20;
    }
    .env3d-root .hud-controls.is-walking .hud-menu-container {
      display: none !important;
    }
    .env3d-root .hud-menu-trigger {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.20) 0%, rgba(249, 115, 22, 0.28) 100%), rgba(2, 26, 84, 0.30);
      backdrop-filter: blur(8px) saturate(140%);
      -webkit-backdrop-filter: blur(8px) saturate(140%);
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 9999px;
      padding: 10px 18px;
      color: #ffffff;
      font-size: 13px; font-weight: 600;
      cursor: pointer;
      display: flex; align-items: center; gap: 8px;
      box-shadow: 0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.35), inset 0 -7px 12px -6px rgba(249, 115, 22, 0.30);
      transition: all 0.22s cubic-bezier(0.16, 1, 0.3, 1);
      user-select: none;
      -webkit-user-select: none;
    }
    .env3d-root .hud-menu-trigger:hover,
    .env3d-root .hud-menu-container.open .hud-menu-trigger {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.26) 0%, rgba(249, 115, 22, 0.40) 100%), rgba(2, 26, 84, 0.38);
      border-color: rgba(253, 186, 116, 0.60);
      color: #ffffff;
      transform: translateY(-2px);
      box-shadow: 0 18px 44px -8px rgba(0, 2, 14, 0.85), inset 0 1px 0 rgba(255, 255, 255, 0.55), inset 0 -9px 14px -6px rgba(249, 115, 22, 0.55);
      filter: brightness(1.12);
    }
    .env3d-root .hud-menu-arrow {
      font-size: 11px;
      transition: transform 0.25s ease;
    }
    .env3d-root .hud-menu-container.open .hud-menu-arrow {
      transform: rotate(180deg);
    }

    /* Floating Menu Dropdown Card */
    .env3d-root .hud-menu-card {
      position: absolute; bottom: calc(100% + 12px); right: 0;
      width: 290px;
      background: rgba(2, 26, 84, 0.35);
      backdrop-filter: blur(12px) saturate(140%);
      -webkit-backdrop-filter: blur(12px) saturate(140%);
      border: 1px solid rgba(255, 255, 255, 0.16);
      border-radius: 18px;
      padding: 14px;
      box-shadow: 0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.20);
      opacity: 0; visibility: hidden; pointer-events: none;
      transform: translateY(10px) scale(0.96);
      transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1);
      display: flex; flex-direction: column; gap: 6px;
    }
    .env3d-root .hud-menu-container.open .hud-menu-card {
      opacity: 1; visibility: visible; pointer-events: auto;
      transform: translateY(0) scale(1);
    }
    .env3d-root .hud-menu-section-title {
      font-size: 10.5px; font-weight: 700; color: #fdba74;
      letter-spacing: 0.8px; text-transform: uppercase;
      padding: 4px 8px 2px 8px; opacity: 0.90;
    }
    .env3d-root .hud-menu-presets,
    .env3d-root .hud-menu-actions {
      display: flex; flex-direction: column; gap: 4px;
    }
    .env3d-root .hud-menu-divider {
      height: 1px; background: rgba(255, 255, 255, 0.12); margin: 6px 4px;
    }

    /* Common Button within Menu */
    .env3d-root .hud-btn {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.12) 0%, rgba(249, 115, 22, 0.16) 100%), rgba(2, 26, 84, 0.25);
      backdrop-filter: blur(6px) saturate(130%);
      -webkit-backdrop-filter: blur(6px) saturate(130%);
      color: rgba(255, 255, 255, 0.85);
      border: 1px solid rgba(255, 255, 255, 0.14); padding: 8px 14px;
      border-radius: 9999px; font-size: 12.5px; font-weight: 600; cursor: pointer;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25), inset 0 -5px 10px -5px rgba(249, 115, 22, 0.25);
      transition: all 0.18s ease; text-align: left;
      display: flex; align-items: center; gap: 8px;
      user-select: none;
      -webkit-user-select: none;
    }
    .env3d-root .hud-btn:hover {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.20) 0%, rgba(249, 115, 22, 0.30) 100%), rgba(2, 26, 84, 0.35);
      border-color: rgba(251, 146, 60, 0.45); color: #fff;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.45), inset 0 -7px 12px -6px rgba(249, 115, 22, 0.45);
      transform: translateX(3px);
      filter: brightness(1.10);
    }
    .env3d-root .hud-btn.active {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.28) 0%, rgba(249, 115, 22, 0.60) 50%, rgba(194, 65, 12, 0.75) 100%), rgba(2, 26, 84, 0.35);
      border-color: rgba(253, 186, 116, 0.70); color: #fff;
      box-shadow: 0 8px 24px -4px rgba(234, 88, 12, 0.50), inset 0 1px 0 rgba(255, 255, 255, 0.65), inset 0 -7px 12px -6px rgba(255, 237, 213, 0.65);
      font-weight: 700;
    }
    .env3d-root .hud-btn.gate {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.12) 0%, rgba(249, 115, 22, 0.16) 100%), rgba(2, 26, 84, 0.25);
      border-color: rgba(255, 255, 255, 0.16);
      color: #fed7aa;
    }
    .env3d-root .hud-btn.gate:hover {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.20) 0%, rgba(249, 115, 22, 0.30) 100%), rgba(2, 26, 84, 0.35);
      border-color: rgba(251, 146, 60, 0.45); color: #fff;
    }

    /* Dedicated Close Button on 3D Viewport */
    .env3d-root .hud-btn-close {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.20) 0%, rgba(249, 115, 22, 0.28) 100%), rgba(2, 26, 84, 0.30);
      backdrop-filter: blur(8px) saturate(140%);
      -webkit-backdrop-filter: blur(8px) saturate(140%);
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 9999px;
      color: #fff;
      padding: 8px 18px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      box-shadow: 0 16px 40px -8px rgba(0, 2, 14, 0.75), inset 0 1px 0 rgba(255, 255, 255, 0.35), inset 0 -7px 12px -6px rgba(249, 115, 22, 0.30);
      transition: all 0.22s cubic-bezier(0.16, 1, 0.3, 1);
      display: inline-flex;
      align-items: center;
      gap: 6px;
      user-select: none;
      -webkit-user-select: none;
    }
    .env3d-root .hud-btn-close:hover {
      background: linear-gradient(180deg, rgba(255, 255, 255, 0.26) 0%, rgba(249, 115, 22, 0.38) 100%), rgba(2, 26, 84, 0.35);
      border-color: rgba(255, 255, 255, 0.30);
      box-shadow: 0 18px 44px -8px rgba(0, 2, 14, 0.85), inset 0 1px 0 rgba(255, 255, 255, 0.55), inset 0 -9px 14px -6px rgba(249, 115, 22, 0.55);
      transform: translateY(-2px);
      filter: brightness(1.12);
    }
    .env3d-root .hud-btn-close:active {
      transform: translateY(0);
      filter: brightness(1.05);
    }

    .env3d-root .hud-btn:focus-visible,
    .env3d-root .hud-btn-mode:focus-visible,
    .env3d-root .hud-menu-trigger:focus-visible,
    .env3d-root .hud-btn-close:focus-visible {
      outline: none;
      box-shadow: 0 0 0 2px rgba(249, 115, 22, 0.85), 0 0 0 4px rgba(2, 26, 84, 0.6), inset 0 1px 0 rgba(255, 255, 255, 0.40);
    }
  `;
  document.head.appendChild(style);

  // Master HUD controls container
  const hudControls = document.createElement('div');
  hudControls.className = 'hud-controls';
  root.appendChild(hudControls);
  createdElements.push(hudControls);

  // 1. Dedicated 3-Way Mode Switch Container (Bottom-Left) [ Orbit | Fly | Walk ]
  const hudModeContainer = document.createElement('div');
  hudModeContainer.className = 'hud-mode-container';
  hudControls.appendChild(hudModeContainer);
  ctx.hudModeContainer = hudModeContainer;

  // Segment 1: Orbit
  const btnOrbit = document.createElement('button');
  btnOrbit.className = 'hud-btn hud-btn-mode hud-segment-orbit active';
  btnOrbit.setAttribute('title', 'Orbit Camera');
  btnOrbit.setAttribute('aria-label', 'Orbit');
  btnOrbit.innerHTML = '<span class="hud-mode-icon">🌐</span> <span class="hud-mode-label">Orbit</span>';
  if (!btnOrbit.firstChild) {
    btnOrbit.textContent = '🌐 Orbit';
  }
  btnOrbit.addEventListener('click', (e) => {
    e.stopPropagation();
    if (typeof btnOrbit.blur === 'function') btnOrbit.blur();
    if (ctx.audio?.playClick) ctx.audio.playClick();
    if (typeof ctx.requestMode === 'function') {
      ctx.requestMode('orbit');
    }
  });
  hudModeContainer.appendChild(btnOrbit);
  createdElements.push(btnOrbit);
  ctx.btnOrbit = btnOrbit;

  // Segment 2: Fly (Coarse pointer / touch guard: don't render fly segment for coarse pointers)
  const isCoarsePointer = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && Boolean(window.matchMedia('(pointer: coarse)').matches);
  let btnFly = null;
  if (!isCoarsePointer) {
    btnFly = document.createElement('button');
    btnFly.className = 'hud-btn hud-btn-mode hud-segment-fly';
    btnFly.setAttribute('title', 'Free Drone Fly Camera (WASD)');
    btnFly.setAttribute('aria-label', 'Fly');
    btnFly.innerHTML = '<span class="hud-mode-icon">🚁</span> <span class="hud-mode-label">Fly</span>';
    if (!btnFly.firstChild) {
      btnFly.textContent = '🚁 Fly';
    }
    btnFly.addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof btnFly.blur === 'function') btnFly.blur();
      if (ctx.audio?.playClick) ctx.audio.playClick();
      if (typeof ctx.requestMode === 'function') {
        const isFly = ctx.mode === 'fly' || Boolean(ctx.freecam?.isActive?.());
        ctx.requestMode(isFly ? 'orbit' : 'fly');
      }
    });
    hudModeContainer.appendChild(btnFly);
    createdElements.push(btnFly);
  }
  ctx.btnFly = btnFly;

  // Stop Space/Enter keydown from activating a focused mode segment while flying
  const onModeSegmentKeyDown = (e) => {
    if (e.code === 'Space' || e.code === 'Enter') {
      const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
      if (activeEl && (activeEl === btnOrbit || (btnFly && activeEl === btnFly) || activeEl.classList?.contains?.('hud-btn-mode'))) {
        if (typeof activeEl.blur === 'function') activeEl.blur();
        if (ctx.mode === 'fly' || ctx.freecam?.isActive?.()) {
          e.preventDefault?.();
        }
      }
    }
  };
  window.addEventListener('keydown', onModeSegmentKeyDown);
  ctx.addDisposer(() => {
    window.removeEventListener('keydown', onModeSegmentKeyDown);
  });

  // Flight hint pill at bottom-centre, ABOVE the contextual-action buttons
  const flyHintPill = document.createElement('div');
  flyHintPill.className = 'hud-fly-hint';
  flyHintPill.style.opacity = '0';
  flyHintPill.style.pointerEvents = 'none';

  const flyHintIcon = document.createElement('span');
  flyHintIcon.className = 'hud-fly-hint-icon';
  flyHintIcon.textContent = '🚁 ';
  flyHintPill.appendChild(flyHintIcon);

  const flyHintText = document.createElement('span');
  flyHintText.className = 'hud-fly-hint-text';
  flyHintText.textContent = 'WASD move • Space/C up/down • Shift boost • Wheel speed • Z/X roll • R level • Esc exit';
  flyHintPill.appendChild(flyHintText);

  const flyHintDivider = document.createElement('span');
  flyHintDivider.className = 'hud-fly-hint-divider';
  flyHintDivider.textContent = ' • ';
  flyHintPill.appendChild(flyHintDivider);

  const flyHintSpeed = document.createElement('span');
  flyHintSpeed.className = 'hud-fly-hint-speed';
  flyHintSpeed.textContent = '4.5 m/s';
  flyHintPill.appendChild(flyHintSpeed);

  hudControls.appendChild(flyHintPill);
  createdElements.push(flyHintPill);
  ctx.flyHintPill = flyHintPill;

  // 2. Contextual Spark Love Container (Bottom-Center)
  const hudLoveContainer = document.createElement('div');
  hudLoveContainer.className = 'hud-love-container';
  hudControls.appendChild(hudLoveContainer);

  // 3. Sleek Views & Actions Menu Container (Bottom-Right)
  const hudMenuContainer = document.createElement('div');
  hudMenuContainer.className = 'hud-menu-container';
  hudControls.appendChild(hudMenuContainer);

  const menuTrigger = document.createElement('button');
  menuTrigger.className = 'hud-menu-trigger';
  menuTrigger.innerHTML = `
    <span class="hud-menu-icon">📸</span>
    <span class="hud-menu-label">Dusk Kiosk & Broad Road</span>
    <span class="hud-menu-arrow">▾</span>
  `;
  hudMenuContainer.appendChild(menuTrigger);

  const menuCard = document.createElement('div');
  menuCard.className = 'hud-menu-card';
  hudMenuContainer.appendChild(menuCard);

  menuTrigger.addEventListener('click', (e) => {
    e.stopPropagation();
    if (ctx.audio?.playClick) ctx.audio.playClick();
    hudMenuContainer.classList.toggle('open');
  });

  // Close menu on document click outside
  const onDocClick = (e) => {
    if (hudMenuContainer.classList.contains('open') && !hudMenuContainer.contains(e.target)) {
      hudMenuContainer.classList.remove('open');
    }
  };
  document.addEventListener('click', onDocClick);

  // Dev/Performance overlay when URL has ?debug or ?perf
  const isDebug = typeof window !== 'undefined' && window.location && (window.location.search.includes('debug') || window.location.search.includes('perf'));
  let debugOverlay = null;
  if (isDebug) {
    debugOverlay = document.createElement('div');
    debugOverlay.className = 'hud-debug';
    debugOverlay.style.cssText = `
      position: absolute; top: 16px; right: 120px; z-index: 10;
      background: rgba(15, 12, 28, 0.88); backdrop-filter: blur(12px);
      border: 1px solid rgba(251, 146, 60, 0.4); border-radius: 12px;
      padding: 10px 14px; color: #fdba74; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 11px;
      line-height: 1.45; pointer-events: none; box-shadow: 0 4px 20px rgba(0,0,0,0.5);
      max-height: calc(100vh - 32px); overflow-y: auto; max-width: 480px;
    `;
    debugOverlay.innerHTML = 'Performance Monitor Initializing...';
    root.appendChild(debugOverlay);
    createdElements.push(debugOverlay);
  }

  // ==========================================
  // REAL 3D FLOATING HEARTS & ROMANTIC TABLE GLOW
  // ==========================================
  const hearts = [];
  const heartShape = new THREE.Shape();
  heartShape.moveTo(0, 0.2);
  heartShape.bezierCurveTo(0, 0.35, -0.35, 0.55, -0.65, 0.55);
  heartShape.bezierCurveTo(-1.1, 0.55, -1.1, 0.05, -1.1, 0.05);
  heartShape.bezierCurveTo(-1.1, -0.4, -0.7, -0.85, 0, -1.25);
  heartShape.bezierCurveTo(0.7, -0.85, 1.1, -0.4, 1.1, 0.05);
  heartShape.bezierCurveTo(1.1, 0.05, 1.1, 0.55, 0.65, 0.55);
  heartShape.bezierCurveTo(0.35, 0.55, 0, 0.35, 0, 0.2);

  const heartGeo = new THREE.ExtrudeGeometry(heartShape, {
    depth: 0.15,
    bevelEnabled: true,
    bevelSegments: 2,
    steps: 1,
    bevelSize: 0.04,
    bevelThickness: 0.04
  });
  heartGeo.scale(0.045, 0.045, 0.045);
  heartGeo.center(); // Right-side up: lobes on top, tip pointing down

  const heartMats = [0xf43f5e, 0xfb7185, 0xff2d55].map(
    (color) =>
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.35,
        emissive: color,
        emissiveIntensity: 0.85
      })
  );

  // Dynamic Camera Presets & World Anchor Points
  const sc = ctx.shopCenter || new THREE.Vector3(0, 1.5, -2.25);
  const ct = ctx.coupleTablePos || new THREE.Vector3(3.08, 0.88, 0.54 - 2.25);
  const rc = ctx.rightCounterPos || new THREE.Vector3(3.12, 0.84, 0.15 - 2.25);
  const ms = ctx.menuScreensPos || new THREE.Vector3(-0.98, 2.22, -2.39 - 2.25);
  const gp = ctx.gatePos || new THREE.Vector3(0.72, 0.52, 0.33 - 0.445 - 2.25);
  const vp = ctx.vinylPos || new THREE.Vector3(3.08, 0.88, -0.65 - 2.25);

  function spawnHearts() {
    if (ctx.audio?.playChime) {
      ctx.audio.playChime();
    }
    for (let i = 0; i < 12; i++) {
      const h = new THREE.Mesh(heartGeo, heartMats[i % heartMats.length]);
      h.position.set(
        ct.x + (Math.random() - 0.5) * 0.45,
        ct.y + 0.15 + Math.random() * 0.25,
        ct.z + (Math.random() - 0.5) * 0.55
      );
      h.rotation.set((Math.random() - 0.5) * 0.4, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.3);
      h.userData.vy = 0.009 + Math.random() * 0.009;
      h.userData.rotSpeed = 1.5 + Math.random() * 2.0;
      scene.add(h);
      hearts.push(h);
    }
  }
  const camPresets = [
    {
      label: 'Dusk Kiosk & Broad Road',
      icon: '🌅',
      pos: [sc.x + 0.5, 2.5, sc.z + 9.5],
      target: [sc.x + 0.3, 1.35, sc.z + 0.3]
    },
    {
      label: 'Couple, Specs & Cookies',
      icon: '👫',
      pos: [ct.x - 1.63, ct.y + 0.57, ct.z + 1.11],
      target: [ct.x - 0.23, ct.y + 0.20, ct.z - 0.02]
    },
    {
      label: 'Right Counter "ILU" & Biscuits',
      icon: '🍪',
      pos: [rc.x - 0.80, rc.y + 0.71, rc.z + 0.30],
      target: [rc.x - 0.07, rc.y + 0.04, rc.z + 0.27]
    },
    {
      label: 'City Street & Avenue',
      icon: '🏙️',
      pos: [0.8, 3.8, 11.2],
      target: [-35.0, 4.2, 14.5]
    },
    {
      label: 'L-Counter Gate & Espresso',
      icon: '☕',
      pos: [1.55, 1.60, 2.35 - 2.25],
      target: [-0.85, 1.15, -0.2 - 2.25]
    },
    {
      label: 'Inside Café & Menu Screens',
      icon: '📺',
      pos: [ms.x + 1.08, 1.65, ms.z + 3.19],
      target: [ms.x, ms.y - 0.27, ms.z + 0.19]
    }
  ];

  let transitioning = false;
  const startCamPos = new THREE.Vector3();
  const startTarget = new THREE.Vector3();
  const endCamPos = new THREE.Vector3();
  const endTarget = new THREE.Vector3();
  let transTime = 0;
  let currentPresetLabel = camPresets[0].label;

  function goToPreset(preset) {
    const walkMode = ctx.player?.getMode?.();
    const isWalk =
      ctx.mode === 'walk' ||
      ctx.mode === 'tween_to_walk' ||
      walkMode === 'walk' ||
      walkMode === 'tween_to_walk';
    if (isWalk) {
      if (ctx.player && typeof ctx.player.startOrbitMode === 'function') {
        ctx.player.startOrbitMode();
      }
      return;
    }

    currentPresetLabel = preset.label;
    const menuLabel = menuTrigger.querySelector('.hud-menu-label');
    if (menuLabel) menuLabel.textContent = preset.label;

    const distToSubject = new THREE.Vector3(...preset.pos).distanceTo(new THREE.Vector3(...preset.target));
    console.log(
      `[Camera Preset Click] "${preset.label}" -> Cam Pos: [${preset.pos.map((n) => n.toFixed(2)).join(', ')}], Target: [${preset.target.map((n) => n.toFixed(2)).join(', ')}], Distance: ${distToSubject.toFixed(2)}m`
    );

    const startTween = () => {
      startCamPos.copy(camera.position);
      startTarget.copy(controls.target);
      endCamPos.set(...preset.pos);
      endTarget.set(...preset.target);
      transTime = 0;
      transitioning = true;
      ctx.updateShadowFrustum?.(true);
    };

    if (ctx.freecam?.isActive?.()) {
      const currentRoll = ctx.freecam.getRoll ? ctx.freecam.getRoll() : 0;
      if (Math.abs(currentRoll) > 0.02 && typeof ctx.freecam.levelRoll === 'function') {
        ctx.freecam.levelRoll({
          duration: 0.3,
          onDone: () => {
            ctx.freecam.exit({ settle: false });
            startTween();
          }
        });
        return;
      }
      ctx.freecam.exit({ settle: false });
    } else if (ctx.mode === 'settling_to_orbit' || ctx.mode === 'leveling_for_preset') {
      ctx.freecam?.exit?.({ settle: false });
    }

    startTween();
  }

  const onControlsStart = () => {
    transitioning = false;
  };
  controls?.addEventListener?.('start', onControlsStart);

  const isSky = typeof window !== 'undefined' && window.location && window.location.search.includes('sky');

  // Populate Menu Card: Camera Presets Section
  const presetsSectionTitle = document.createElement('div');
  presetsSectionTitle.className = 'hud-menu-section-title';
  presetsSectionTitle.textContent = 'CAMERA VIEWS';
  menuCard.appendChild(presetsSectionTitle);

  const presetsContainer = document.createElement('div');
  presetsContainer.className = 'hud-menu-presets';
  menuCard.appendChild(presetsContainer);

  const presetBtns = [];
  camPresets.forEach((preset, idx) => {
    const btn = document.createElement('button');
    btn.className = 'hud-btn hud-preset-btn' + (idx === 0 && !isSky ? ' active' : '');
    btn.innerHTML = `<span>${preset.icon || '📸'}</span><span>${preset.label}</span>`;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (ctx.audio?.playClick) ctx.audio.playClick();
      presetBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      goToPreset(preset);
      hudMenuContainer.classList.remove('open'); // Cleanly collapse menu upon selection
    });
    presetsContainer.appendChild(btn);
    presetBtns.push(btn);
  });

  // Controls & Experience Section (Grouped menu buttons: Place last block, Time of day, Sound on or off, Eco mode)
  const menuDivider = document.createElement('div');
  menuDivider.className = 'hud-menu-divider';
  menuCard.appendChild(menuDivider);

  const controlsTitle = document.createElement('div');
  controlsTitle.className = 'hud-menu-section-title';
  controlsTitle.textContent = 'WORLD CONTROLS';
  menuCard.appendChild(controlsTitle);

  const controlsContainer = document.createElement('div');
  controlsContainer.className = 'hud-menu-actions';
  menuCard.appendChild(controlsContainer);

  // 1. Place last block (ILU cutscene)
  const cutsceneBtn = document.createElement('button');
  cutsceneBtn.className = 'hud-btn hud-btn-cutscene';
  cutsceneBtn.innerHTML = `<span>🧩</span><span class="cutscene-label">Place last block</span>`;
  cutsceneBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (ctx.audio?.playClick) ctx.audio.playClick();
    if (ctx.freecam?.isActive?.()) {
      ctx.freecam.exit({ settle: false });
    }
    if (ctx.cutscene) {
      const s = ctx.cutscene.getState?.() ?? 'idle';
      if (s === 'done') {
        ctx.cutscene.replay();
      } else {
        ctx.cutscene.trigger();
      }
    }
    hudMenuContainer.classList.remove('open');
  });
  controlsContainer.appendChild(cutsceneBtn);
  ctx.cutsceneMenuBtn = cutsceneBtn;

  ctx.updateUiCutscene = () => {
    const s = ctx.cutscene?.getState?.() ?? 'idle';
    const isPlaying = s === 'running';
    const isDone = s === 'done';
    const label = cutsceneBtn.querySelector('.cutscene-label');
    const icon = cutsceneBtn.querySelector('span:first-child');
    cutsceneBtn.disabled = isPlaying;
    cutsceneBtn.style.opacity = isPlaying ? '0.5' : '1';
    cutsceneBtn.style.cursor = isPlaying ? 'not-allowed' : 'pointer';
    if (isDone) {
      if (icon) icon.textContent = '🔁';
      if (label) label.textContent = 'Replay scene';
    } else if (!isPlaying) {
      if (icon) icon.textContent = '🧩';
      if (label) label.textContent = 'Place last block';
    }
  };

  // 2. Sound on or off (toggle mute)
  const soundBtn = document.createElement('button');
  soundBtn.className = 'hud-btn hud-btn-sound active';
  soundBtn.innerHTML = `<span class="sound-icon">🔊</span><span class="sound-label">Sound: ON</span>`;
  soundBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (ctx.audio?.playClick) ctx.audio.playClick();
    if (ctx.audio?.toggleMute) {
      ctx.audio.toggleMute();
    }
  });
  controlsContainer.appendChild(soundBtn);

  // 3. Vinyl Player Button
  const vinylMenuBtn = document.createElement('button');
  vinylMenuBtn.className = 'hud-btn hud-btn-vinyl';
  vinylMenuBtn.innerHTML = `<span>🎵</span><span class="vinyl-menu-label">Vinyl: Stopped</span>`;
  vinylMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (ctx.audio?.playClick) ctx.audio.playClick();
    if (ctx.vinyl?.toggle) {
      ctx.vinyl.toggle();
    }
  });
  controlsContainer.appendChild(vinylMenuBtn);

  function updateVinylMenuBtnText() {
    const isPlaying = ctx.isVinylPlaying || (ctx.vinyl?.isPlaying ? ctx.vinyl.isPlaying() : false);
    const label = vinylMenuBtn.querySelector('.vinyl-menu-label');
    if (label) label.textContent = isPlaying ? 'Vinyl: Playing' : 'Vinyl: Stopped';
    vinylMenuBtn.classList.toggle('active', isPlaying);
  }

  ctx.updateUiSound = () => {
    const isMuted = ctx.audio?.isMuted ? ctx.audio.isMuted() : false;
    const label = soundBtn.querySelector('.sound-label');
    const iconEl = soundBtn.querySelector('.sound-icon');
    if (label) label.textContent = isMuted ? 'Sound: OFF' : 'Sound: ON';
    if (iconEl) iconEl.textContent = isMuted ? '🔇' : '🔊';
    soundBtn.classList.toggle('active', !isMuted);
  };

  // 4. Eco mode
  const ecoBtn = document.createElement('button');
  ecoBtn.className = 'hud-btn hud-eco-btn' + (ctx.isEcoMode ? ' active' : '');
  ecoBtn.innerHTML = `<span>🌱</span><span class="eco-label">Eco Mode: ${ctx.isEcoMode ? 'ON' : 'OFF'}</span>`;
  ecoBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (ctx.audio?.playClick) ctx.audio.playClick();
    ctx.setEcoMode(!ctx.isEcoMode);
  });
  controlsContainer.appendChild(ecoBtn);

  ctx.updateUiEco = () => {
    ecoBtn.classList.toggle('active', Boolean(ctx.isEcoMode));
    const label = ecoBtn.querySelector('.eco-label');
    if (label) label.textContent = `Eco Mode: ${ctx.isEcoMode ? 'ON' : 'OFF'}`;
  };

  // Toast notification for Eco Mode auto-enable
  const toast = document.createElement('div');
  toast.className = 'hud-toast';
  toast.style.cssText = `
    position: absolute; bottom: 84px; left: 50%; transform: translateX(-50%) translateY(20px);
    background: rgba(15, 12, 28, 0.94); backdrop-filter: blur(16px);
    border: 1px solid rgba(34, 197, 94, 0.5); border-radius: 12px;
    padding: 10px 18px; color: #86efac; font-size: 13px; font-weight: 600;
    box-shadow: 0 10px 30px rgba(0,0,0,0.6); pointer-events: none;
    opacity: 0; transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1); z-index: 25;
  `;
  root.appendChild(toast);
  createdElements.push(toast);

  let toastTimer = null;
  ctx.showToast = (msg) => {
    toast.textContent = msg;
    toast.style.opacity = '1';
    toast.style.transform = 'translateX(-50%) translateY(0)';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(-50%) translateY(20px)';
    }, 4000);
  };

  // Contextual Action Buttons Container (Bottom-Center: Spark Love & Counter Gate)
  // 1. Contextual "♥ Spark Love" button (appears ONLY when near couple table)
  const loveBtn = document.createElement('button');
  loveBtn.className = 'hud-btn love';
  loveBtn.innerHTML = `<span>♥</span><span>Spark Love</span><kbd class="hud-key-badge">E</kbd>`;
  loveBtn.addEventListener('click', (e) => {
    e?.stopPropagation?.();
    if (!loveBtn.classList.contains('visible')) return;
    spawnHearts();
    loveBtn.classList.add('active');
    setTimeout(() => {
      loveBtn.classList.remove('active');
    }, 450);
  });
  hudLoveContainer.appendChild(loveBtn);

  // 2. Contextual "🚪 Open/Close Counter Gate" button (appears ONLY when near counter gate)
  const gateBtn = document.createElement('button');
  gateBtn.className = 'hud-btn gate-action';
  gateBtn.innerHTML = `<span>🚪</span><span class="gate-label">Open Counter Gate</span><kbd class="hud-key-badge">E</kbd>`;
  function updateGateBtnText() {
    const label = gateBtn.querySelector('.gate-label');
    if (label) {
      label.textContent = ctx.isGateOpen ? 'Close Counter Gate' : 'Open Counter Gate';
    }
    gateBtn.classList.toggle('active', ctx.isGateOpen);
  }
  gateBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!gateBtn.classList.contains('visible')) return;
    ctx.isGateOpen = !ctx.isGateOpen;
    if (ctx.audio?.playDoor) ctx.audio.playDoor();
    else if (ctx.audio?.playSwitch) ctx.audio.playSwitch();
    updateGateBtnText();
  });
  ctx.updateGateBtnText = updateGateBtnText;
  hudLoveContainer.appendChild(gateBtn);

  // 3. Contextual "🎵 Play/Pause Vinyl" button (appears ONLY when near vinyl turntable)
  const vinylBtn = document.createElement('button');
  vinylBtn.className = 'hud-btn vinyl-action';
  vinylBtn.innerHTML = `<span>🎵</span><span class="vinyl-label">Play Vinyl</span><kbd class="hud-key-badge">E</kbd>`;
  function updateVinylBtnText() {
    const label = vinylBtn.querySelector('.vinyl-label');
    const isPlaying = ctx.isVinylPlaying || (ctx.vinyl?.isPlaying ? ctx.vinyl.isPlaying() : false);
    if (label) {
      label.textContent = isPlaying ? 'Pause Vinyl' : 'Play Vinyl';
    }
    vinylBtn.classList.toggle('active', isPlaying);
  }
  vinylBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!vinylBtn.classList.contains('visible')) return;
    if (ctx.vinyl?.toggle) {
      ctx.vinyl.toggle();
    }
    updateVinylBtnText();
    updateVinylMenuBtnText();
  });
  hudLoveContainer.appendChild(vinylBtn);

  ctx.updateUiVinyl = () => {
    updateVinylBtnText();
    updateVinylMenuBtnText();
  };

  // 4. Contextual "🐾 Purr / Pet Animal" button (appears ONLY when near an animal)
  const animalBtn = document.createElement('button');
  animalBtn.className = 'hud-btn animal-action';
  animalBtn.innerHTML = `<span>🐱</span><span class="animal-label">Purr Cat</span><kbd class="hud-key-badge">E</kbd>`;
  let currentNearbyAnimal = null;

  function updateAnimalBtn(animal) {
    currentNearbyAnimal = animal || null;
    if (!animal) {
      if (animalBtn.classList.contains('visible')) {
        animalBtn.classList.remove('visible');
      }
      return;
    }
    const isCat = animal.group?.userData?.interactive?.type === 'cat' || animal.name?.includes('cat') || animal.group?.name?.includes('cat');
    const label = animalBtn.querySelector('.animal-label');
    const icon = animalBtn.querySelector('span:first-child');
    if (isCat) {
      if (icon) icon.textContent = '🐱';
      if (label) label.textContent = 'Purr Cat';
    } else {
      if (icon) icon.textContent = '🐶';
      if (label) label.textContent = 'Pet Dog';
    }
  }

  animalBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!animalBtn.classList.contains('visible')) return;
    if (currentNearbyAnimal) {
      if (ctx.interactive?.petAnimal) {
        ctx.interactive.petAnimal(currentNearbyAnimal);
      } else {
        const isCat = currentNearbyAnimal.group?.userData?.interactive?.type === 'cat' || currentNearbyAnimal.name?.includes('cat');
        if (isCat && ctx.audio?.playPurr) {
          ctx.audio.playPurr();
          currentNearbyAnimal.interacted = true;
          currentNearbyAnimal.interactTimer = 3.0;
        } else if (ctx.audio?.playBark) {
          ctx.audio.playBark();
        }
      }
    }
    animalBtn.classList.add('active');
    setTimeout(() => {
      animalBtn.classList.remove('active');
    }, 450);
  });
  hudLoveContainer.appendChild(animalBtn);

  function clearActiveContextualActions() {
    updateAnimalBtn(null);
    if (animalBtn.classList.contains('visible')) animalBtn.classList.remove('visible');
    if (vinylBtn.classList.contains('visible')) vinylBtn.classList.remove('visible');
    if (gateBtn.classList.contains('visible')) gateBtn.classList.remove('visible');
    if (loveBtn.classList.contains('visible')) loveBtn.classList.remove('visible');
  }

  // Contextual Candidate Calculation:
  // In walk mode: horizontal distance (player eye height does not break proximity)
  // In orbit mode: horizontal distance within standing height (prevents far overhead triggering)
  // In fly mode: full 3D Euclidean distance from camera position (altitude breaks proximity)
  function getContextualCandidate(pos, isWalking, isFlying) {
    if (!pos) return null;
    const curCt = ctx.coupleTablePos || ct;
    const curGp = ctx.gatePos || gp;
    const curVp = ctx.vinylPos || vp;

    const calcDist = (targetPos) => {
      if (!targetPos) return Infinity;
      if (isFlying) {
        return Math.hypot(
          pos.x - targetPos.x,
          pos.y - targetPos.y,
          pos.z - targetPos.z
        );
      }
      if (!isWalking && Math.abs(pos.y - targetPos.y) > 3.5) {
        return Infinity;
      }
      return Math.hypot(pos.x - targetPos.x, pos.z - targetPos.z);
    };

    const distToCouple = calcDist(curCt);
    const distToGate = calcDist(curGp);
    const distToVinyl = calcDist(curVp);

    let nearestAnimal = null;
    let distToAnimal = Infinity;
    const animalsList = ctx.animals?.getAnimals ? ctx.animals.getAnimals() : [];
    animalsList.forEach((an) => {
      if (an && an.group && an.active !== false && an.group.visible !== false) {
        const d = calcDist(an.group.position);
        if (d < distToAnimal) {
          distToAnimal = d;
          nearestAnimal = an;
        }
      }
    });

    const candidates = [];
    if (distToAnimal <= 1.65 && nearestAnimal) {
      candidates.push({ type: 'animal', dist: distToAnimal, data: nearestAnimal });
    }
    if (distToGate <= 1.45) {
      candidates.push({ type: 'gate', dist: distToGate });
    }
    if (distToVinyl <= 1.45) {
      candidates.push({ type: 'vinyl', dist: distToVinyl });
    }
    if (distToCouple <= 1.65) {
      candidates.push({ type: 'couple', dist: distToCouple });
    }

    candidates.sort((a, b) => a.dist - b.dist);
    return candidates[0] || null;
  }

  // Keyboard shortcut: Press E to trigger active contextual action (Animal, Vinyl, Counter Gate or Spark Love)
  // Single Rule: Action ONLY fires if its button is currently visible AND range check passes at key time.
  const triggerBtn = (btn) => {
    if (typeof btn.click === 'function') {
      btn.click();
    } else if (typeof btn._dispatch === 'function') {
      btn._dispatch('click', { stopPropagation() {} });
    }
  };

  const onKeyDown = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT' || e.target.isContentEditable)) {
      return;
    }
    if (e.code === 'KeyE' || e.key === 'e' || e.key === 'E') {
      const isWalkingNow = ctx.mode === 'walk' || (ctx.player && typeof ctx.player.getMode === 'function' && ctx.player.getMode() === 'walk');
      const isFlyingNow = ctx.mode === 'fly' || Boolean(ctx.freecam?.isActive?.());
      const checkPos = isWalkingNow ? (ctx.player?.position || camera.position) : camera.position;
      const candidate = getContextualCandidate(checkPos, isWalkingNow, isFlyingNow);
      if (!candidate) return;

      if (candidate.type === 'animal' && animalBtn.classList.contains('visible')) {
        triggerBtn(animalBtn);
        e.preventDefault?.();
      } else if (candidate.type === 'vinyl' && vinylBtn.classList.contains('visible')) {
        triggerBtn(vinylBtn);
        e.preventDefault?.();
      } else if (candidate.type === 'gate' && gateBtn.classList.contains('visible')) {
        triggerBtn(gateBtn);
        e.preventDefault?.();
      } else if (candidate.type === 'couple' && loveBtn.classList.contains('visible')) {
        triggerBtn(loveBtn);
        e.preventDefault?.();
      }
    }
  };
  window.addEventListener('keydown', onKeyDown);

  ctx.hudControls = hudControls;
  ctx.goToPreset = goToPreset;
  ctx.camPresets = camPresets;
  ctx.cancelPresetTransition = () => {
    transitioning = false;
  };

  let flyHintIdleTimer = 0;
  let lastFlyInputTime = typeof performance !== 'undefined' ? performance.now() : 0;
  let lastFlySpeed = 4.5;
  let lastFlyRoll = 0;
  let wasInFlyMode = false;
  let lastTrackedMode = null;
  ctx.getFlyHintIdleTimer = () => flyHintIdleTimer;

  // Smooth camera preset transitions, mode switcher, flight hint pill, proximity check, and floating hearts updater
  ctx.addUpdater((dt) => {
    // Mode segmented buttons & hudControls class synchronization
    const isWalking = ctx.mode === 'walk' || (ctx.player && typeof ctx.player.getMode === 'function' && ctx.player.getMode() === 'walk');
    const isFlying = ctx.mode === 'fly' || Boolean(ctx.freecam?.isActive?.());
    const isOrbit = !isWalking && !isFlying && ctx.mode !== 'tween_to_walk' && ctx.mode !== 'tween_to_orbit' && ctx.mode !== 'settling_to_orbit';

    btnOrbit.classList.toggle('active', isOrbit);
    if (btnFly) btnFly.classList.toggle('active', isFlying);
    hudControls.classList.toggle('is-flying', isFlying);

    // Flight Hint Pill updater (6s idle fade, fade back in on speed or roll change)
    if (isFlying) {
      const now = typeof performance !== 'undefined' ? performance.now() : 0;
      if (!wasInFlyMode) {
        wasInFlyMode = true;
        flyHintIdleTimer = 0;
        lastFlyInputTime = now;
        flyHintPill.classList.add('visible');
        flyHintPill.style.opacity = '1';
        lastFlySpeed = ctx.freecam?.getSpeed ? ctx.freecam.getSpeed() : 4.5;
        lastFlyRoll = ctx.freecam?.getRoll ? ctx.freecam.getRoll() : 0;
      }

      const curSpeed = ctx.freecam?.getSpeed ? ctx.freecam.getSpeed() : 4.5;
      const curRoll = ctx.freecam?.getRoll ? ctx.freecam.getRoll() : 0;
      flyHintSpeed.textContent = `${curSpeed.toFixed(1)} m/s`;

      const speedChanged = Math.abs(curSpeed - lastFlySpeed) > 0.05;
      const rollChanged = Math.abs(curRoll - lastFlyRoll) > 0.02;
      const hasInput = Boolean(ctx.freecam?.isInputActive?.());

      if (speedChanged || rollChanged || hasInput) {
        flyHintIdleTimer = 0;
        lastFlyInputTime = now;
        lastFlySpeed = curSpeed;
        lastFlyRoll = curRoll;
        flyHintPill.classList.add('visible');
        flyHintPill.style.opacity = '1';
      } else {
        flyHintIdleTimer += dt;
        const wallClockElapsed = (now - lastFlyInputTime) / 1000;
        if (flyHintIdleTimer >= 6.0 || wallClockElapsed >= 6.0) {
          flyHintPill.classList.remove('visible');
          flyHintPill.style.opacity = '0';
        }
      }
    } else {
      wasInFlyMode = false;
      flyHintIdleTimer = 0;
      flyHintPill.classList.remove('visible');
      flyHintPill.style.opacity = '0';
    }

    if (transitioning) {
      transTime += dt;
      const progress = Math.min(1.0, transTime / 0.85);
      const ease = 1 - Math.pow(1 - progress, 3);

      camera.position.lerpVectors(startCamPos, endCamPos, ease);

      const maxY = Math.max(startCamPos.y, endCamPos.y);
      camera.position.y = Math.min(camera.position.y, Math.min(12.0, Math.max(8.0, maxY)));

      controls.target.lerpVectors(startTarget, endTarget, ease);

      if (progress >= 1.0) {
        camera.position.copy(endCamPos);
        camera.position.y = Math.min(camera.position.y, 12.0);
        controls.target.copy(endTarget);
        transitioning = false;
        if (ctx.mode === 'orbit') {
          controls.enabled = true;
          controls.update();
        }
        ctx.updateShadowFrustum?.(true);
        const dist = camera.position.distanceTo(controls.target);
        console.log(
          `[Camera Preset Arrived] "${currentPresetLabel}" -> Cam Pos: [${camera.position.x.toFixed(2)}, ${camera.position.y.toFixed(2)}, ${camera.position.z.toFixed(2)}], Target: [${controls.target.x.toFixed(2)}, ${controls.target.y.toFixed(2)}, ${controls.target.z.toFixed(2)}], Distance: ${dist.toFixed(2)}m`
        );
      }
    }

    // Contextual Action Buttons Proximity Check:
    // In walk mode: horizontal distance from player ground position
    // In fly and orbit mode: full 3D Euclidean distance from camera position
    const currentMode = ctx.mode || (isWalking ? 'walk' : isFlying ? 'fly' : 'orbit');
    if (currentMode !== lastTrackedMode) {
      lastTrackedMode = currentMode;
      clearActiveContextualActions();
    }

    const checkPos = isWalking ? (ctx.player?.position || camera.position) : camera.position;
    const best = getContextualCandidate(checkPos, isWalking, isFlying);

    if (best?.type === 'animal') {
      updateAnimalBtn(best.data);
      if (!animalBtn.classList.contains('visible')) animalBtn.classList.add('visible');
      if (vinylBtn.classList.contains('visible')) vinylBtn.classList.remove('visible');
      if (gateBtn.classList.contains('visible')) gateBtn.classList.remove('visible');
      if (loveBtn.classList.contains('visible')) loveBtn.classList.remove('visible');
    } else if (best?.type === 'vinyl') {
      updateAnimalBtn(null);
      if (!vinylBtn.classList.contains('visible')) {
        updateVinylBtnText();
        vinylBtn.classList.add('visible');
      }
      if (animalBtn.classList.contains('visible')) animalBtn.classList.remove('visible');
      if (gateBtn.classList.contains('visible')) gateBtn.classList.remove('visible');
      if (loveBtn.classList.contains('visible')) loveBtn.classList.remove('visible');
    } else if (best?.type === 'gate') {
      updateAnimalBtn(null);
      if (!gateBtn.classList.contains('visible')) {
        updateGateBtnText();
        gateBtn.classList.add('visible');
      }
      if (animalBtn.classList.contains('visible')) animalBtn.classList.remove('visible');
      if (loveBtn.classList.contains('visible')) loveBtn.classList.remove('visible');
      if (vinylBtn.classList.contains('visible')) vinylBtn.classList.remove('visible');
    } else if (best?.type === 'couple') {
      updateAnimalBtn(null);
      if (!loveBtn.classList.contains('visible')) loveBtn.classList.add('visible');
      if (animalBtn.classList.contains('visible')) animalBtn.classList.remove('visible');
      if (gateBtn.classList.contains('visible')) gateBtn.classList.remove('visible');
      if (vinylBtn.classList.contains('visible')) vinylBtn.classList.remove('visible');
    } else {
      clearActiveContextualActions();
    }

    // Floating hearts animation
    for (let i = hearts.length - 1; i >= 0; i--) {
      const h = hearts[i];
      h.position.y += h.userData.vy * dt * 60;
      h.rotation.y += (h.userData.rotSpeed || 2.0) * dt;
      if (h.position.y > 2.5) {
        scene.remove(h);
        hearts.splice(i, 1);
      }
    }

  });

  // Helper to count lights by type in scene
  function getSceneLightCounts(scene) {
    const counts = {};
    let total = 0;
    if (scene) {
      scene.traverse((o) => {
        if (o.isLight) {
          const type = o.type || 'Light';
          counts[type] = (counts[type] || 0) + 1;
          total++;
        }
      });
    }
    return { counts, total };
  }

  // Helper to get composer pass chain
  function getComposerPassInfo(ctx) {
    if (!ctx.useComposer || !ctx.composer) return 'OFF (Plain render)';
    const w = ctx.root?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1280);
    const h = ctx.root?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 720);
    const pr = ctx.renderer.getPixelRatio();
    const rw = Math.round(w * pr);
    const rh = Math.round(h * pr);
    return ctx.composer.passes.map((p) => {
      const name = p.constructor?.name || 'Pass';
      if (name.includes('Bloom')) {
        const bw = p.resolution ? p.resolution.x : Math.round(w / 2);
        const bh = p.resolution ? p.resolution.y : Math.round(h / 2);
        return `${name} (${bw}x${bh}${p.enabled === false ? ' [OFF]' : ''})`;
      }
      return `${name} (${rw}x${rh})`;
    }).join(' → ');
  }

  // Helper to get the top N slowest updaters
  function getSlowestUpdaters(ctx, topN = 5) {
    if (!ctx.updaters) return [];
    return [...ctx.updaters]
      .map((u) => ({
        name: u.__debugName || u.name || 'updater',
        ms: u.__rollingAvg !== undefined ? u.__rollingAvg : 0
      }))
      .sort((a, b) => b.ms - a.ms)
      .slice(0, topN);
  }

  // Debug & Performance HUD stats updater (?debug or ?perf=1)
  if (isDebug && debugOverlay) {
    let frameCount = 0;
    let lastTime = performance.now();
    let smoothedFps = 60;
    let hasLogged5s = false;
    let cachedLightCounts = { counts: {}, total: 0 };
    let lastLightCountTime = 0;

    // Expose programmatic perf reporter for automated measurements
    if (typeof window !== 'undefined') {
      window.__getPerfReport = () => {
        const info = ctx.renderer.info;
        const lights = getSceneLightCounts(ctx.scene);
        const slowest = getSlowestUpdaters(ctx, 5);
        const w = ctx.root?.clientWidth || window.innerWidth;
        const h = ctx.root?.clientHeight || window.innerHeight;
        const pr = ctx.renderer.getPixelRatio();
        return {
          fps: smoothedFps,
          frameCpuMs: +(ctx.pacing?.getFrameCpuMs?.() ?? 0).toFixed(2),
          calls: info.render.calls,
          sceneCalls: ctx.sceneInfo && ctx.sceneInfo.calls !== undefined ? ctx.sceneInfo.calls : Math.max(0, info.render.calls - (ctx.lastShadowCalls || 0)),
          shadowCalls: ctx.sceneInfo && ctx.sceneInfo.shadowCalls !== undefined ? ctx.sceneInfo.shadowCalls : (ctx.lastShadowCalls || 0),
          triangles: info.render.triangles,
          geometries: info.memory.geometries,
          textures: info.memory.textures,
          programs: info.programs?.length ?? 0,
          pixelRatio: pr,
          viewport: { width: w, height: h, pixels: Math.round(w * h * pr * pr) },
          lightTotal: lights.total,
          lightsByType: lights.counts,
          shadowRefreshesPerSec: ctx.shadowRefreshesPerSec || ctx.shadowUpdateHz || 15,
          updaterCount: ctx.updaters.length,
          slowestUpdaters: slowest,
          composerPasses: getComposerPassInfo(ctx),
          qualityLevel: ctx.qualityLevel ?? 3,
          isEcoMode: Boolean(ctx.isEcoMode),
          profile: ctx.pacing?.getProfile?.() || 'active',
          thermalGovernor: ctx.thermalGovernorState || null
        };
      };
    }

    ctx.addUpdater((dt, t) => {
      frameCount++;
      const now = performance.now();
      const delta = now - lastTime;
      if (delta >= 250) {
        const instFps = (frameCount * 1000) / delta;
        smoothedFps = Math.round(smoothedFps * 0.7 + instFps * 0.3);
        frameCount = 0;
        lastTime = now;

        // Recount lights periodically (every 2s)
        if (now - lastLightCountTime >= 2000) {
          cachedLightCounts = getSceneLightCounts(ctx.scene);
          lastLightCountTime = now;
        }

        const calls = ctx.sceneInfo && ctx.sceneInfo.calls !== undefined ? ctx.sceneInfo.calls : ctx.renderer.info.render.calls;
        const shadowCalls = ctx.sceneInfo && ctx.sceneInfo.shadowCalls !== undefined ? ctx.sceneInfo.shadowCalls : (ctx.lastShadowCalls || 0);
        const tris = ctx.sceneInfo && ctx.sceneInfo.triangles > 0 ? ctx.sceneInfo.triangles : ctx.renderer.info.render.triangles;
        const geos = ctx.renderer.info.memory.geometries;
        const texs = ctx.renderer.info.memory.textures;
        const programsCount = ctx.renderer.info.programs?.length ?? 0;
        const pr = ctx.renderer.getPixelRatio();
        const qLevel = ctx.qualityLevel ?? 3;
        const passListStr = getComposerPassInfo(ctx);

        const profile = ctx.pacing?.getProfile() || 'active';
        const targetFps = ctx.pacing?.getTargetFps() ?? 60;
        const cpuMs = ctx.pacing?.getFrameCpuMs() ?? 0;
        const pixels = ctx.currentPixels || Math.round(window.innerWidth * window.innerHeight * pr * pr);
        const shadowHz = ctx.shadowRefreshesPerSec ?? ctx.shadowUpdateHz ?? (profile === 'active' ? 15 : 4);
        const ecoState = ctx.isEcoMode ? 'ON' : 'OFF';

        const callerEntries = Object.entries(ctx.shadowCallerRates || {})
          .filter(([, count]) => count > 0);
        const callerStr = callerEntries.length > 0
          ? callerEntries.map(([caller, count]) => `${caller}: ${count}/s`).join(', ')
          : (profile === 'idle' ? 'governor (4/s)' : 'governor (15/s)');

        if (ctx.pacing?.setRealFps) {
          ctx.pacing.setRealFps(smoothedFps);
        }

        const slowest = getSlowestUpdaters(ctx, 5);
        const slowestHtml = slowest.map((u, i) => `${i + 1}. ${u.name}: <b>${u.ms.toFixed(2)} ms</b>`).join('<br>');

        const lightBreakdown = Object.entries(cachedLightCounts.counts)
          .map(([type, c]) => `${type.replace('Light', '')}: ${c}`)
          .join(', ') || 'none';

        const thermalInfo = ctx.thermalGovernorState
          ? `<div style="color:#38bdf8;margin-top:4px"><b>Thermal Governor:</b> [${ctx.thermalGovernorState.mode || 'Auto'} Level ${ctx.thermalGovernorState.level}] ${ctx.thermalGovernorState.reason || 'Normal'}</div>`
          : '';

        debugOverlay.innerHTML = `
          <div style="font-weight:700;font-size:12px;margin-bottom:4px;color:#f97316">PERFORMANCE MONITOR (?perf=1)</div>
          <div><b>FPS:</b> ${smoothedFps} (target ${targetFps}) | <b>Frame CPU:</b> ${cpuMs.toFixed(2)} ms | <b>Profile:</b> ${profile.toUpperCase()}</div>
          <div><b>Calls:</b> ${calls} scene + ${shadowCalls} shadow | <b>Tris:</b> ${tris.toLocaleString()}</div>
          <div><b>Geos:</b> ${geos} | <b>Textures:</b> ${texs} | <b>Programs:</b> ${programsCount}</div>
          <div><b>Lights:</b> ${cachedLightCounts.total} (${lightBreakdown})</div>
          <div><b>Shadow Refreshes:</b> ${shadowHz} /s (${callerStr}) | <b>Eco:</b> ${ecoState}</div>
          <div><b>PixelRatio:</b> ${pr.toFixed(2)} | <b>Pixels:</b> ${(pixels / 1e6).toFixed(2)}M | <b>Quality:</b> Level ${qLevel}</div>
          <div style="font-size:10px;opacity:0.9"><b>Composer:</b> ${passListStr}</div>
          <div style="margin-top:4px"><b>Updaters (${ctx.updaters.length}):</b> Top 5 slowest:</div>
          <div style="font-size:10px;color:#fed7aa;margin-left:6px">${slowestHtml}</div>
          ${thermalInfo}
        `;
      }

      if (t >= 5.0 && !hasLogged5s) {
        hasLogged5s = true;
        const calls = ctx.sceneInfo && ctx.sceneInfo.calls !== undefined ? ctx.sceneInfo.calls : ctx.renderer.info.render.calls;
        const shadowCalls = ctx.sceneInfo && ctx.sceneInfo.shadowCalls !== undefined ? ctx.sceneInfo.shadowCalls : (ctx.lastShadowCalls || 0);
        const tris = ctx.sceneInfo && ctx.sceneInfo.triangles > 0 ? ctx.sceneInfo.triangles : ctx.renderer.info.render.triangles;
        const geos = ctx.renderer.info.memory.geometries;
        const texs = ctx.renderer.info.memory.textures;
        const pr = ctx.renderer.getPixelRatio();
        const qLevel = ctx.qualityLevel ?? 3;
        const composerStatus = ctx.useComposer && ctx.composer ? 'ON' : 'OFF';
        const programsCount = ctx.renderer.info.programs?.length ?? 0;
        console.log(
          `[Debug Stats @ 5s] FPS: ${smoothedFps}, Scene Calls: ${calls}, Shadow Calls: ${shadowCalls}, Scene Tris: ${tris}, Geometries: ${geos}, Textures: ${texs}, Programs: ${programsCount}, PixelRatio: ${pr.toFixed(2)}, Quality: ${qLevel}, Lights: ${cachedLightCounts.total}, Composer: ${composerStatus}`
        );
      }
    });
  }

  // Full disposer
  ctx.addDisposer(() => {
    if (typeof window !== 'undefined' && window.__getPerfReport) {
      delete window.__getPerfReport;
    }
    if (toastTimer) clearTimeout(toastTimer);
    controls?.removeEventListener?.('start', onControlsStart);
    document.removeEventListener('click', onDocClick);
    window.removeEventListener('keydown', onKeyDown);
    heartGeo.dispose();
    heartMats.forEach((m) => m.dispose());
    createdElements.forEach((el) => {
      try {
        el.remove();
      } catch {
        // ignore
      }
    });
  });

  return { hudTop: null, hudControls, hudModeContainer, hudMenuContainer, spawnHearts, camPresets };
}
