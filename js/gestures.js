// Turns face measurements into safe vehicle commands. No browser code here, so it can be tested.
export const SETTINGS = {
    TURN: 0.12,          // head turn needed to steer
    FACE_SIGN: -1,       // change to 1 if left and right are swapped
    MOUTH_ON: 0.45, MOUTH_OFF: 0.30,
    BROW_ON: 0.50, BROW_OFF: 0.30,
    EYES_CLOSED: 0.55,
    FORWARD_HOLD: 300,   // ms
    BACK_HOLD: 500,
    STOP_HOLD: 1000,     // eyes closed this long = lock
    UNLOCK_HOLD: 2000,   // eyebrows up this long = unlock
    LOST_LOCK: 1000      // face missing this long = lock
};

export function createController(cfg = SETTINGS) {
    let locked = true, needRest = false, movement = "S", center = 0, last = 0;
    const since = {};
    const held = (name, on, now, ms) => {
        if (!on) { delete since[name]; return false; }
        since[name] ??= now;
        return now - since[name] >= ms;
    };
    function lock() {
        locked = true;
        movement = "S";
        for (const k in since) delete since[k];
    }
    function calibrate() { if (Math.abs(last) < 0.2) center = last; }
    function unlock() { calibrate(); locked = false; needRest = true; movement = "S"; }

    // face: null when no face, else { turn, mouth, brow, eyes }
    function update(face, now) {
        if (!face) {
            movement = "S";
            const gone = held("lost", true, now, cfg.LOST_LOCK);
            delete since.eyes; delete since.unlock; delete since.f; delete since.b;
            if (gone) locked = true;
            return { movement, steering: "C", locked };
        }
        delete since.lost;
        last = face.turn;
        const turn = (face.turn - center) * cfg.FACE_SIGN;
        const steering = turn > cfg.TURN ? "R" : turn < -cfg.TURN ? "L" : "C";
        const closed = face.eyes > cfg.EYES_CLOSED;

        if (closed) {
            movement = "S";
            delete since.unlock; delete since.f; delete since.b;
            if (held("eyes", true, now, cfg.STOP_HOLD)) locked = true;
        } else {
            delete since.eyes;
            if (locked) {
                movement = "S";
                if (held("unlock", face.brow > cfg.BROW_ON, now, cfg.UNLOCK_HOLD)) {
                    delete since.unlock;
                    unlock();
                }
            } else if (needRest) {
                // Face must relax after unlocking, so the vehicle never jumps
                if (face.mouth < cfg.MOUTH_OFF && face.brow < cfg.BROW_OFF) needRest = false;
            } else {
                const mouth = face.mouth > (movement === "F" ? cfg.MOUTH_OFF : cfg.MOUTH_ON);
                const brow = face.brow > (movement === "B" ? cfg.BROW_OFF : cfg.BROW_ON);
                const f = held("f", mouth, now, cfg.FORWARD_HOLD);
                const b = held("b", brow, now, cfg.BACK_HOLD);
                movement = mouth && brow ? "S" : f ? "F" : b ? "B" : "S";
            }
        }
        return { movement, steering, locked };
    }
    return { update, lock, unlock, calibrate, isLocked: () => locked };
}
