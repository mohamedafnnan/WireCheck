(function (global) {
  'use strict';

  const THREE = global.THREE;
  const STATUS_COLORS = {
    ok: 0x43d17e,
    fault: 0xf26767,
    check: 0xe8ae32,
    unknown: 0x7c8b9f,
  };
  const PIN_SLOTS = {
    4: [1, 12], 5: [1, 9], 13: [-1, 14], 14: [-1, 11], 15: [1, 15],
    16: [1, 11], 17: [1, 10], 18: [1, 8], 19: [1, 7], 21: [1, 5],
    22: [1, 2], 23: [1, 1], 25: [-1, 8], 26: [-1, 9], 27: [-1, 10],
    32: [-1, 6], 33: [-1, 7],
  };

  let stage;
  let canvas;
  let status;
  let renderer;
  let scene;
  let camera;
  let boardGroup;
  let overlayGroup;
  let boardModelLoaded = false;
  let boardHalfX = 2.6;
  let boardHalfZ = 1.45;
  let stateParts = [];
  let componentPositions = [];
  let busPins = { sda: 21, scl: 22, board: 'esp32_30', headers: {} };
  let boardProfile = 'esp32_30';
  let stateSignature = '';
  let resizeObserver;
  let drawHandle = 0;
  let userMovedCamera = false;
  let target = null;
  const pointers = new Map();
  let dragStart = null;
  let previousPinchDistance = 0;
  let draggingIndex = -1;
  let draggingPointerId = null;
  let dragOffset = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const view = { theta: 0.32, phi: 0.83, radius: 12 };

  function report(message) {
    if (status) {
      status.textContent = message;
      status.dataset.ready = message.includes('loaded the local CC0') ? 'true' : 'false';
    }
  }

  function scheduleDraw() {
    if (!renderer || !scene || !camera || drawHandle) return;
    drawHandle = global.requestAnimationFrame(() => {
      drawHandle = 0;
      if (renderer) renderer.render(scene, camera);
    });
  }

  function cameraPosition() {
    const sinPhi = Math.sin(view.phi);
    camera.position.set(
      target.x + view.radius * sinPhi * Math.sin(view.theta),
      target.y + view.radius * Math.cos(view.phi),
      target.z + view.radius * sinPhi * Math.cos(view.theta),
    );
    camera.lookAt(target);
  }

  function defaultRadius() {
    if (!stage) return 12;
    return stage.clientWidth / Math.max(1, stage.clientHeight) < 0.78 ? 17.2 : 11.6;
  }

  function fitRenderer() {
    if (!renderer || !stage) return;
    const width = Math.max(1, stage.clientWidth);
    const height = Math.max(1, stage.clientHeight);
    renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 1.75));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (!userMovedCamera) view.radius = defaultRadius();
    cameraPosition();
    scheduleDraw();
  }

  function material(color, options) {
    return new THREE.MeshStandardMaterial(Object.assign({
      color,
      roughness: 0.62,
      metalness: 0.08,
    }, options || {}));
  }

  function addBox(group, width, height, depth, color, x, y, z, options) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material(color, options));
    mesh.position.set(x || 0, y || 0, z || 0);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  function addCylinder(group, radiusTop, radiusBottom, height, color, x, y, z, radialSegments) {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radiusTop, radiusBottom, height, radialSegments || 16),
      material(color),
    );
    mesh.position.set(x || 0, y || 0, z || 0);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  function componentModel(part) {
    const group = new THREE.Group();
    const componentName = String(part.name || '').toLowerCase();
    const isUltrasonic = componentName.includes('hc-sr04') || componentName.includes('ultrasonic');
    const isLcd = componentName.includes('lcd');
    const isBreakout = componentName.includes('bme280') || componentName.includes('mpu6050');
    const isPir = componentName.includes('pir');
    const pcb = part.type === 'D' ? 0xeff2ed : part.type === 'I' ? 0x146899 : 0x176d50;
    addBox(group, 0.88, 0.12, 0.62, pcb, 0, 0.16, 0);

    if (isUltrasonic) {
      addBox(group, 1.2, 0.1, 0.62, 0x1a91a8, 0, 0.22, 0);
      addCylinder(group, 0.26, 0.26, 0.22, 0xb8c4cc, -0.32, 0.42, 0, 28);
      addCylinder(group, 0.26, 0.26, 0.22, 0xb8c4cc, 0.32, 0.42, 0, 28);
      addCylinder(group, 0.2, 0.2, 0.025, 0x27323d, -0.32, 0.54, 0, 28);
      addCylinder(group, 0.2, 0.2, 0.025, 0x27323d, 0.32, 0.54, 0, 28);
      for (let i = -1; i <= 1; i += 1) addCylinder(group, 0.02, 0.02, 0.17, 0xb9c5cc, i * 0.16, 0.015, 0.33, 8);
    } else if (isLcd) {
      addBox(group, 1.3, 0.12, 0.72, 0x1d7f58, 0, 0.22, 0);
      addBox(group, 1.03, 0.04, 0.36, 0x142029, 0, 0.31, -0.02, { roughness: 0.3 });
      for (let row = 0; row < 2; row += 1) addBox(group, 0.74, 0.008, 0.018, 0x6bd0a2, 0, 0.34, -0.12 + row * 0.15, { emissive: 0x164f39, emissiveIntensity: 0.45 });
      for (let i = -3; i <= 3; i += 1) addCylinder(group, 0.02, 0.02, 0.15, 0xb9c5cc, i * 0.13, 0.015, 0.4, 8);
    } else if (isBreakout) {
      addBox(group, 0.82, 0.12, 0.56, 0x193d8d, 0, 0.23, 0);
      addBox(group, 0.28, 0.12, 0.22, 0x252d38, 0, 0.34, 0, { roughness: 0.35 });
      addBox(group, 0.16, 0.06, 0.12, 0xd6b55c, -0.24, 0.32, 0.13);
      for (let i = -2; i <= 2; i += 1) addCylinder(group, 0.02, 0.02, 0.15, 0xb9c5cc, i * 0.14, 0.015, 0.3, 8);
    } else if (isPir) {
      addBox(group, 0.9, 0.12, 0.58, 0xc7d3db, 0, 0.2, 0);
      addCylinder(group, 0.3, 0.34, 0.34, 0xf5f7f8, 0, 0.48, 0, 28);
      addCylinder(group, 0.02, 0.02, 0.15, 0xb9c5cc, -0.18, 0.015, 0.3, 8);
      addCylinder(group, 0.02, 0.02, 0.15, 0xb9c5cc, 0, 0.015, 0.3, 8);
      addCylinder(group, 0.02, 0.02, 0.15, 0xb9c5cc, 0.18, 0.015, 0.3, 8);
    } else if (part.type === 'I') {
      addBox(group, 0.64, 0.035, 0.39, 0x07151c, 0, 0.24, 0, { roughness: 0.26, metalness: 0.14 });
      addBox(group, 0.46, 0.008, 0.018, 0x4bd5d0, 0, 0.261, -0.11, { emissive: 0x164f55, emissiveIntensity: 0.55 });
      for (let i = -2; i <= 2; i += 1) addCylinder(group, 0.025, 0.025, 0.15, 0xb9c5cc, i * 0.14, 0.015, 0.33, 8);
      for (let i = -2; i <= 2; i += 1) addCylinder(group, 0.025, 0.025, 0.15, 0xb9c5cc, i * 0.14, 0.015, -0.33, 8);
    } else if (part.type === 'D') {
      addBox(group, 0.62, 0.58, 0.5, 0xe9eee8, 0, 0.48, 0);
      for (let i = -2; i <= 2; i += 1) addBox(group, 0.32, 0.025, 0.025, 0xb4c2c1, 0, 0.31 + i * 0.085, 0.258);
      for (let i = -1; i <= 1; i += 1) addCylinder(group, 0.02, 0.02, 0.18, 0xb9c5cc, i * 0.18, 0.015, 0.31, 8);
    } else if (part.type === 'B') {
      addCylinder(group, 0.18, 0.2, 0.3, 0x354e68, 0, 0.34, 0, 24);
      addCylinder(group, 0.14, 0.14, 0.15, 0xe25d56, 0, 0.55, 0, 24);
      addCylinder(group, 0.02, 0.02, 0.17, 0xb9c5cc, 0, 0.02, 0.22, 8);
      addCylinder(group, 0.02, 0.02, 0.17, 0xb9c5cc, 0, 0.02, -0.22, 8);
    } else if (part.type === 'Z') {
      addCylinder(group, 0.29, 0.3, 0.4, 0x252d38, 0, 0.4, 0, 28);
      addCylinder(group, 0.23, 0.23, 0.015, 0x111820, 0, 0.61, 0, 24);
      for (let i = -2; i <= 2; i += 1) addBox(group, 0.018, 0.012, 0.22, 0x53606d, i * 0.055, 0.622, 0);
      addCylinder(group, 0.02, 0.02, 0.17, 0xb9c5cc, -0.12, 0.02, 0.26, 8);
      addCylinder(group, 0.02, 0.02, 0.17, 0xb9c5cc, 0.12, 0.02, 0.26, 8);
    } else {
      const capColor = part.type === 'O' ? 0xd84343 : 0x36b77a;
      addBox(group, 0.44, 0.28, 0.4, 0x142b24, 0, 0.35, 0);
      addCylinder(group, 0.13, 0.15, 0.27, capColor, 0, 0.58, 0, 20);
      for (let i = -1; i <= 1; i += 1) addCylinder(group, 0.02, 0.02, 0.17, 0xb9c5cc, i * 0.16, 0.015, 0.26, 8);
    }
    return group;
  }

  function labelSprite(text, color) {
    if (!global.document || !global.document.createElement) return null;
    const labelCanvas = global.document.createElement('canvas');
    labelCanvas.width = 512;
    labelCanvas.height = 112;
    const context = labelCanvas.getContext('2d');
    if (!context) return null;
    context.fillStyle = 'rgba(13, 25, 39, 0.92)';
    context.strokeStyle = `#${color.toString(16).padStart(6, '0')}`;
    context.lineWidth = 5;
    context.fillRect(5, 5, 502, 102);
    context.strokeRect(5, 5, 502, 102);
    context.fillStyle = '#e7f0fa';
    context.font = 'bold 36px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(String(text).slice(0, 24), 256, 56, 470);
    const texture = new THREE.CanvasTexture(labelCanvas);
    texture.minFilter = THREE.LinearFilter;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
    sprite.scale.set(1.55, 0.34, 1);
    sprite.position.y = 0.94;
    return sprite;
  }

  function disposeGroup(group) {
    while (group.children.length) {
      const child = group.children[group.children.length - 1];
      group.remove(child);
      child.traverse(object => {
        if (!object.isMesh && !object.isSprite) return;
        if (object.geometry) object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.filter(Boolean).forEach(item => {
          if (item.map) item.map.dispose();
          item.dispose();
        });
      });
    }
  }

  function pinPosition(gpio) {
    const number = Number(gpio);
    let slot = PIN_SLOTS[number];
    const header = busPins.headers && busPins.headers[number];
    if (!slot && Number.isFinite(Number(header))) { const n=Number(header); slot=[n%2?1:-1, Math.max(1, Math.min(18, Math.ceil(n/2)))]; }
    if (!slot) slot = [number % 2 ? 1 : -1, 9];
    const x = ((slot[1] / 18) - 0.5) * boardHalfX * 1.55;
    return new THREE.Vector3(x, 0.39, slot[0] * (boardHalfZ + 0.07));
  }

  function connectionStart(part, connection, index, total) {
    const text = String(connection || '').toLowerCase();
    if (text.includes('sda')) return pinPosition(busPins.sda);
    if (text.includes('scl')) return pinPosition(busPins.scl);
    if (text.includes('gpio') || text.includes('signal') || text.includes('data') || text.includes('out') || text.includes('trig') || text.includes('echo')) return pinPosition(part.arg);
    const fraction = total <= 1 ? 0.5 : index / (total - 1);
    const side = index % 2 ? 1 : -1;
    return new THREE.Vector3(
      side * (boardHalfX + 0.18 + (index % 3) * 0.08),
      0.39,
      -boardHalfZ - 0.12 + fraction * (boardHalfZ * 2 + 0.24),
    );
  }

  function addWire(start, end, color, lift) {
    const midpoint = new THREE.Vector3((start.x + end.x) / 2, lift, (start.z + end.z) / 2);
    const curve = new THREE.CatmullRomCurve3([
      start.clone(),
      new THREE.Vector3(start.x, lift * 0.78, start.z),
      midpoint,
      new THREE.Vector3(end.x, lift * 0.82, end.z),
      end.clone(),
    ]);
    const geometry = new THREE.TubeGeometry(curve, 30, 0.027, 8, false);
    const wireMaterial = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geometry, wireMaterial);
    mesh.castShadow = true;
    overlayGroup.add(mesh);
  }

  function buildOverlays() {
    if (!overlayGroup || !boardModelLoaded) return;
    disposeGroup(overlayGroup);
    const count = stateParts.length;
    if (!count) {
      scheduleDraw();
      return;
    }
    const visiblePins = Object.keys(busPins.headers || {}).map(Number).filter(Number.isFinite).slice(0, 48);
    visiblePins.forEach(gpio => {
      const point = pinPosition(gpio);
      const pinTag = labelSprite(`GPIO${gpio}`, 0x7ca7c7);
      if (pinTag) { pinTag.scale.set(0.9, 0.2, 1); pinTag.position.set(point.x, 0.58, point.z); overlayGroup.add(pinTag); }
    });
    stateParts.forEach((part, index) => {
      const angle = -Math.PI / 2 + (index / count) * Math.PI * 2;
      const radiusX = boardHalfX + 0.74;
      const radiusZ = boardHalfZ + 0.72;
      const defaultPosition = new THREE.Vector3(Math.cos(angle) * radiusX, 0, Math.sin(angle) * radiusZ);
      const position = componentPositions[index] ? componentPositions[index].clone() : defaultPosition;
      if (!componentPositions[index]) componentPositions[index] = position.clone();
      const statusKey = Object.prototype.hasOwnProperty.call(STATUS_COLORS, part.state) ? part.state : 'unknown';
      const color = STATUS_COLORS[statusKey];
      const module = componentModel(part);
      module.position.copy(position);
      module.userData.componentIndex = index;
      overlayGroup.add(module);
      const sprite = labelSprite(part.name, color);
      if (sprite) {
        sprite.position.x = position.x;
        sprite.position.z = position.z;
        sprite.userData.componentIndex = index;
        overlayGroup.add(sprite);
      }
      const destination = new THREE.Vector3(position.x, 0.38, position.z);
      const connections = (Array.isArray(part.connections) ? part.connections : [])
        .filter(connection => String(connection).includes('→') && !String(connection).toLowerCase().includes('leave unconnected'));
      const visibleConnections = connections.length ? connections : ['SIGNAL → monitored GPIO input'];
      visibleConnections.forEach((connection, connectionIndex) => {
        const lane = connectionIndex - (visibleConnections.length - 1) / 2;
        const end = new THREE.Vector3(destination.x + lane * 0.09, destination.y, destination.z);
        const start = connectionStart(part, connection, connectionIndex, visibleConnections.length);
        const lift = 0.68 + ((connectionIndex + index) % 4) * 0.07;
        addWire(start, end, color, lift);
      });
    });
    scheduleDraw();
  }

  function fallbackBoard() {
    const group = new THREE.Group();
    addBox(group, 5.2, 0.26, 2.9, 0x176b50, 0, 0, 0);
    addBox(group, 2.1, 0.24, 1.5, 0x9da7ab, 0.65, 0.23, 0, { metalness: 0.55, roughness: 0.36 });
    addBox(group, 0.75, 0.32, 0.75, 0x13212b, -2.1, 0.06, 0);
    for (let side of [-1, 1]) {
      for (let i = 0; i < 19; i += 1) {
        const x = -2.3 + (i / 18) * 4.6;
        addBox(group, 0.08, 0.08, 0.12, 0xd9c37a, x, -0.02, side * 1.38, { metalness: 0.56, roughness: 0.3 });
      }
    }
    boardHalfX = 2.6;
    boardHalfZ = 1.45;
    boardGroup.add(group);
    boardModelLoaded = true;
    buildOverlays();
  }

  function loadBoard() {
    report('Loading the local CC0 ESP32 board model with Three.js…');
    const loader = new THREE.GLTFLoader();
    if (boardProfile !== 'esp32_30' && boardProfile !== 'esp32_38') { fallbackBoard(); report('Showing a procedural board for this variant; GPIO labels and logical endpoints follow the selected profile.'); fitRenderer(); return; }
    loader.load('assets/esp32-devkitc-v4.glb', gltf => {
      const model = gltf.scene;
      const bounds = new THREE.Box3().setFromObject(model);
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      const width = Math.max(size.x, size.z, 0.001);
      const scale = 5.2 / width;
      model.scale.setScalar(scale);
      model.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
      model.traverse(object => {
        if (!object.isMesh) return;
        object.castShadow = true;
        object.receiveShadow = true;
      });
      boardHalfX = Math.max(1.4, (size.x * scale) / 2);
      boardHalfZ = Math.max(0.85, (size.z * scale) / 2);
      boardGroup.add(model);
      boardModelLoaded = true;
      report('Three.js loaded the local CC0 ESP32-DevKitC V4 model. Component paths are logical overlays.');
      buildOverlays();
      fitRenderer();
    }, undefined, () => {
      fallbackBoard();
      report('The CC0 model could not load; showing a generated schematic ESP32 board. Dashboard diagnostics remain available.');
      fitRenderer();
    });
  }

  function cameraChanged() {
    cameraPosition();
    scheduleDraw();
  }

  function pointerOnBoard(event) {
    if (!camera || !canvas) return null;
    const bounds = canvas.getBoundingClientRect();
    const x = ((event.clientX - bounds.left) / Math.max(1, bounds.width)) * 2 - 1;
    const y = -((event.clientY - bounds.top) / Math.max(1, bounds.height)) * 2 + 1;
    raycaster.setFromCamera({ x, y }, camera);
    const point = new THREE.Vector3();
    return raycaster.ray.intersectPlane(dragPlane, point) ? point : null;
  }

  function draggableIndex(event) {
    if (!overlayGroup || !camera || !canvas) return -1;
    const bounds = canvas.getBoundingClientRect();
    const x = ((event.clientX - bounds.left) / Math.max(1, bounds.width)) * 2 - 1;
    const y = -((event.clientY - bounds.top) / Math.max(1, bounds.height)) * 2 + 1;
    raycaster.setFromCamera({ x, y }, camera);
    const hits = raycaster.intersectObjects(overlayGroup.children, true);
    for (const hit of hits) {
      let object = hit.object;
      while (object) {
        if (Number.isInteger(object.userData?.componentIndex)) return object.userData.componentIndex;
        object = object.parent;
      }
    }
    return -1;
  }

  function pointerDown(event) {
    if (event.button !== undefined && event.button > 2) return;
    event.preventDefault();
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      const index = event.button === 0 && !event.shiftKey ? draggableIndex(event) : -1;
      if (index >= 0) {
        const point = pointerOnBoard(event);
        draggingIndex = index;
        draggingPointerId = event.pointerId;
        dragOffset.set(
          componentPositions[index].x - (point ? point.x : componentPositions[index].x),
          0,
          componentPositions[index].z - (point ? point.z : componentPositions[index].z),
        );
        dragStart = { x: event.clientX, y: event.clientY, mode: 'drag' };
        canvas.classList.add('is-component-dragging');
      } else {
        dragStart = { x: event.clientX, y: event.clientY, mode: event.button === 2 || event.shiftKey ? 'pan' : 'orbit' };
      }
    } else if (pointers.size === 2) {
      draggingIndex = -1;
      draggingPointerId = null;
      const points = Array.from(pointers.values());
      previousPinchDistance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
      dragStart = null;
    }
    canvas.classList.add('is-dragging');
  }

  function pointerMove(event) {
    if (!pointers.has(event.pointerId)) return;
    const previous = pointers.get(event.pointerId);
    const dx = event.clientX - previous.x;
    const dy = event.clientY - previous.y;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (draggingIndex >= 0 && event.pointerId === draggingPointerId) {
      const point = pointerOnBoard(event);
      if (point) {
        const next = componentPositions[draggingIndex] || new THREE.Vector3();
        next.set(
          THREE.MathUtils.clamp(point.x + dragOffset.x, -boardHalfX - 2.4, boardHalfX + 2.4),
          0,
          THREE.MathUtils.clamp(point.z + dragOffset.z, -boardHalfZ - 2.1, boardHalfZ + 2.1),
        );
        componentPositions[draggingIndex] = next;
        buildOverlays();
      }
      return;
    }
    userMovedCamera = true;
    if (pointers.size >= 2) {
      const points = Array.from(pointers.values());
      const distance = Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
      if (previousPinchDistance > 0 && distance > 0) view.radius = THREE.MathUtils.clamp(view.radius * previousPinchDistance / distance, 6, 34);
      previousPinchDistance = distance;
      cameraChanged();
      return;
    }
    if (!dragStart) return;
    if (dragStart.mode === 'orbit') {
      view.theta -= dx * 0.007;
      view.phi = THREE.MathUtils.clamp(view.phi + dy * 0.006, 0.16, 1.48);
    } else {
      const scale = view.radius / Math.max(1, stage.clientHeight);
      target.x -= dx * scale;
      target.z += dy * scale;
    }
    cameraChanged();
  }

  function pointerEnd(event) {
    pointers.delete(event.pointerId);
    if (event.pointerId === draggingPointerId) {
      draggingIndex = -1;
      draggingPointerId = null;
      dragOffset.set(0, 0, 0);
      canvas.classList.remove('is-component-dragging');
    }
    if (pointers.size < 2) previousPinchDistance = 0;
    if (pointers.size === 1) {
      const point = Array.from(pointers.values())[0];
      dragStart = { x: point.x, y: point.y, mode: 'orbit' };
    } else if (!pointers.size) {
      dragStart = null;
      canvas.classList.remove('is-dragging');
    }
  }

  function mount(stageElement) {
    if (!THREE || !THREE.GLTFLoader || !stageElement) {
      report('Three.js is unavailable. The dashboard diagnostics remain available.');
      return;
    }
    if (renderer) {
      fitRenderer();
      return;
    }
    stage = stageElement;
    canvas = stage.querySelector('#topology-canvas');
    status = stage.querySelector('#model-status');
    if (!canvas) return;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
      renderer.setClearColor(0x101a29, 1);
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      scene = new THREE.Scene();
      scene.background = new THREE.Color(0x101a29);
      scene.fog = new THREE.Fog(0x101a29, 22, 52);
      camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
      target = new THREE.Vector3(0, 0.16, 0);
      boardGroup = new THREE.Group();
      overlayGroup = new THREE.Group();
      scene.add(boardGroup, overlayGroup);

      const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshBasicMaterial({ color: 0x101a29 }));
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.38;
      ground.receiveShadow = true;
      scene.add(ground);
      const grid = new THREE.GridHelper(24, 48, 0x3c536c, 0x283b52);
      grid.position.y = -0.34;
      scene.add(grid);
      scene.add(new THREE.HemisphereLight(0xc7e2ff, 0x1a2634, 1.35));
      const key = new THREE.DirectionalLight(0xffffff, 2.15);
      key.position.set(-5, 10, 7);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      scene.add(key);
      const fill = new THREE.DirectionalLight(0x80b7ff, 0.72);
      fill.position.set(5, 4, -7);
      scene.add(fill);

      canvas.addEventListener('pointerdown', pointerDown);
      canvas.addEventListener('pointermove', pointerMove);
      canvas.addEventListener('pointerup', pointerEnd);
      canvas.addEventListener('pointercancel', pointerEnd);
      canvas.addEventListener('contextmenu', event => event.preventDefault());
      canvas.addEventListener('wheel', event => {
        event.preventDefault();
        userMovedCamera = true;
        view.radius = THREE.MathUtils.clamp(view.radius * (event.deltaY > 0 ? 1.1 : 0.91), 6, 34);
        cameraChanged();
      }, { passive: false });
      resizeObserver = new ResizeObserver(fitRenderer);
      resizeObserver.observe(stage);
      fitRenderer();
      loadBoard();
    } catch (error) {
      renderer = null;
      report(`The 3D renderer is unavailable: ${error.message}. Dashboard diagnostics remain available.`);
    }
  }

  function update(parts, pins) {
    const previousPositions = componentPositions;
    stateParts = Array.isArray(parts) ? parts.map(part => ({
      name: String(part.name || 'Component'),
      type: String(part.type || 'O'),
      arg: Number(part.arg),
      state: String(part.state || 'unknown'),
      connections: Array.isArray(part.connections) ? part.connections.map(connection => String(connection)) : [],
    })) : [];
    boardProfile = String(pins && pins.board || 'esp32_30');
    busPins = {
      sda: Number(pins && pins.sda) || 21,
      scl: Number(pins && pins.scl) || 22,
      board: boardProfile,
      headers: pins && pins.headers || {},
    };
    componentPositions = stateParts.map((_, index) => previousPositions[index] || null);
    const nextSignature = JSON.stringify([stateParts, busPins]);
    if (stateSignature === nextSignature) return;
    stateSignature = nextSignature;
    buildOverlays();
  }

  function reset() {
    userMovedCamera = false;
    view.theta = 0.32;
    view.phi = 0.83;
    view.radius = defaultRadius();
    target.set(0, 0.16, 0);
    cameraChanged();
  }

  function zoom(direction) {
    userMovedCamera = true;
    view.radius = THREE.MathUtils.clamp(view.radius * (direction > 0 ? 0.88 : 1.14), 6, 34);
    cameraChanged();
  }

  global.WireCheck3D = { mount, update, reset, zoom };
}(window));
