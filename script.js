
import {
    FaceLandmarker,
    FilesetResolver
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/+esm";

// ===============================
// CONFIGURATION
// ===============================

const ESP_DEFAULT_IP = "10.246.50.215";

const THRESHOLD = 0.12;

// Change to -1 if left/right are reversed
const FACE_SIGN = 1;

const COMMAND_INTERVAL = 200;

// ===============================
// HTML ELEMENTS
// ===============================

const video = document.getElementById("webcam");
const espIP = document.getElementById("espIP");

const connectBtn = document.getElementById("connectBtn");
const ipStatus = document.getElementById("ipStatus");
const connectionStatus = document.getElementById("connectionStatus");

const movementStatus = document.getElementById("movementStatus");
const faceDirection = document.getElementById("faceDirection");
const faceStatus = document.getElementById("faceStatus");

const cameraStatus = document.getElementById("cameraStatus");
const startCamera = document.getElementById("startCamera");

// ===============================
// GLOBAL VARIABLES
// ===============================

let ESP_IP = "";
let connected = false;

let landmarker = null;
let cameraStream = null;
let detecting = false;

let movement = "S";
let steering = "C";

let faceVisible = false;
let emergency = false;

let lastFaceTime = 0;
let lastSent = "";
let lastSendTime = 0;

let busy = false;

// ===============================
// IP VALIDATION
// ===============================

function validIP(ip) {
    const parts = ip.split(".");

    return parts.length === 4 &&
        parts.every(part =>
            /^\d{1,3}$/.test(part) &&
            Number(part) >= 0 &&
            Number(part) <= 255
        );
}

// ===============================
// CONNECT NODEMCU
// ===============================

connectBtn.addEventListener("click", async () => {

    const ip = espIP.value.trim();

    if (!validIP(ip)) {
        ipStatus.textContent = "Invalid IP address";
        return;
    }

    connectBtn.disabled = true;

    ESP_IP = ip;
    connected = false;

    connectionStatus.textContent = "Connecting...";
    ipStatus.textContent = "Checking NodeMCU...";

    try {

        const controller = new AbortController();

        const timer = setTimeout(
            () => controller.abort(),
            4000
        );

        let response;

        try {
            response = await fetch(
                `http://${ESP_IP}/`,
                {
                    method: "GET",
                    mode: "cors",
                    cache: "no-store",
                    signal: controller.signal
                }
            );
        } finally {
            clearTimeout(timer);
        }

        if (!response.ok) {
            throw new Error("HTTP " + response.status);
        }

        const message = await response.text();

        if (!message.includes("Face Controlled Car")) {
            throw new Error("Unexpected NodeMCU response");
        }

        connected = true;

        lastSent = "";
        lastSendTime = 0;

        connectionStatus.textContent = "Connected";
        ipStatus.textContent = "NodeMCU connected: " + ESP_IP;

        movement = "S";
        emergency = false;

        sendCommand(true);

    } catch (error) {

        console.error("Connection error:", error);

        connected = false;
        ESP_IP = "";

        connectionStatus.textContent = "Disconnected";

        ipStatus.textContent =
            "Connection failed: " + error.message;

    } finally {

        connectBtn.disabled = false;
    }

});

// ===============================
// INITIALIZE MEDIAPIPE
// ===============================

async function initializeFaceDetection() {

    cameraStatus.textContent = "Loading face detection...";

    try {

        const vision = await FilesetResolver.forVisionTasks(
            "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
        );

        landmarker = await FaceLandmarker.createFromOptions(
            vision,
            {
                baseOptions: {
                    modelAssetPath:
                        "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",

                    delegate: "CPU"
                },

                runningMode: "VIDEO",
                numFaces: 1
            }
        );

        return true;

    } catch (error) {

        console.error("MediaPipe error:", error);

        cameraStatus.textContent =
            "Face detection initialization failed";

        return false;
    }
}

// ===============================
// START WEBCAM
// ===============================

async function startWebcam() {

    if (detecting) return;

    try {

        if (!navigator.mediaDevices?.getUserMedia) {
            throw new Error("Camera requires HTTPS or localhost");
        }

        startCamera.disabled = true;

        cameraStatus.textContent = "Starting camera...";

        cameraStream = await navigator.mediaDevices.getUserMedia({
            video: {
                width: 640,
                height: 480,
                facingMode: "user"
            },
            audio: false
        });

        video.srcObject = cameraStream;

        await video.play();

        const ready = await initializeFaceDetection();

        if (!ready) {
            throw new Error("Face detection not ready");
        }

        detecting = true;

        cameraStatus.textContent = "Camera running";

        detectFace();

    } catch (error) {

        console.error(error);

        if (cameraStream) {
            cameraStream.getTracks().forEach(track => track.stop());
            cameraStream = null;
        }

        video.srcObject = null;

        startCamera.disabled = false;

        cameraStatus.textContent = error.message;
    }
}

startCamera.addEventListener("click", startWebcam);

// ===============================
// FACE DETECTION
// ===============================

function detectFace() {

    if (!detecting || !landmarker) return;

    if (video.readyState >= 2) {

        try {

            const results = landmarker.detectForVideo(
                video,
                performance.now()
            );

            if (
                results.faceLandmarks &&
                results.faceLandmarks.length > 0
            ) {

                const points = results.faceLandmarks[0];

                const nose = points[1];
                const leftSide = points[234];
                const rightSide = points[454];

                const center =
                    (leftSide.x + rightSide.x) / 2;

                const width =
                    Math.abs(rightSide.x - leftSide.x);

                if (width > 0.001) {

                    const offset =
                        ((nose.x - center) / width) * FACE_SIGN;

                    faceVisible = true;
                    lastFaceTime = Date.now();

                    if (offset > THRESHOLD) {
                        steering = "R";
                        faceDirection.textContent = "RIGHT";
                    }
                    else if (offset < -THRESHOLD) {
                        steering = "L";
                        faceDirection.textContent = "LEFT";
                    }
                    else {
                        steering = "C";
                        faceDirection.textContent = "CENTER";
                    }

                    faceStatus.textContent = "Face detected";
                }

            } else {

                faceVisible = false;
                steering = "C";
                movement = "S";

                faceDirection.textContent = "CENTER";
                faceStatus.textContent = "Face not detected";
            }

        } catch (error) {
            console.error("Detection error:", error);
        }
    }

    requestAnimationFrame(detectFace);
}

// ===============================
// SEND COMMAND TO NODEMCU
// ===============================

async function sendCommand(force = false) {

    if (!ESP_IP || !connected || busy) return;

    // Fail-safe
    const safeMovement =
        emergency || !faceVisible ? "S" : movement;

    const safeSteering =
        safeMovement === "S" ? "C" : steering;

    const command = safeMovement + ":" + safeSteering;

    const now = Date.now();

    if (
        !force &&
        command === lastSent &&
        now - lastSendTime < 400
    ) {
        return;
    }

    busy = true;

    try {

        const controller = new AbortController();

        const timer = setTimeout(
            () => controller.abort(),
            1000
        );

        try {

            const response = await fetch(
                `http://${ESP_IP}/cmd?m=${safeMovement}&d=${safeSteering}`,
                {
                    method: "GET",
                    mode: "cors",
                    cache: "no-store",
                    signal: controller.signal
                }
            );

            if (!response.ok) {
                throw new Error("Command HTTP error");
            }

            const result = await response.text();

            if (result !== "OK") {
                throw new Error("Invalid command response");
            }

        } finally {
            clearTimeout(timer);
        }

        lastSent = command;
        lastSendTime = Date.now();

        connectionStatus.textContent = "Connected";

        movementStatus.textContent =
            safeMovement === "F" ? "FORWARD" :
            safeMovement === "B" ? "BACKWARD" :
            "STOPPED";

    } catch (error) {

        console.error("Command error:", error);

        connected = false;

        movement = "S";
        emergency = true;

        connectionStatus.textContent = "Disconnected";
        movementStatus.textContent = "STOPPED";

        ipStatus.textContent =
            "Communication lost. Reconnect.";

    } finally {

        busy = false;
    }
}

// ===============================
// MOVEMENT BUTTONS
// ===============================

function holdButton(id, command) {

    const button = document.getElementById(id);

    button.addEventListener("pointerdown", event => {

        event.preventDefault();

        if (!connected || !faceVisible || emergency) return;

        button.setPointerCapture(event.pointerId);

        movement = command;
    });

    function release() {
        movement = "S";
    }

    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
}

holdButton("forward", "F");
holdButton("backward", "B");

// ===============================
// EMERGENCY STOP
// ===============================

function emergencyStop() {

    emergency = true;
    movement = "S";
    steering = "C";

    sendCommand(true);
}

document.getElementById("emergency")
    .addEventListener("click", emergencyStop);

// ===============================
// KEYBOARD CONTROLS
// ===============================

document.addEventListener("keydown", event => {

    const key = event.key.toUpperCase();

    if (["F", "B", "E"].includes(key)) {
        event.preventDefault();
    }

    if (event.repeat) return;

    if (key === "E") {
        emergencyStop();
        return;
    }

    if (!connected || !faceVisible || emergency) return;

    if (key === "F") movement = "F";
    if (key === "B") movement = "B";
});

document.addEventListener("keyup", event => {

    const key = event.key.toUpperCase();

    if (key === "F" || key === "B") {
        movement = "S";
    }
});

// ===============================
// BROWSER FOCUS LOST
// ===============================

window.addEventListener("blur", emergencyStop);

// ===============================
// FACE LOST FAIL-SAFE
// ===============================

setInterval(() => {

    if (
        faceVisible &&
        Date.now() - lastFaceTime > 500
    ) {

        faceVisible = false;
        movement = "S";
        steering = "C";

        faceStatus.textContent = "Face not detected";
        faceDirection.textContent = "CENTER";
    }

    sendCommand();

}, COMMAND_INTERVAL);

// ===============================
// INITIAL SAFE STATE
// ===============================

movement = "S";
steering = "C";
