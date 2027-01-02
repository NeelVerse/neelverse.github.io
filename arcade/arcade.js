import { COMPUTER, HEIGHT, LOCAL, SOLO, Snake, TicTacToe, WIDTH } from "./rules.js";
import { normalizeName, RoomClient } from "./online.js";

const ONLINE = "Online multiplayer";
const byId = id => document.getElementById(id);
const modePicker = byId("mode-picker");
const nameForm = byId("names");
const firstField = nameForm.elements.first;
const secondField = nameForm.elements.second;
const status = byId("status");
const scores = byId("scores");
const board = byId("tic-board");
const snakeArea = byId("snake-area");
const canvas = byId("snake-board");
const pen = canvas.getContext("2d");
const pause = byId("pause");
const reset = byId("reset");
const historyList = byId("history-list");
const savedNames = new Map();
const historyKey = "neelverse-arcade-results-v1";
const roomEntry = byId("room-entry");
const roomStatus = byId("online-status");
const leaderPanel = byId("leaderboard-panel");
const offlineFile = document.body.classList.contains("offline");
const arrows = { arrowright: [1, 0], arrowup: [0, -1], arrowleft: [-1, 0], arrowdown: [0, 1] };
const wasd = { d: [1, 0], w: [0, -1], a: [-1, 0], s: [0, 1] };

let game = "tic";
let mode = LOCAL;
let names = [];
let round;
let timer = null;
let running = false;
let history = loadHistory();
let joining = false;
let busy = false;
let onlinePadSeat = null;
let lastRankedFinish = null;
let rankingRequest = 0;

const gameTitle = () => game === "tic" ? "Tic-tac-toe" : "Snake";
const setupKey = () => game + ":" + mode;
const text = (element, value) => {
    if (element.textContent !== value) element.textContent = value;
};
const rooms = new RoomClient({
    onState: renderOnline,
    onError: error => text(roomStatus, error.message),
});
if (new URLSearchParams(location.search).has("desktop")) document.body.classList.add("desktop");
let currentView = "play";
let rankingGame = "tic";
let recordGame = "all";
if (offlineFile) document.querySelector('[data-view="leaderboard"]').hidden = true;

function loadHistory() {
    try {
        const entries = JSON.parse(localStorage.getItem(historyKey) || "[]");
        if (!Array.isArray(entries)) return [];
        return entries.map(entry => {
            if (typeof entry !== "string") return entry;
            const [title, mode, ...parts] = entry.split(" · ");
            let result = parts.pop();
            let score;
            if (title === "Snake" && /^\d+(?:-\d+)?$/.test(result)) {
                score = Number(result.split("-")[0]);
                result = parts.pop() + " · " + result;
            }
            return { title, mode, players: parts.join(" · "), result: result || entry, score };
        }).filter(entry => entry && typeof entry.title === "string" &&
            typeof entry.result === "string" &&
            (entry.time === undefined || Number.isFinite(entry.time))).slice(0, 10);
    } catch {
        return [];
    }
}

function showHistory() {
    const ticEntries = history.filter(entry => entry.title === "Tic-tac-toe");
    const snakeEntries = history.filter(entry => entry.title === "Snake");
    const scores = snakeEntries.map(entry => entry.score ?? Number(entry.result.match(/score (\d+)/i)?.[1]))
        .filter(Number.isFinite);
    text(byId("record-count"), String(history.length));
    text(byId("tic-count"), String(ticEntries.length));
    text(byId("snake-best"), scores.length ? String(Math.max(...scores)) : "—");
    const visible = recordGame === "tic" ? ticEntries : recordGame === "snake" ? snakeEntries : history;
    const empty = byId("history-status");
    empty.hidden = visible.length > 0;
    text(empty, history.length ? "No saved results for this game." : "Finish a local match or run to start your records.");
    historyList.replaceChildren(...visible.map(entry => {
        const item = document.createElement("li");
        const gameLabel = document.createElement("strong");
        gameLabel.className = entry.title === "Snake" ? "record-snake" : "record-tic";
        gameLabel.textContent = entry.title;
        const detail = document.createElement("div");
        const result = document.createElement("strong");
        result.textContent = entry.result;
        const meta = document.createElement("small");
        meta.textContent = [entry.mode, entry.players].filter(Boolean).join(" · ");
        detail.append(result, meta);
        item.append(gameLabel, detail);
        if (typeof entry.time === "number") {
            const time = document.createElement("time");
            const date = new Date(entry.time);
            time.dateTime = date.toISOString();
            time.textContent = new Intl.DateTimeFormat(undefined, {dateStyle: "medium", timeStyle: "short"}).format(date);
            item.append(time);
        }
        return item;
    }));
}

function saveResult(result) {
    const players = names.length > 1 ? names.join(" vs ") : "";
    const score = game === "snake" ? round.players[0].score : null;
    history = [{ title: gameTitle(), mode, players, result, score, time: Date.now() }, ...history].slice(0, 10);
    try {
        localStorage.setItem(historyKey, JSON.stringify(history));
    } catch {
        // Storage can be disabled. The current session still shows results.
    }
    showHistory();
}

function setView(view) {
    if (!["play", "leaderboard", "records"].includes(view) || (offlineFile && view === "leaderboard")) {
        view = "play";
    }
    if (view !== "play" && running) toggleSnake();
    if (currentView === "play" && view === "leaderboard") rankingGame = game;
    currentView = view;
    for (const link of document.querySelectorAll("[data-view]")) {
        if (link.dataset.view === view) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
    }
    byId("play").hidden = view !== "play";
    leaderPanel.hidden = view !== "leaderboard";
    byId("records").hidden = view !== "records";
    if (view === "leaderboard") refreshLeaderboard();
    if (view === "records") showHistory();
}

function cancelClock() {
    clearTimeout(timer);
    timer = null;
    running = false;
}

function configureGame() {
    cancelClock();
    text(byId("game-title"), gameTitle());
    for (const button of document.querySelectorAll("[data-game]")) {
        button.setAttribute("aria-pressed", String(button.dataset.game === game));
    }
    const modes = game === "tic" ? [LOCAL, COMPUTER] : [SOLO, LOCAL, COMPUTER];
    if (!offlineFile) modes.push(ONLINE);
    modePicker.replaceChildren(...modes.map(option => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = option;
        button.setAttribute("aria-pressed", String(mode === option));
        button.addEventListener("click", () => {
            if (mode === option) return;
            if (mode === ONLINE) rooms.leave();
            mode = option;
            configureGame();
        });
        return button;
    }));
    const hints = mode === ONLINE ? "Create a room or join a friend with a six-character code."
        : game === "tic"
        ? (mode === COMPUTER ? "You play X. The computer plays O." : "Take turns on the same board. Connect three marks to win.")
        : (mode === LOCAL ? "Player 1 uses arrows. Player 2 uses WASD. Touch controls are also available."
            : "Use the arrow keys, WASD or the touch controls. Space starts or pauses.");
    text(byId("hint"), hints);
    byId("online-rooms").hidden = mode !== ONLINE;
    if (mode === ONLINE) {
        nameForm.hidden = true;
        roomEntry.elements.nickname.value = rooms.nickname;
        byId("server-form").elements.server.value = rooms.server;
        byId("server-panel").open = !rooms.server;
        text(roomStatus, rooms.server ? "" : "Online play needs a room server. Connect one below.");
        renderOnline(null);
        return;
    }
    if (mode === SOLO) {
        names = [];
        beginRound();
    } else {
        showNames();
    }
}

function showNames(focus = false) {
    cancelClock();
    byId("play-area").hidden = true;
    nameForm.hidden = false;
    byId("first-label").firstChild.nodeValue = mode === COMPUTER ? "Your name" : "Player 1";
    byId("second-label").hidden = mode !== LOCAL;
    secondField.disabled = mode !== LOCAL;
    const [first, second] = savedNames.get(setupKey()) || [];
    firstField.value = first || "";
    secondField.value = second || "";
    text(byId("name-note"), "Names are optional.");
    if (focus) firstField.focus();
}

function beginRound() {
    cancelClock();
    nameForm.hidden = true;
    byId("play-area").hidden = false;
    byId("edit-names").hidden = mode === SOLO;
    board.hidden = game !== "tic";
    snakeArea.hidden = game !== "snake";
    pause.hidden = game !== "snake";
    scores.hidden = game !== "snake";
    reset.hidden = false;
    text(reset, game === "tic" ? "New round" : "New run");
    if (game === "tic") {
        round = new TicTacToe();
        drawTic();
    } else {
        round = new Snake(mode);
        drawPads();
        text(status, "Ready to play");
        text(pause, "Start");
        drawSnake();
    }
}

function drawTic() {
    const cpuTurn = mode === COMPUTER && round.turn === "O" && !round.result;
    const waitingOnline = mode === ONLINE && rooms.session.seat !== (round.turn === "X" ? 0 : 1);
    for (const [index, button] of Array.from(board.children).entries()) {
        const mark = round.board[index];
        text(button, mark === "X" ? "×" : mark || " ");
        button.className = (mark ? "mark-" + mark.toLowerCase() : "") +
            (round.line?.includes(index) ? " winning" : "");
        button.setAttribute("aria-disabled", String(Boolean(mark || round.result || cpuTurn || waitingOnline)));
        button.setAttribute("aria-label",
            "Row " + (Math.floor(index / 3) + 1) + ", column " + (index % 3 + 1) + ": " + (mark || "empty"));
    }
    if (round.result === "Draw") text(status, "Draw");
    else {
        const mark = round.result || round.turn;
        const player = names[mark === "X" ? 0 : 1];
        text(status, player + " (" + mark + ")" + (round.result ? " wins" : " to move"));
    }
}

function playTic(index, computer = false) {
    if (mode === ONLINE) {
        if (!round.result && !round.board[index] &&
            rooms.session.seat === (round.turn === "X" ? 0 : 1)) {
            doRoomAction("move", { index });
        }
        return;
    }
    if (!computer && mode === COMPUTER && round.turn === "O") return;
    if (!round.play(index)) return;
    drawTic();
    if (round.result) saveResult(status.textContent);
    else if (mode === COMPUTER && round.turn === "O") {
        timer = setTimeout(() => {
            timer = null;
            playTic(round.computerMove(), true);
        }, 240);
    }
}

function drawPads() {
    const pads = byId("pads");
    pads.replaceChildren();
    round.players.forEach((player, seat) => {
        if ((seat === 1 && mode === COMPUTER) ||
            (mode === ONLINE && rooms.session.seat !== seat)) return;
        const group = document.createElement("fieldset");
        group.className = "pad";
        const legend = document.createElement("legend");
        legend.textContent = names[seat] || "Steer";
        group.append(legend);
        for (const [id, title, icon] of [
            ["arrowleft", "Left", "←"], ["arrowup", "Up", "↑"],
            ["arrowdown", "Down", "↓"], ["arrowright", "Right", "→"],
        ]) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = icon;
            button.setAttribute("aria-label", (names[seat] || "Snake") + " " + title);
            button.addEventListener("click", () => {
                if (mode === ONLINE && rooms.session.phase === "playing") {
                    steerOnline(id);
                } else if (running) round.steer(arrows[id], seat);
            });
            group.append(button);
        }
        pads.append(group);
    });
}

function drawSnake() {
    const cell = canvas.width / WIDTH;
    pen.fillStyle = "#100d0a";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.strokeStyle = "#2f271e";
    pen.lineWidth = 1;
    pen.beginPath();
    for (let x = 1; x < WIDTH; x++) {
        pen.moveTo(x * cell + .5, 0);
        pen.lineTo(x * cell + .5, canvas.height);
    }
    for (let y = 1; y < HEIGHT; y++) {
        pen.moveTo(0, y * cell + .5);
        pen.lineTo(canvas.width, y * cell + .5);
    }
    pen.stroke();
    const palette = [["#bde1bf", "#6eab88"], ["#f6d28c", "#b88646"]];
    const currentScores = [];
    round.players.forEach((player, seat) => {
        player.body.forEach(([x, y], index) => {
            pen.fillStyle = palette[seat][index ? 1 : 0];
            pen.fillRect(x * cell + 2, y * cell + 2, cell - 4, cell - 4);
        });
        currentScores.push((names[seat] || "Score") + "  " + player.score);
    });
    if (round.food) {
        pen.fillStyle = "#e27c68";
        pen.beginPath();
        pen.arc((round.food[0] + .5) * cell, (round.food[1] + .5) * cell, 7, 0, Math.PI * 2);
        pen.fill();
    }
    if (scores.dataset.value !== JSON.stringify(currentScores)) {
        scores.dataset.value = JSON.stringify(currentScores);
        scores.replaceChildren(...currentScores.map(label => {
            const span = document.createElement("span");
            span.textContent = label;
            return span;
        }));
    }
}

function tick() {
    round.step();
    drawSnake();
    if (round.result) {
        cancelClock();
        const result = typeof round.winner === "number" ? names[round.winner] + " wins"
            : round.winner || round.result;
        text(status, result);
        text(pause, "Play again");
        saveResult(result + " · " + round.players.map(player => player.score).join("–"));
    } else {
        timer = setTimeout(tick, round.delay);
    }
}

function toggleSnake() {
    if (round.result) beginRound();
    if (running) {
        cancelClock();
        text(status, "Paused");
        text(pause, "Resume");
        return;
    }
    running = true;
    text(status, "In play");
    text(pause, "Pause");
    timer = setTimeout(tick, round.delay);
}

function renderOnline(state) {
    if (mode !== ONLINE) return;
    roomEntry.hidden = Boolean(state);
    byId("room-lobby").hidden = !state;
    byId("server-panel").hidden = Boolean(state);
    byId("play-area").hidden = !state?.board;
    if (!state) {
        onlinePadSeat = null;
        return;
    }
    text(byId("room-code"), state.code);
    names = state.seats.map(seat => seat.name);
    const roster = byId("room-seats");
    const labels = state.seats.map((seat, i) => seat.name + (i === state.seat ? " (you)" : "") +
        (state.phase !== "playing" && seat.ready ? " · Ready" : ""));
    if (labels.length < 2) labels.push("Waiting for another player");
    if (JSON.stringify(labels) !== roster.dataset.labels) {
        roster.dataset.labels = JSON.stringify(labels);
        roster.replaceChildren(...labels.map(label => {
            const item = document.createElement("li");
            item.textContent = label;
            return item;
        }));
    }
    const ready = byId("room-ready");
    ready.hidden = state.phase === "playing" || state.seats.length < 2;
    ready.disabled = Boolean(state.seats[state.seat]?.ready);
    text(ready, ready.disabled ? "Ready" : state.phase === "finished" ? "Ready for rematch" : "Ready");
    byId("rename-choice").hidden = state.phase === "playing";
    if (state.phase === "playing") byId("rename-form").hidden = true;
    if (!state.board) return;

    round = state.board;
    board.hidden = state.game !== "tic";
    snakeArea.hidden = state.game !== "snake";
    scores.hidden = state.game !== "snake";
    pause.hidden = reset.hidden = byId("edit-names").hidden = true;
    if (state.game === "tic") {
        drawTic();
    } else {
        if (onlinePadSeat !== state.seat) {
            onlinePadSeat = state.seat;
            drawPads();
        }
        drawSnake();
        const { outcome } = state;
        const remaining = Math.max(0, Math.ceil((state.startsAt - state.now) / 1000));
        text(status, outcome ? (outcome.winner === "Draw" ? "Draw" : names[outcome.winner] + " wins")
            : remaining ? "Starting in " + remaining : "In play");
    }
    if (state.outcome && lastRankedFinish !== state.outcome.ended) {
        lastRankedFinish = state.outcome.ended;
        }
}

async function doRoomAction(action, values = {}) {
    if (busy) return false;
    busy = true;
    text(roomStatus, "");
    try {
        await rooms.action(action, values);
        return true;
    } catch (error) {
        text(roomStatus, error.message);
        return false;
    } finally {
        busy = false;
    }
}

const steerOnline = direction => doRoomAction("steer", { direction: direction.replace("arrow", "") });

function selectRoomAction(join) {
    joining = join;
    byId("create-choice").setAttribute("aria-pressed", String(!join));
    byId("join-choice").setAttribute("aria-pressed", String(join));
    byId("code-label").hidden = !join;
    roomEntry.elements.code.required = join;
    text(byId("enter-room"), join ? "Join room" : "Create room");
    text(roomStatus, rooms.server ? "" : "Online play needs a room server. Connect one below.");
}

async function refreshLeaderboard() {
    const request = ++rankingRequest;
    const selectedGame = rankingGame;
    const title = selectedGame === "tic" ? "Tic-tac-toe" : "Snake";
    const podium = byId("rank-cards");
    podium.hidden = true;
    for (const button of document.querySelectorAll("[data-rank-game]")) {
        button.setAttribute("aria-pressed", String(button.dataset.rankGame === selectedGame));
    }
    const table = byId("leaderboard-table");
    const result = byId("leaderboard-status");
    text(result, "Loading " + gameTitle() + " rankings…");
    table.hidden = true;
    try {
        const response = await rooms.get("leaderboard?game=" + selectedGame);
        if (request !== rankingRequest) return;
        text(result, response.rows.length ? title + " · Ranked by wins" : "No completed " + title + " matches on this server yet.");
        podium.replaceChildren(...response.rows.slice(0, 3).map((row, i) => {
            const card = document.createElement("div");
            card.className = "rank-card";
            const place = document.createElement("span");
            place.textContent = ["1st place", "2nd place", "3rd place"][i];
            const name = document.createElement("strong");
            name.textContent = row.name;
            const stat = document.createElement("small");
            stat.textContent = row.wins + (row.wins === 1 ? " win" : " wins");
            card.append(place, name, stat);
            return card;
        }));
        podium.hidden = !response.rows.length;
        table.hidden = !response.rows.length;
        byId("leader-score").hidden = selectedGame === "tic";
        byId("leaderboard-body").replaceChildren(...response.rows.map((row, index) => {
            const tr = document.createElement("tr");
            const values = [index + 1, row.name, row.wins, row.draws, row.played];
            if (selectedGame === "snake") values.push(row.best_score);
            values.forEach((value, i) => {
                const cell = document.createElement("td");
                cell.textContent = value;
                if (i === 1) {
                    const tag = document.createElement("small");
                    tag.textContent = "#" + row.tag;
                    cell.append(tag);
                }
                tr.append(cell);
            });
            return tr;
        }));
    } catch (error) {
        if (request === rankingRequest) text(result, error.message);
    }
}

for (let index = 0; index < 9; index++) {
    const button = document.createElement("button");
    button.type = "button";
    button.addEventListener("click", () => playTic(index));
    board.append(button);
}

for (const button of document.querySelectorAll("[data-game]")) {
    button.addEventListener("click", () => {
        if (game === button.dataset.game) return;
        if (mode === ONLINE) rooms.leave();
        game = button.dataset.game;
        mode = game === "tic" ? LOCAL : SOLO;
        configureGame();
    });
}

nameForm.addEventListener("submit", event => {
    event.preventDefault();
    const first = firstField.value.trim();
    const second = secondField.value.trim();
    if (mode === LOCAL && normalizeName(first || "Player 1") === normalizeName(second || "Player 2")) {
        text(byId("name-note"), "Choose a different name for each player.");
        secondField.focus();
        return;
    }
    savedNames.set(setupKey(), [first, mode === LOCAL ? second : ""]);
    names = [
        first || (mode === LOCAL ? "Player 1" : "You"),
        mode === LOCAL ? second || "Player 2" : "Computer",
    ];
    beginRound();
    (game === "tic" ? board.firstElementChild : pause).focus();
});

byId("create-choice").addEventListener("click", () => selectRoomAction(false));
byId("join-choice").addEventListener("click", () => selectRoomAction(true));
roomEntry.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy) return;
    const code = joining ? roomEntry.elements.code.value.trim().toUpperCase() : "";
    if (joining && !/^[A-Z2-9]{6}$/.test(code)) {
        text(roomStatus, "Enter the six-character room code.");
        return;
    }
    busy = true;
    text(roomStatus, "Connecting…");
    try {
        await rooms.enter(game, roomEntry.elements.nickname.value.trim(), code);
        text(roomStatus, "");
    } catch (error) {
        text(roomStatus, error.message);
    } finally {
        busy = false;
    }
});
byId("room-ready").addEventListener("click", () => doRoomAction("ready"));
byId("leave-room").addEventListener("click", () => {
    rooms.leave();
    byId("rename-form").hidden = true;
    roomEntry.elements.nickname.value = rooms.nickname;
    text(roomStatus, "");
    renderOnline(null);
});
byId("rename-choice").addEventListener("click", () => {
    const form = byId("rename-form");
    form.hidden = !form.hidden;
    if (!form.hidden) {
        form.elements.nickname.value = names[rooms.session.seat];
        form.elements.nickname.focus();
    }
});
byId("rename-form").addEventListener("submit", async event => {
    event.preventDefault();
    if (await doRoomAction("rename", { name: event.currentTarget.elements.nickname.value.trim() })) {
        byId("rename-form").hidden = true;
        onlinePadSeat = null;
    }
});
byId("copy-code").addEventListener("click", async () => {
    try {
        await navigator.clipboard.writeText(rooms.session.code);
        text(roomStatus, "Room code copied.");
    } catch {
        text(roomStatus, "Share this code: " + rooms.session.code);
    }
});
byId("server-form").addEventListener("submit", async event => {
    event.preventDefault();
    try {
        rooms.setServer(event.currentTarget.elements.server.value);
        await rooms.get("health");
        text(roomStatus, "Room server connected.");
        byId("server-panel").open = false;
    } catch (error) {
        text(roomStatus, error.message);
    }
});
for (const link of document.querySelectorAll("[data-view]")) {
    link.addEventListener("click", event => {
        event.preventDefault();
        if (location.hash !== link.hash) window.history.pushState(null, "", link.hash);
        setView(link.dataset.view);
        if (window.scrollY > link.parentElement.offsetTop) link.parentElement.scrollIntoView();
    });
}
window.addEventListener("hashchange", () => setView(location.hash.slice(1)));
byId("refresh-leaderboard").addEventListener("click", refreshLeaderboard);
for (const button of document.querySelectorAll("[data-rank-game]")) {
    button.addEventListener("click", () => {
        rankingGame = button.dataset.rankGame;
        refreshLeaderboard();
    });
}
for (const button of document.querySelectorAll("[data-record-game]")) {
    button.addEventListener("click", () => {
        recordGame = button.dataset.recordGame;
        for (const option of document.querySelectorAll("[data-record-game]")) {
            option.setAttribute("aria-pressed", String(option === button));
        }
        showHistory();
    });
}
byId("open-server").addEventListener("click", () => {
    if (mode !== ONLINE) {
        mode = ONLINE;
        configureGame();
    }
    window.history.pushState(null, "", "#play");
    setView("play");
    byId("server-panel").open = true;
    byId("server-form").elements.server.focus();
});

reset.addEventListener("click", beginRound);
pause.addEventListener("click", toggleSnake);
byId("edit-names").addEventListener("click", () => showNames(true));
document.addEventListener("keydown", event => {
    if (currentView !== "play" || game !== "snake" || !nameForm.hidden || event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.key.toLowerCase();
    if (mode === ONLINE) {
        if (rooms.session?.phase === "playing" && !event.target.closest?.("input, textarea")) {
            const id = arrows[key] ? key : ({ w: "arrowup", a: "arrowleft", s: "arrowdown", d: "arrowright" })[key];
            if (id) {
                event.preventDefault();
                if (!event.repeat) steerOnline(id);
            }
        }
        return;
    }
    if (key === " " && !event.target.closest?.("button, summary, a")) {
        event.preventDefault();
        if (!event.repeat) toggleSnake();
        return;
    }
    const direction = arrows[key] || wasd[key];
    if (direction && running) {
        event.preventDefault();
        round.steer(direction, mode === LOCAL && key in wasd ? 1 : 0);
    }
});
document.addEventListener("visibilitychange", () => {
    if (document.hidden && running) toggleSnake();
});

showHistory();
configureGame();
setView(location.hash.slice(1));
