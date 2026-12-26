
// ESP8266 IP ADDRESS
const ESP_IP = "10.103.224.215";

const BASE_URL = `http://${ESP_IP}`;

// Movement state
let activeCommand = null;
let movementTimer = null;
let emergencyLocked = false;

// Send command to ESP8266
async function sendCommand(command) {

    try {

        const response = await fetch(
            `${BASE_URL}/move?cmd=${command}`,
            {
                method: "GET",
                cache: "no-store"
            }
        );

        const result = await response.text();

        document.getElementById("message").textContent =
            result;

        return response.ok;

    } catch (error) {

        document.getElementById("message").textContent =
            "Connection error! Check WiFi.";

        return false;
    }
}


// Start movement
function startMovement(command) {

    if (emergencyLocked) return;

    if (activeCommand === command) return;

    clearInterval(movementTimer);

    activeCommand = command;

    sendCommand(command);

    document.getElementById("robotCommand").textContent =
        command;

    // Refresh command before ESP8266 timeout
    movementTimer = setInterval(() => {

        if (activeCommand === command) {
            sendCommand(command);
        }

    }, 300);
}


// Stop movement
function stopMovement() {

    clearInterval(movementTimer);

    movementTimer = null;
    activeCommand = null;

    sendCommand("S");

    document.getElementById("robotCommand").textContent =
        "STOP";
}


// Direction button controls
document.querySelectorAll(".move-btn").forEach(button => {

    const command = button.dataset.cmd;

    button.addEventListener("pointerdown", event => {

        event.preventDefault();

        button.setPointerCapture(event.pointerId);

        startMovement(command);
    });

    button.addEventListener("pointerup", event => {

        event.preventDefault();

        if (activeCommand === command) {
            stopMovement();
        }
    });

    button.addEventListener("pointercancel", () => {

        if (activeCommand === command) {
            stopMovement();
        }
    });

});


// Stop button
document.getElementById("stop").addEventListener(
    "click", () => {

        emergencyLocked = false;

        stopMovement();

    }
);


// Emergency stop
document.getElementById("emergency").addEventListener(
    "click", async () => {

        clearInterval(movementTimer);

        activeCommand = null;

        emergencyLocked = true;

        await sendCommand("E");

        document.getElementById("robotCommand").textContent =
            "EMERGENCY";

        document.getElementById("emergencyStatus").textContent =
            "ACTIVE";

        document.getElementById("message").textContent =
            "EMERGENCY STOP ACTIVATED";
    }
);


// Reset emergency
document.getElementById("reset").addEventListener(
    "click", async () => {

        const success = await sendCommand("RESET");

        if (success) {

            emergencyLocked = false;

            document.getElementById("emergencyStatus").textContent =
                "OFF";

            document.getElementById("robotCommand").textContent =
                "STOP";

            document.getElementById("message").textContent =
                "Emergency Reset Successful";
        }
    }
);


// Keyboard controls
document.addEventListener("keydown", event => {

    if (event.repeat || emergencyLocked) return;

    const keys = {
        "ArrowUp": "F",
        "w": "F",
        "W": "F",

        "ArrowDown": "B",
        "s": "B",
        "S": "B",

        "ArrowLeft": "L",
        "a": "L",
        "A": "L",

        "ArrowRight": "R",
        "d": "R",
        "D": "R"
    };

    const command = keys[event.key];

    if (command) {
        event.preventDefault();
        startMovement(command);
    }
});

document.addEventListener("keyup", event => {

    const movementKeys = [
        "ArrowUp", "ArrowDown",
        "ArrowLeft", "ArrowRight",
        "w", "W", "a", "A",
        "s", "S", "d", "D"
    ];

    if (movementKeys.includes(event.key)) {
        stopMovement();
    }
});


// Stop if browser loses focus
window.addEventListener("blur", () => {
    if (activeCommand) {
        stopMovement();
    }
});

document.addEventListener("visibilitychange", () => {

    if (document.hidden && activeCommand) {
        stopMovement();
    }
});


// Read robot status
async function updateStatus() {

    try {

        const response = await fetch(
            `${BASE_URL}/status`,
            { cache: "no-store" }
        );

        if (!response.ok) return;

        const data = await response.json();

        document.getElementById("wifiStatus").textContent =
            data.wifi ? "CONNECTED" : "DISCONNECTED";

        document.getElementById("wifiStatus").className =
            data.wifi ? "online" : "offline";

        if (!activeCommand) {
            document.getElementById("robotCommand").textContent =
                data.command;
        }

        emergencyLocked = data.emergency;

        document.getElementById("emergencyStatus").textContent =
            data.emergency ? "ACTIVE" : "OFF";

    } catch (error) {

        document.getElementById("wifiStatus").textContent =
            "DISCONNECTED";

        document.getElementById("wifiStatus").className =
            "offline";
    }
}

setInterval(updateStatus, 1000);

updateStatus();
