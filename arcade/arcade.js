import { COMPUTER, HEIGHT, LOCAL, SOLO, Snake, TicTacToe, WIDTH } from "./rules.js";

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
const arrows = { arrowright: [1, 0], arrowup: [0, -1], arrowleft: [-1, 0], arrowdown: [0, 1] };
const wasd = { d: [1, 0], w: [0, -1], a: [-1, 0], s: [0, 1] };

let game = "tic";
let mode = LOCAL;
let names = [];
let round;
let timer = null;
let running = false;
let history = loadHistory();

const gameTitle = () => game === "tic" ? "Tic-tac-toe" : "Snake";
const setupKey = () => game + ":" + mode;
const text = (element, value) => {
    if (element.textContent !== value) element.textContent = value;
};

function loadHistory() {
    try {
        const entries = JSON.parse(localStorage.getItem(historyKey) || "[]");
        return Array.isArray(entries)
            ? entries.filter(item => typeof item === "string").slice(0, 10)
            : [];
    } catch {
        return [];
    }
}

function showHistory() {
    historyList.replaceChildren(...(history.length ? history : ["No finished games yet."]).map(entry => {
        const item = document.createElement("li");
        item.textContent = entry;
        return item;
    }));
}

function saveResult(result) {
    const players = names.length > 1 ? " · " + names.join(" vs ") : "";
    history = [gameTitle() + " · " + mode + players + " · " + result, ...history].slice(0, 10);
    try {
        localStorage.setItem(historyKey, JSON.stringify(history));
    } catch {
        // Storage can be disabled. The current session still shows results.
    }
    showHistory();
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
    modePicker.replaceChildren(...modes.map(option => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = option;
        button.setAttribute("aria-pressed", String(mode === option));
        button.addEventListener("click", () => {
            if (mode === option) return;
            mode = option;
            configureGame();
        });
        return button;
    }));
    const hints = game === "tic"
        ? (mode === COMPUTER ? "You play X. The computer plays O." : "Take turns on the same board. Connect three marks to win.")
        : (mode === LOCAL ? "Player 1 uses arrows. Player 2 uses WASD. Touch controls are also available."
            : "Use the arrow keys, WASD or the touch controls. Space starts or pauses.");
    text(byId("hint"), hints);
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
    for (const [index, button] of Array.from(board.children).entries()) {
        const mark = round.board[index];
        text(button, mark === "X" ? "×" : mark || " ");
        button.className = (mark ? "mark-" + mark.toLowerCase() : "") +
            (round.line?.includes(index) ? " winning" : "");
        button.setAttribute("aria-disabled", String(Boolean(mark || round.result || cpuTurn)));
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
        if (seat === 1 && mode === COMPUTER) return;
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
                if (running) round.steer(arrows[id], seat);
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

for (let index = 0; index < 9; index++) {
    const button = document.createElement("button");
    button.type = "button";
    button.addEventListener("click", () => playTic(index));
    board.append(button);
}

for (const button of document.querySelectorAll("[data-game]")) {
    button.addEventListener("click", () => {
        if (game === button.dataset.game) return;
        game = button.dataset.game;
        mode = game === "tic" ? LOCAL : SOLO;
        configureGame();
    });
}

nameForm.addEventListener("submit", event => {
    event.preventDefault();
    const first = firstField.value.trim();
    const second = secondField.value.trim();
    savedNames.set(setupKey(), [first, mode === LOCAL ? second : ""]);
    names = [
        first || (mode === LOCAL ? "Player 1" : "You"),
        mode === LOCAL ? second || "Player 2" : "Computer",
    ];
    beginRound();
    (game === "tic" ? board.firstElementChild : pause).focus();
});

reset.addEventListener("click", beginRound);
pause.addEventListener("click", toggleSnake);
byId("edit-names").addEventListener("click", () => showNames(true));
document.addEventListener("keydown", event => {
    if (game !== "snake" || !nameForm.hidden || event.altKey || event.ctrlKey || event.metaKey) return;
    const key = event.key.toLowerCase();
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
