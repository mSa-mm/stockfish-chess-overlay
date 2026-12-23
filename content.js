// content.js

// (engine.js must run in the same content-script context; load it via manifest "js" array
//  alongside content.js, order matters: ["engine.js", "content.js"])

let lastFen = null;
let currentBestMove = null;

async function tick() {
    const boardRoot = findBoardRoot();
    if (!boardRoot) return;

    const board = readBoardState();
    const flipped = isBoardFlipped(boardRoot);
    const turn = whoseTurnNext();
    const placement = boardToFenPlacement(board);

    // Rough move-count estimate from the move list, for the FEN's trailing fields —
    // not precisely tracked, acceptable since Stockfish barely weights this for move choice.
    const moveEls = document.querySelectorAll('.node.white-move, .node.black-move');
    let filled = 0;
    for (const n of moveEls) if (n.textContent.trim()) filled++;
    const fullmove = Math.floor(filled / 2) + 1;

    // Castling 'KQkq' and en-passant '-' are placeholders, not tracked yet — see note above.
    const fen = `${placement} ${turn} KQkq - 0 ${fullmove}`;

    if (fen !== lastFen) {
        lastFen = fen;
        currentBestMove = await getBestMove(fen, 15);
        console.log('[chess-overlay] suggested move:', currentBestMove);
    }

    const canvas = ensureOverlay(boardRoot);
    const rect = positionOverlay(canvas, boardRoot);
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (currentBestMove && currentBestMove.length >= 4) {
        const squareSize = rect.width / 8;
        const fromFile = currentBestMove.charCodeAt(0) - 'a'.charCodeAt(0) + 1;
        const fromRank = parseInt(currentBestMove[1], 10);
        const toFile = currentBestMove.charCodeAt(2) - 'a'.charCodeAt(0) + 1;
        const toRank = parseInt(currentBestMove[3], 10);

        const from = squareToPixel(fromFile, fromRank, squareSize, flipped);
        const to = squareToPixel(toFile, toRank, squareSize, flipped);
        drawArrow(ctx, from, to);
    }
}

// Confirmed via a1=square-11, h1=square-81: digit 1 = file (1-8 => a-h), digit 2 = rank (1-8).
function readBoardState() {
    const pieces = document.querySelectorAll('.piece');
    const board = [];
    for (const el of pieces) {
        const classes = [...el.classList];
        const pieceClass = classes.find(c => /^[wb][pnbrqk]$/.test(c));
        const squareClass = classes.find(c => /^square-\d{2}$/.test(c));
        if (!pieceClass || !squareClass) continue;

        board.push({
            color: pieceClass[0],
            type: pieceClass[1],
            file: parseInt(squareClass.split('-')[1][0], 10),
            rank: parseInt(squareClass.split('-')[1][1], 10),
            el, // keep the element so we can get its live bounding box for the overlay
        });
    }
    return board;
}

function boardToFenPlacement(board) {
    const grid = Array.from({ length: 8 }, () => Array(8).fill(null));
    for (const p of board) grid[8 - p.rank][p.file - 1] = (p.color === 'w') ? p.type.toUpperCase() : p.type;
    return grid.map(row => {
        let out = '', empty = 0;
        for (const cell of row) {
            if (!cell) { empty++; continue; }
            if (empty) { out += empty; empty = 0; }
            out += cell;
        }
        if (empty) out += empty;
        return out;
    }).join('/');
}

// Finds the board root element. We don't know its exact ID/tag for certain across all page
// layouts, so this looks for the element that actually HAS .piece children, rather than
// hardcoding 'wc-chess-board' or '#board-single' — more resilient to markup differences.
function findBoardRoot() {
    const anyPiece = document.querySelector('.piece');
    if (!anyPiece) return null;
    let node = anyPiece.parentElement;
    while (node && !node.querySelector) node = node.parentElement;
    return node; // immediate parent containing all .piece elements
}

// True if board is showing Black at the bottom (White's home rank at top of screen).
// Confirmed real: chess.com applies a literal "flipped" class to the board root for this.
function isBoardFlipped(boardRoot) {
    return boardRoot ? boardRoot.classList.contains('flipped') : false;
}

// Whose move is next, from the move list — NOT guessed, read from real move entries.
// chess.com's move list (per your screenshot) has numbered rows like "1. e4 e5", "2. f3 ...".
// Counting filled half-move entries tells us: even count => White to move, odd => Black to move.
function whoseTurnNext() {
    const nodes = document.querySelectorAll('.node.white-move, .node.black-move');
    let whiteCount = 0, blackCount = 0;
    for (const n of nodes) {
        if (!n.textContent.trim()) continue; // empty placeholder for a move not yet played
        if (n.classList.contains('white-move')) whiteCount++;
        else blackCount++;
    }
    return (whiteCount > blackCount) ? 'b' : 'w'; // white moved one more time than black => black's turn
}

// --- Overlay canvas setup ---

let overlayCanvas = null;

function ensureOverlay(boardRoot) {
    if (overlayCanvas) return overlayCanvas;
    const canvas = document.createElement('canvas');
    canvas.style.position = 'absolute';
    canvas.style.pointerEvents = 'none'; // never intercept clicks, boardRoot stays fully usable
    canvas.style.zIndex = '9999';
    document.body.appendChild(canvas);
    overlayCanvas = canvas;
    return canvas;
}

function positionOverlay(canvas, boardRoot) {
    const rect = boardRoot.getBoundingClientRect();
    canvas.style.left = `${rect.left + window.scrollX}px`;
    canvas.style.top = `${rect.top + window.scrollY}px`;
    canvas.width = rect.width;
    canvas.height = rect.height;
    return rect;
}

// Converts (file, rank) to pixel center, accounting for board flip. squareSize = rect.width/8.
function squareToPixel(file, rank, squareSize, flipped) {
    const col = flipped ? (8 - file) : (file - 1);
    const row = flipped ? (rank - 1) : (8 - rank);
    return { x: col * squareSize + squareSize / 2, y: row * squareSize + squareSize / 2 };
}

function drawArrow(ctx, from, to) {
    ctx.strokeStyle = 'rgba(255, 170, 0, 0.9)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    // arrowhead
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    ctx.beginPath();
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x - 14 * Math.cos(angle - Math.PI / 7), to.y - 14 * Math.sin(angle - Math.PI / 7));
    ctx.lineTo(to.x - 14 * Math.cos(angle + Math.PI / 7), to.y - 14 * Math.sin(angle + Math.PI / 7));
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 170, 0, 0.9)';
    ctx.fill();
}


// Replace the old scheduleTick's call to tick() — tick is now async, same polling shell works:
let tickRunning = false;
function scheduleTick() {
    if (tickRunning) return;
    tickRunning = true;
    requestAnimationFrame(() => {
        tick().finally(() => {
            tickRunning = false;
            setTimeout(scheduleTick, 300); // slightly slower now since engine calls take real time
        });
    });
}
initEngine();
scheduleTick();
