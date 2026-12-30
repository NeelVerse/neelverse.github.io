export const SOLO = "Solo";
export const LOCAL = "Two players";
export const COMPUTER = "Vs computer";
export const WIDTH = 24;
export const HEIGHT = 18;

const lines = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6],
    [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6],
];
const moveOrder = [4, 0, 2, 6, 8, 1, 3, 5, 7];
const nextMark = mark => mark === "X" ? "O" : "X";
const winningLine = board => lines.find(([a, b, c]) =>
    board[a] && board[a] === board[b] && board[a] === board[c]);
const memo = new Map();

function minimax(board, turn) {
    const key = board.join(":") + turn;
    if (memo.has(key)) return memo.get(key);
    const winner = winningLine(board);
    const empty = moveOrder.filter(index => !board[index]);
    if (winner) return (1 + empty.length) * (board[winner[0]] === "O" ? 1 : -1);
    if (!empty.length) return 0;
    const scores = empty.map(index => {
        const candidate = board.slice();
        candidate[index] = turn;
        return minimax(candidate, nextMark(turn));
    });
    const result = turn === "O" ? Math.max(...scores) : Math.min(...scores);
    memo.set(key, result);
    return result;
}

export class TicTacToe {
    board = Array(9).fill("");
    turn = "X";
    line = null;
    result = null;

    play(index) {
        if (this.result || !Number.isInteger(index) || index < 0 ||
            index >= this.board.length || this.board[index]) return false;
        this.board[index] = this.turn;
        this.line = winningLine(this.board);
        if (this.line) this.result = this.turn;
        else if (this.board.every(Boolean)) this.result = "Draw";
        else this.turn = nextMark(this.turn);
        return true;
    }

    computerMove() {
        if (this.result || this.turn !== "O") return null;
        let bestIndex = null;
        let bestScore = -Infinity;
        for (const index of moveOrder.filter(move => !this.board[move])) {
            const candidate = this.board.slice();
            candidate[index] = "O";
            const score = minimax(candidate, "X");
            if (score > bestScore) {
                bestIndex = index;
                bestScore = score;
            }
        }
        return bestIndex;
    }
}

export const directions = [[1, 0], [0, -1], [-1, 0], [0, 1]];
const key = ([x, y]) => x + "," + y;
const inside = ([x, y]) => x >= 0 && x < WIDTH && y >= 0 && y < HEIGHT;
const add = ([x, y], [dx, dy]) => [x + dx, y + dy];
const makeSnake = (x, y, dx) => ({
    body: [[x, y], [x - dx, y], [x - 2 * dx, y]],
    direction: [dx, 0], queued: null, score: 0,
});

function canTurn(player, direction) {
    return player.direction[0] + direction[0] !== 0 ||
           player.direction[1] + direction[1] !== 0;
}

function nextHead(player, direction = player.queued || player.direction) {
    return add(player.body[0], direction);
}

export class Snake {
    constructor(mode) {
        this.mode = mode;
        this.players = mode === SOLO ? [makeSnake(12, 9, 1)]
            : [makeSnake(8, 6, 1), makeSnake(17, 12, -1)];
        this.food = this.spawnFood();
        this.result = null;
        this.winner = null;
    }

    steer(direction, seat = 0) {
        const player = this.players[seat];
        if (player && !player.queued && canTurn(player, direction) &&
            key(direction) !== key(player.direction)) player.queued = direction;
    }

    get delay() {
        return Math.max(65, 155 - 8 * this.players.reduce((sum, player) => sum + player.score, 0));
    }

    spawnFood() {
        const occupied = new Set(this.players.flatMap(player => player.body.map(key)));
        const free = [];
        for (let y = 0; y < HEIGHT; y++) {
            for (let x = 0; x < WIDTH; x++) {
                if (!occupied.has(key([x, y]))) free.push([x, y]);
            }
        }
        return free.length ? free[Math.floor(Math.random() * free.length)] : null;
    }

    blocked(heads) {
        const food = key(this.food);
        const body = this.players.flatMap((player, seat) =>
            key(heads[seat]) === food ? player.body : player.body.slice(0, -1));
        return new Set(body.map(key));
    }

    step() {
        if (this.result) return;
        if (this.mode === COMPUTER) this.steer(this.computerDirection(), 1);
        const heads = this.players.map(player => nextHead(player));
        const blocked = this.blocked(heads);
        const walls = heads.map(head => !inside(head));
        const clash = new Set(heads.map(key)).size !== heads.length;
        const crashes = heads.map((head, seat) => clash || walls[seat] || blocked.has(key(head)));
        if (crashes.some(Boolean)) {
            this.result = walls.some(Boolean) ? "Hit a wall" : "Hit a snake";
            if (crashes.length === 2) {
                this.winner = crashes.every(Boolean) ? "Draw" : crashes.indexOf(false);
            }
            return;
        }

        const food = key(this.food);
        this.players.forEach((player, seat) => {
            player.direction = player.queued || player.direction;
            player.queued = null;
            if (key(heads[seat]) === food) player.score++;
            else player.body.pop();
            player.body.unshift(heads[seat]);
        });
        if (heads.some(head => key(head) === food)) {
            this.food = this.spawnFood();
            if (!this.food) {
                this.result = "Board cleared";
                if (this.players.length === 2) {
                    const difference = this.players[0].score - this.players[1].score;
                    this.winner = difference === 0 ? "Draw" : Number(difference < 0);
                }
            }
        }
    }

    computerDirection() {
        const [human, cpu] = this.players;
        const humanTarget = nextHead(human);
        let best = { direction: cpu.direction, distance: Infinity, area: -1 };
        for (const direction of directions) {
            if (!canTurn(cpu, direction)) continue;
            const head = nextHead(cpu, direction);
            const blocked = this.blocked([humanTarget, head]);
            blocked.add(key(humanTarget));
            if (!inside(head) || blocked.has(key(head))) continue;
            const { distance, area } = pathRank(head, this.food, blocked);
            if (distance < best.distance || (distance === best.distance && area > best.area)) {
                best = { direction, distance, area };
            }
        }
        return best.direction;
    }
}

function pathRank(start, food, blocked) {
    const queue = [{ cell: start, steps: 0 }];
    const visited = new Set([key(start)]);
    const target = key(food);
    let distance = Infinity;
    for (let i = 0; i < queue.length; i++) {
        const { cell, steps } = queue[i];
        if (key(cell) === target) distance = steps;
        for (const direction of directions) {
            const next = add(cell, direction);
            const id = key(next);
            if (!inside(next) || blocked.has(id) || visited.has(id)) continue;
            visited.add(id);
            queue.push({ cell: next, steps: steps + 1 });
        }
    }
    return { distance, area: visited.size };
}
