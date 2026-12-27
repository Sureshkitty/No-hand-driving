import { createController } from "./gestures.js";

const LIBRARY = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm";
const CDN = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const HEARTBEAT = 250, REQUEST_TIMEOUT = 2000, FACE_STALE = 500;

const $ = id => document.getElementById(id);
const video = $("webcam");
const controller = createController();

let ip = "", key = "", connected = false;
let output = { movement: "S", steering: "C", locked: true };
let manual = "S", lastFaceTime = 0, lastVideoTime = -1;
let lastSent = "", lastSendTime = 0, busy = false, statusBusy = false;
let landmarker = null, stream = null, starting = false;

const load = k => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const validIP = v => /^(\d{1,3}\.){3}\d{1,3}$/.test(v) && v.split(".").every(n => Number(n) <= 255);
const faceOk = () => Date.now() - lastFaceTime < FACE_STALE;

async function request(path) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT);
    try {
        const res = await fetch(`http://${ip}${path}`, { cache: "no-store", signal: abort.signal });
        if (!res.ok) throw new Error(res.status === 403 ? "Wrong vehicle key" : "HTTP " + res.status);
        return res;
    } finally { clearTimeout(timer); }
}

function setConnection(state, message) {
    $("connectionStatus").textContent = state;
    if (message) $("ipStatus").textContent = message;
}

async function checkConnection() {
    if (!ip || statusBusy) return;
    statusBusy = true;
    try {
        const data = await (await request("/status")).json();
        if (data.status !== "connected") throw new Error("Vehicle unavailable");
        if (!connected) {
            controller.lock();       // always start locked after (re)connecting
            manual = "S";
            connected = true;
            setConnection("Connected", "Vehicle found at " + ip);
        }
    } catch {
        connected = false;
        controller.lock();
        manual = "S";
        setConnection("Disconnected", "Trying again automatically...");
    } finally { statusBusy = false; }
}

function command() {
    const locked = controller.isLocked();
    const movement = locked || !faceOk() ? "S" : manual !== "S" ? manual : output.movement;
    return { movement, steering: movement === "S" ? "C" : output.steering };
}

async function send() {
    if (!connected) return;
    const { movement, steering } = command();
    const text = movement + steering;
    if (text === lastSent && Date.now() - lastSendTime < HEARTBEAT) return;
    if (busy && movement !== "S") return;   // a stop is never held back
    busy = true;
    lastSent = text;
    lastSendTime = Date.now();
    try {
        await request(`/cmd?m=${movement}&d=${steering}&k=${encodeURIComponent(key)}`);
    } catch (error) {
        connected = false;
        controller.lock();
        manual = "S";
        setConnection("Disconnected", error.message === "Wrong vehicle key"
            ? "Wrong vehicle key. Check it and press Connect."
            : "Connection lost. Trying again...");
        if (error.message === "Wrong vehicle key") ip = "";
    } finally { busy = false; }
}

function render() {
    const { movement, steering } = command();
    const locked = controller.isLocked();
    $("movementStatus").textContent = locked ? "LOCKED" : { F: "FORWARD", B: "BACKWARD", S: "STOPPED" }[movement];
    $("faceDirection").textContent = { L: "LEFT", R: "RIGHT", C: "CENTER" }[faceOk() ? output.steering : "C"];
    $("faceStatus").textContent = faceOk() ? "Face detected" : "Face not detected";
    $("lockHelp").textContent = locked
        ? "Look straight and raise your eyebrows for 2 seconds to unlock."
        : "Unlocked. Close your eyes for 1 second to lock.";
    $("lockHelp").classList.toggle("unlocked", !locked);
}

function detect() {
    // A frozen picture must not count as a face, so only new frames are read
    if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        try {
            const results = landmarker.detectForVideo(video, performance.now());
            const p = results.faceLandmarks?.[0];
            let face = null;
            if (p) {
                const width = Math.abs(p[454].x - p[234].x);
                const score = Object.fromEntries(
                    (results.faceBlendshapes?.[0]?.categories ?? []).map(c => [c.categoryName, c.score]));
                if (width > 0.001) {
                    face = {
                        turn: (p[1].x - (p[234].x + p[454].x) / 2) / width,
                        mouth: score.jawOpen ?? 0,
                        brow: score.browInnerUp ?? 0,
                        eyes: Math.min(score.eyeBlinkLeft ?? 0, score.eyeBlinkRight ?? 0)
                    };
                    lastFaceTime = Date.now();
                }
            }
            output = controller.update(face, performance.now());
            for (const name of ["mouth", "brow", "eyes"]) $(name + "Meter").value = face?.[name] ?? 0;
        } catch (error) {
            console.error(error);
            controller.lock();
        }
        send();
        render();
    }
    requestAnimationFrame(detect);
}

const CAMERA_ERRORS = {
    NotAllowedError: "Camera permission is blocked. Click the icon left of the address bar, allow Camera, then reload.",
    NotFoundError: "No camera found. Check that a webcam is connected.",
    NotReadableError: "Camera is busy. Close Zoom, Meet, Teams or other camera apps, then try again."
};

async function startCamera() {
    if (starting) return;
    starting = true;
    $("startCamera").disabled = true;
    try {
        // Step 1: open the camera
        if (!stream) {
            if (!navigator.mediaDevices?.getUserMedia) throw new Error("Open this page as http://localhost:8000/control.html");
            $("cameraStatus").textContent = "Starting camera...";
            stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: "user" } });
            video.srcObject = stream;
            await video.play();
            stream.getVideoTracks()[0].onended = () => { controller.lock(); $("cameraStatus").textContent = "Camera disconnected. Reload the page."; };
        }
        // Step 2: load face detection (needs internet)
        $("cameraStatus").textContent = "Camera on. Loading face detection...";
        try {
            const { FaceLandmarker, FilesetResolver } = await import(LIBRARY);
            const vision = await FilesetResolver.forVisionTasks(CDN);
            landmarker ??= await FaceLandmarker.createFromOptions(vision, {
                baseOptions: { modelAssetPath: MODEL, delegate: "CPU" },
                runningMode: "VIDEO", numFaces: 1, outputFaceBlendshapes: true
            });
        } catch (error) {
            console.error(error);
            throw new Error("Camera is on, but face detection did not load. Check the internet and reload.");
        }
        $("cameraStatus").textContent = "Camera running";
        detect();
    } catch (error) {
        console.error(error);
        $("cameraStatus").textContent = CAMERA_ERRORS[error.name] || error.message;
        $("startCamera").disabled = false;
    } finally { starting = false; }
}

function stopNow() { controller.lock(); manual = "S"; send(); render(); }

$("connectBtn").onclick = async () => {
    const value = $("espIP").value.trim();
    if (!validIP(value)) return setConnection("Disconnected", "Invalid IP address");
    stopNow();
    ip = value; key = $("carKey").value; connected = false;
    save("carIP", ip); save("carKey", key);
    setConnection("Connecting...", "Looking for the vehicle...");
    await checkConnection();
};
$("startCamera").onclick = startCamera;
$("emergency").onclick = stopNow;
$("calibrate").onclick = () => { if (faceOk()) controller.calibrate(); };
$("unlock").onclick = () => { if (faceOk()) controller.unlock(); render(); };

for (const [id, value] of [["forward", "F"], ["backward", "B"]]) {
    const button = $(id);
    const release = () => { manual = "S"; send(); };
    button.addEventListener("pointerdown", e => {
        e.preventDefault();
        if (controller.isLocked()) return;
        button.setPointerCapture(e.pointerId);
        manual = value; send();
    });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach(t => button.addEventListener(t, release));
}

document.addEventListener("keydown", e => {
    if (e.target.tagName === "INPUT") return;
    const k = e.key.toUpperCase();
    if (k === "E" || k === " ") { e.preventDefault(); stopNow(); }
    else if ((k === "F" || k === "B") && !e.repeat && !controller.isLocked()) { manual = k; send(); }
});
document.addEventListener("keyup", e => {
    if (["F", "B"].includes(e.key.toUpperCase())) { manual = "S"; send(); }
});
window.addEventListener("blur", stopNow);
document.addEventListener("visibilitychange", () => { if (document.hidden) stopNow(); });

setInterval(() => { send(); render(); }, 100);
setInterval(checkConnection, 2500);

// Hands-free start: reuse the saved vehicle and open the camera
$("espIP").value = load("carIP");
$("carKey").value = load("carKey");
if (validIP($("espIP").value)) $("connectBtn").click();
startCamera();
