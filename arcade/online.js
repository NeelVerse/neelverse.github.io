import { defaultRoomServer } from "./online-config.js";

const settingsKey = "neelverse-arcade-room-server-v1";
const identityKey = "neelverse-arcade-player-v1";
const nicknameKey = "neelverse-arcade-nickname-v1";
const localStorageGet = key => {
    try { return localStorage.getItem(key) || ""; } catch { return ""; }
};
const localStorageSet = (key, value) => {
    try { localStorage.setItem(key, value); } catch { /* Temporary browser session. */ }
};

export const normalizeName = name => name.trim().normalize("NFKC").replace(/\s+/gu, " ").toLowerCase();

function makeToken() {
    return [...crypto.getRandomValues(new Uint8Array(24))]
        .map(byte => byte.toString(16).padStart(2, "0")).join("");
}

function validServer(input) {
    const url = new URL(input);
    const local = location.protocol === "http:" &&
        (url.origin === location.origin || /^(localhost|127\.0\.0\.1)$/.test(url.hostname));
    if ((!local && url.protocol !== "https:") ||
        url.username || url.password || url.search || url.hash || url.pathname !== "/") {
        throw new Error("Enter an HTTPS server origin, without a path.");
    }
    return url.origin;
}

export class RoomClient {
    constructor({ onState, onError }) {
        this.onState = onState;
        this.onError = onError;
        this.server = localStorageGet(settingsKey) || defaultRoomServer ||
            (location.protocol === "http:" ? location.origin : "");
        this.nickname = localStorageGet(nicknameKey);
        this.session = null;
        this.timer = null;
        this.tokens = new Map();
        this.version = 0;
    }

    setServer(value) {
        const origin = validServer(value.trim());
        this.leave();
        this.server = origin;
        localStorageSet(settingsKey, origin);
    }

    async get(path, input, { server = this.server, authorized = false } = {}) {
        if (!server) throw new Error("No room server is configured. Enter a server URL to connect.");
        const headers = {};
        if (authorized) {
            const identity = identityKey + ":" + server;
            let token = this.tokens.get(server) || localStorageGet(identity);
            if (!/^[0-9a-f]{48}$/.test(token)) {
                token = makeToken();
                localStorageSet(identity, token);
            }
            this.tokens.set(server, token);
            headers.Authorization = "Bearer " + token;
        }
        if (input) headers["Content-Type"] = "application/json";
        let result;
        try {
            result = await fetch(server + "/api/" + path, {
                method: input ? "POST" : "GET", headers,
                body: input ? JSON.stringify(input) : undefined,
                signal: AbortSignal.timeout(5000),
            });
        } catch {
            throw new Error("Could not reach the room server.");
        }
        const response = await result.json().catch(() => ({}));
        if (!result.ok) {
            const error = new Error(response.error || "The room server could not complete that request.");
            error.status = result.status;
            throw error;
        }
        if (!Object.keys(response).length) throw new Error("The server sent an invalid response.");
        return response;
    }

    async enter(game, nickname, code) {
        const version = this.version;
        const response = await this.get(code ? "rooms/" + code : "rooms",
            { action: code ? "join" : "create", game, name: nickname }, { authorized: true });
        if (version !== this.version) return;
        this.nickname = nickname;
        localStorageSet(nicknameKey, nickname);
        this.accept(response);
        this.poll(version);
    }

    async action(action, details = {}) {
        if (!this.session) return;
        const version = this.version;
        const result = await this.get("rooms/" + this.session.code,
            { action, ...details }, { authorized: true });
        if (version !== this.version) return;
        if (action === "rename") {
            this.nickname = details.name;
            localStorageSet(nicknameKey, details.name);
        }
        this.accept(result);
    }

    accept(result) {
        if (this.session && result.revision < this.session.revision) return;
        this.session = result;
        this.onState(result);
    }

    poll(version) {
        if (version !== this.version || !this.session) return;
        const speed = this.session.game === "snake" && this.session.phase === "playing"
            ? 105 : 475;
        this.timer = setTimeout(async () => {
            if (version !== this.version || !this.session) return;
            try {
                const result = await this.get("rooms/" + this.session.code, null,
                    { authorized: true });
                if (version === this.version) this.accept(result);
            } catch (error) {
                if (version !== this.version) return;
                if (error.status === 404 || error.status === 403) {
                    this.discard();
                    this.onState(null);
                }
                this.onError(error);
            }
            this.poll(version);
        }, speed);
    }

    discard() {
        this.version++;
        clearTimeout(this.timer);
        this.session = null;
    }

    leave() {
        const room = this.session;
        this.discard();
        if (room) {
            this.get("rooms/" + room.code, { action: "leave" },
                { authorized: true }).catch(() => {});
        }
    }
}
