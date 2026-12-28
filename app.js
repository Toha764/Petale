import { FilesetResolver, HandLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/+esm";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import { updatePinchValues } from "./hand-controls.mjs";
const WASM_ROOT = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm";
const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const ui = {
  loading: document.querySelector("#loading"),
  statusDetail: document.querySelector("#status-detail"),
  trackingLabel: document.querySelector("#tracking-label"),
  growthState: document.querySelector("#growth-state"),
  growthNumber: document.querySelector("#growth-number"),
  bloomNumber: document.querySelector("#bloom-number"),
  meterFill: document.querySelector("#meter-fill"),
  flowerOrbit: document.querySelector("#flower-orbit"),
  flowerPickerToggle: document.querySelector("#flower-picker-toggle"),
  flowerPicker: document.querySelector("#flower-picker"),
  sprinklesToggle: document.querySelector("#sprinkles-toggle"),
  sprinkleLayer: document.querySelector("#sprinkle-layer"),
  orbitSpeed: document.querySelector("#orbit-speed"),
  orbitSpeedValue: document.querySelector("#orbit-speed-value"),
  sparkleColor: document.querySelector("#sparkle-color"),
  sparkleAmount: document.querySelector("#sparkle-amount"),
  sparkleAmountValue: document.querySelector("#sparkle-amount-value"),
};

let handLandmarker;
let cameraReady = false;
let modelReady = false;
let grow = 0;
let rawGrow = 0;
let rawBloom = 0;
let bloom = 0;
let rawBloomRotation = 0;
let bloomRotation = 0;
const rawHandValues = { grow: 0, bloom: 0, bloomRotation: 0 };
let hands = [];
let lastVideoTime = -1;
let lastUiUpdate = 0;
let capture;
let scene;
let renderer;
let camera;
let orbitAzimuth = 0;
let orbitElevation = 0.35;
let orbitDistance = 2.5;
let orbitPointer = null;
let lastOrbitX = 0;
let lastOrbitY = 0;
let lastOrbitTime = 0;
let activeFlower;
let flowerReady = false;
let flowerSelection = 0;
const flowerLoader = new GLTFLoader();
const flowerModels = new Map();

function setStatus(message) {
  ui.statusDetail.textContent = message;
}

function setupArtworkControls() {
  ui.flowerPickerToggle.addEventListener("click", () => {
    const open = ui.flowerPicker.hidden;
    ui.flowerPicker.hidden = !open;
    ui.flowerPickerToggle.setAttribute("aria-expanded", String(open));
  });

  ui.flowerPicker.addEventListener("click", (event) => {
    const choice = event.target.closest("[data-model]");
    if (!choice) return;
    ui.flowerPicker.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
    choice.setAttribute("aria-pressed", "true");
    ui.flowerPicker.hidden = true;
    ui.flowerPickerToggle.setAttribute("aria-expanded", "false");
    selectFlower(choice);
  });

  ui.sprinklesToggle.addEventListener("click", () => {
    const enabled = ui.sprinklesToggle.getAttribute("aria-pressed") !== "true";
    ui.sprinklesToggle.setAttribute("aria-pressed", String(enabled));
    ui.sprinklesToggle.textContent = enabled ? "Sparkles on" : "Sparkles off";
    ui.sprinkleLayer.hidden = !enabled;
  });

  ui.orbitSpeed.addEventListener("input", () => {
    ui.orbitSpeedValue.value = `${Number(ui.orbitSpeed.value).toFixed(1)}×`;
    ui.orbitSpeedValue.textContent = ui.orbitSpeedValue.value;
  });
  const updateSparkles = () => {
    const sparkles = ui.sprinkleLayer.children;
    const count = Math.round(Number(ui.sparkleAmount.value) * sparkles.length / 100);
    ui.sprinkleLayer.style.setProperty("--sparkle-color", ui.sparkleColor.value);
    for (let i = 0; i < sparkles.length; i += 1) sparkles[i].hidden = i >= count;
    ui.sparkleAmountValue.value = `${count} / ${sparkles.length}`;
    ui.sparkleAmountValue.textContent = ui.sparkleAmountValue.value;
  };
  ui.sparkleColor.addEventListener("input", updateSparkles);
  ui.sparkleAmount.addEventListener("input", updateSparkles);
  updateSparkles();
}

function setupFlowerViewer() {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(35, 1, 0.01, 50);
  renderer = new THREE.WebGLRenderer({ canvas: ui.flowerOrbit, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  scene.add(new THREE.HemisphereLight(0xffffff, 0x72806b, 2));
  const keyLight = new THREE.DirectionalLight(0xffffff, 2);
  keyLight.position.set(-2, 3, 4);
  scene.add(keyLight);
  renderer.setAnimationLoop((now) => {
    if (lastOrbitTime) orbitAzimuth += Math.min(now - lastOrbitTime, 40) * 0.00012;
    lastOrbitTime = now;
    updateOrbitCamera();
    renderer.render(scene, camera);
  });
  const canvas = ui.flowerOrbit;
  canvas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    orbitPointer = event.pointerId;
    lastOrbitX = event.clientX;
    lastOrbitY = event.clientY;
    canvas.setPointerCapture(event.pointerId);
  });
  window.addEventListener("pointermove", (event) => {
    if (event.pointerId !== orbitPointer) return;
    const speed = Number(ui.orbitSpeed.value) * 0.008;
    orbitAzimuth -= (event.clientX - lastOrbitX) * speed;
    orbitElevation = Math.max(-1.15, Math.min(1.15, orbitElevation + (event.clientY - lastOrbitY) * speed));
    lastOrbitX = event.clientX;
    lastOrbitY = event.clientY;
    updateOrbitCamera();
  });
  const endOrbit = (event) => {
    if (event.pointerId === orbitPointer) {
      orbitPointer = null;
      lastOrbitTime = performance.now();
    }
  };
  window.addEventListener("pointerup", endOrbit);
  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    orbitDistance = Math.max(0.9, Math.min(5, orbitDistance * Math.exp(event.deltaY * 0.001)));
    updateOrbitCamera();
  }, { passive: false });

  updateOrbitCamera();
  resizeFlowerViewer();
  window.addEventListener("resize", resizeFlowerViewer);
}

function updateOrbitCamera() {
  const horizontal = orbitDistance * Math.cos(orbitElevation);
  camera.position.set(Math.sin(orbitAzimuth) * horizontal, Math.sin(orbitElevation) * orbitDistance, Math.cos(orbitAzimuth) * horizontal);
  camera.lookAt(0, 0, 0);
}

function resizeFlowerViewer() {
  if (!renderer) return;
  const width = ui.flowerOrbit.clientWidth;
  const height = ui.flowerOrbit.clientHeight;
  if (!width || !height) return;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
}

const FLOWER_BLOOM_PARTS = {
  "blue-lily": { bloom: /^Bloom_\d+$/i },
  daisies: { bloom: /^Bloom_\d+$/i },
  hibiscus: { bloom: /^Bloom_\d+$/i },
  rose: { bloom: /^Bloom$/i },
  sunflower: { bloom: /^Bloom$/i },
  tulips: { bloom: /^Bloom_\d+$/i },
};

function tintBlueLily(model) {
  model.traverse((object) => {
    if (!object.isMesh || !/^(Bloom|Petal)/i.test(object.name)) return;
    const tintMaterial = (material) => {
      const blue = material.clone();
      blue.map = null;
      blue.color.set("#1769ff");
      blue.roughness = 0.36;
      blue.needsUpdate = true;
      return blue;
    };
    object.material = Array.isArray(object.material)
      ? object.material.map(tintMaterial)
      : tintMaterial(object.material);
  });
}

function objectMaterials(object) {
  return (Array.isArray(object.material) ? object.material : [object.material]).filter(Boolean);
}

function cloneBloomAt(source, worldPosition, name, orientationSource = source) {
  if (!source.parent) return null;
  const parent = source.parent;
  parent.updateWorldMatrix(true, false);
  const bloomClone = source.clone(true);
  bloomClone.name = name;
  bloomClone.position.copy(parent.worldToLocal(worldPosition.clone()));
  bloomClone.quaternion.copy(orientationSource.quaternion);
  bloomClone.scale.copy(source.scale);
  parent.add(bloomClone);
  return bloomClone;
}

function blueLilyBudCenters(budMesh) {
  const position = budMesh.geometry.attributes.position;
  if (!position || position.count < 2) return [];
  budMesh.updateWorldMatrix(true, false);
  const points = [];
  let minX = Infinity;
  let maxX = -Infinity;
  for (let i = 0; i < position.count; i += 1) {
    const point = budMesh.localToWorld(new THREE.Vector3().fromBufferAttribute(position, i));
    points.push(point);
    minX = Math.min(minX, point.x);
    maxX = Math.max(maxX, point.x);
  }

  const midpoint = (minX + maxX) / 2;
  const clusters = [
    { x: 0, z: 0, minY: Infinity, count: 0 },
    { x: 0, z: 0, minY: Infinity, count: 0 },
  ];
  for (const point of points) {
    const cluster = clusters[point.x < midpoint ? 0 : 1];
    cluster.x += point.x;
    cluster.z += point.z;
    cluster.minY = Math.min(cluster.minY, point.y);
    cluster.count += 1;
  }
  return clusters
    .filter((cluster) => cluster.count)
    .map((cluster) => new THREE.Vector3(cluster.x / cluster.count, cluster.minY, cluster.z / cluster.count));
}

function replaceBlueLilyBuds(model) {
  const budMeshes = [];
  const bloomNodes = [];
  model.traverse((object) => {
    if (object.isMesh && objectMaterials(object).some((material) => material.name === "Petal_Lily_Bud")) {
      budMeshes.push(object);
    }
    if (/^Bloom_\d+$/i.test(object.name)) bloomNodes.push(object);
  });
  if (!budMeshes.length || !bloomNodes.length) return;

  let nextBloomNumber = bloomNodes.length;
  for (const budMesh of budMeshes) {
    const centers = blueLilyBudCenters(budMesh);
    let replacements = 0;
    for (const center of centers) {
      const source = bloomNodes.reduce((closest, candidate) => (
        candidate.getWorldPosition(new THREE.Vector3()).distanceTo(center)
          < closest.getWorldPosition(new THREE.Vector3()).distanceTo(center)
          ? candidate
          : closest
      ));
      if (cloneBloomAt(source, center, `Bloom_${++nextBloomNumber}`)) replacements += 1;
    }
    if (replacements === centers.length && centers.length === 2) budMesh.visible = false;
  }
}

function replaceRoseBud(model) {
  let bloomNode;
  let budNode;
  model.traverse((object) => {
    if (/^Bloom$/i.test(object.name)) bloomNode = object;
    else if (/^Bud$/i.test(object.name)) budNode = object;
  });
  if (!bloomNode || !budNode) return;
  const budPosition = budNode.getWorldPosition(new THREE.Vector3());
  const replacement = cloneBloomAt(bloomNode, budPosition, "Bloom", budNode);
  if (replacement) budNode.visible = false;
}

function replaceFlowerBuds(model, flowerId) {
  if (flowerId === "blue-lily") replaceBlueLilyBuds(model);
  else if (flowerId === "rose") replaceRoseBud(model);
}

function prepareBloomParts(model, flowerId) {
  const names = FLOWER_BLOOM_PARTS[flowerId] ?? {};
  const parts = [];
  model.traverse((object) => {
    if (names.bloom?.test(object.name)) {
      parts.push({ object, baseScale: object.scale.clone(), baseRotation: object.rotation.y });
    }
  });
  if (parts.length) return parts;
  return [{ object: model, baseScale: model.scale.clone(), baseRotation: model.rotation.y }];
}

function updateFlowerBloom() {
  if (!activeFlower) return;
  for (const part of activeFlower.userData.bloomParts) {
    const scale = 0.55 + bloom * 0.95;
    part.object.scale.copy(part.baseScale).multiplyScalar(scale);
    part.object.rotation.y = part.baseRotation + bloomRotation;
  }
}

async function selectFlower(choice) {
  const selection = ++flowerSelection;
  const id = choice.dataset.model;
  const name = choice.dataset.flowerName;
  flowerReady = false;
  setStatus(`Loading ${name}…`);
  try {
    let model = flowerModels.get(id);
    if (!model) {
      const object = (await flowerLoader.loadAsync(choice.dataset.modelUrl)).scene;
      if (id === "blue-lily") tintBlueLily(object);
      replaceFlowerBuds(object, id);
      const bounds = new THREE.Box3().setFromObject(object);
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      const scale = 1.15 / Math.max(size.x, size.y, size.z);
      object.scale.setScalar(scale);
      object.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
      model = new THREE.Group();
      model.userData.bloomParts = prepareBloomParts(object, id);
      model.add(object);
      flowerModels.set(id, model);
    }
    if (selection !== flowerSelection) return;
    if (activeFlower) scene.remove(activeFlower);
    activeFlower = model;
    activeFlower.scale.setScalar(0.28 + grow * 0.72);
    scene.add(activeFlower);
    flowerReady = true;
    setStatus(cameraReady ? "Ready — show both hands" : "Flower ready; waiting for camera permission…");
  } catch (error) {
    console.error(`Could not load ${name}:`, error);
    if (selection === flowerSelection) setStatus(`${name} could not load. Check your connection and reload.`);
  }
}

function updateUi(now) {
  if (now - lastUiUpdate < 80) return;
  lastUiUpdate = now;
  const growPercent = Math.round(grow * 100);
  const bloomPercent = Math.round(bloom * 100);
  ui.growthNumber.textContent = String(growPercent);
  ui.bloomNumber.textContent = String(bloomPercent);
  ui.meterFill.style.width = `${growPercent}%`;

  if (!cameraReady || !modelReady) {
    ui.trackingLabel.textContent = "STARTING";
    ui.growthState.textContent = "Warming up the garden";
  } else if (hands.length < 2) {
    ui.trackingLabel.textContent = "LOOKING";
    ui.growthState.textContent = hands.length ? "Add your other hand for BLOOM" : "Show both hands";
  } else if (bloom > 0.78) {
    ui.trackingLabel.textContent = "BLOOMING";
    ui.growthState.textContent = "In full bloom";
  } else if (grow > 0.12) {
    ui.trackingLabel.textContent = "GROWING";
    ui.growthState.textContent = "Your flower is growing";
  } else {
    ui.trackingLabel.textContent = "READY";
    ui.growthState.textContent = "Pinch with both hands";
  }
}


async function loadHandTracker() {
  try {
    setStatus("Loading hand tracking…");
    const vision = await FilesetResolver.forVisionTasks(WASM_ROOT);
    const options = {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: "GPU" },
      runningMode: "VIDEO",
      numHands: 2,
    };
    try {
      handLandmarker = await HandLandmarker.createFromOptions(vision, options);
    } catch {
      options.baseOptions.delegate = "CPU";
      handLandmarker = await HandLandmarker.createFromOptions(vision, options);
    }
    modelReady = true;
    setStatus(cameraReady ? "Ready — show both hands" : "Hand tracking ready; waiting for camera permission…");
  } catch (error) {
    console.error("Could not load hand tracking:", error);
    setStatus("Hand tracking could not load. Check your connection and reload.");
    ui.trackingLabel.textContent = "OFFLINE";
    ui.growthState.textContent = "Could not load hand tracking";
  }
}

function makeSketch(p) {
  p.setup = () => {
    const wrap = document.querySelector("#canvas-wrap");
    const canvas = p.createCanvas(wrap.clientWidth, wrap.clientHeight);
    canvas.parent(wrap);
    p.pixelDensity(Math.min(window.devicePixelRatio || 1, 2));

    capture = p.createCapture(p.VIDEO, () => {
      cameraReady = true;
      setStatus(modelReady ? "Ready — show both hands" : "Camera ready; loading hand tracking…");
    });
    capture.elt.setAttribute("playsinline", "");
    capture.elt.muted = true;
    capture.hide();
    capture.elt.addEventListener("loadeddata", () => {
      cameraReady = true;
      setStatus(modelReady ? "Ready — show both hands" : "Camera ready; loading hand tracking…");
    }, { once: true });
    capture.elt.addEventListener("error", () => {
      setStatus("The camera could not start. Check permission and try reloading.");
    }, { once: true });
  };

  p.draw = () => {
    p.background(211, 217, 204);
    const video = capture?.elt;
    const hasVideo = video && video.readyState >= 2 && video.videoWidth > 0;
    let videoMap = null;

    if (hasVideo && !cameraReady) {
      cameraReady = true;
      setStatus(modelReady ? "Ready — show both hands" : "Camera ready; loading hand tracking…");
    }

    if (hasVideo) {
      const scale = Math.max(p.width / video.videoWidth, p.height / video.videoHeight);
      const drawWidth = video.videoWidth * scale;
      const drawHeight = video.videoHeight * scale;
      const offsetX = (p.width - drawWidth) / 2;
      const offsetY = (p.height - drawHeight) / 2;
      videoMap = { drawWidth, drawHeight, offsetX, offsetY };
      p.push();
      p.translate(p.width, 0);
      p.scale(-1, 1);
      p.image(capture, offsetX, offsetY, drawWidth, drawHeight);
      p.pop();

      if (modelReady && handLandmarker && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        try {
          const result = handLandmarker.detectForVideo(video, performance.now());
          hands = result.landmarks ?? [];
          updatePinchValues(result, rawHandValues);
          rawGrow = rawHandValues.grow;
          rawBloom = rawHandValues.bloom;
          rawBloomRotation = rawHandValues.bloomRotation;
        } catch (error) {
          console.error("Hand tracking frame failed:", error);
          hands = [];
          rawGrow = 0;
          rawBloom = 0;
          rawBloomRotation = 0;
        }
      }
    }

    grow = p.lerp(grow, rawGrow, 0.15);
    bloom = p.lerp(bloom, rawBloom, 0.15);
    bloomRotation = p.lerp(bloomRotation, rawBloomRotation, 0.15);
    updateUi(performance.now());

    if (videoMap) {
      p.noStroke();
      for (let handIndex = 0; handIndex < hands.length; handIndex += 1) {
        for (let i = 0; i < 21; i += 1) {
          if (i !== 4 && i !== 8) continue;
          const point = hands[handIndex][i];
          const x = p.width - (videoMap.offsetX + point.x * videoMap.drawWidth);
          const y = videoMap.offsetY + point.y * videoMap.drawHeight;
          p.fill(250, 246, 220, 225);
          p.circle(x, y, Math.max(5, p.width * 0.008));
          p.fill(114, 145, 91, 245);
          p.circle(x, y, Math.max(2.5, p.width * 0.004));
        }
      }
    }
    if (activeFlower) {
      activeFlower.scale.setScalar(0.28 + grow * 0.72);
      updateFlowerBloom();
    }
    if (cameraReady && modelReady && flowerReady) ui.loading.classList.add("is-hidden");
  };
  p.windowResized = () => {
    const wrap = document.querySelector("#canvas-wrap");
    p.resizeCanvas(wrap.clientWidth, wrap.clientHeight);
    resizeFlowerViewer();
  };
}
function stopCamera() {
  const stream = capture?.elt?.srcObject;
  stream?.getTracks().forEach((track) => track.stop());
  handLandmarker?.close();
}

setupArtworkControls();
setupFlowerViewer();
selectFlower(ui.flowerPicker.querySelector('[data-model="rose"]'));
if (!navigator.mediaDevices?.getUserMedia) {
  setStatus("Camera access needs a secure page. Open this on HTTPS or localhost.");
} else {
  new window.p5(makeSketch);
  loadHandTracker();
  window.addEventListener("pagehide", stopCamera, { once: true });
}
