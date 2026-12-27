HEAD MOVEMENT CONTROLLED ELECTRIC VEHICLE

1. VEHICLE
   Open firmware/nodemcu/nodemcu.ino in Arduino IDE.
   Set your Wi-Fi name, password and a new vehicle key. Upload it.
   Open Serial Monitor (115200) and note the IP address.

2. WEBSITE (laptop on the same Wi-Fi, with internet for face detection)
   Windows: unzip first, then double-click start.bat
   Other:   run python -m http.server 8000 in this folder and open
            http://localhost:8000/control.html
   Allow the camera, and allow local network access if the browser asks.
   Enter the IP and vehicle key once. They are remembered.

3. FIRST TEST: lift the vehicle so the wheels do not touch the ground.
   Check forward, backward, left, right, and that every stop works.
   If left and right are swapped, change FACE_SIGN in js/gestures.js.
   If a gesture is too hard or too easy, change the numbers there.

The control panel does not work from an online HTTPS host, because the
browser blocks HTTPS pages from calling the vehicle over plain HTTP.
The information page (index.html) can be hosted anywhere.
