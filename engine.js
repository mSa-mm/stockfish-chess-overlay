// engine.js

let worker = null;
let readyResolve = null;
let bestMoveResolve = null;
let engineReadyPromise = null;

function initEngine() {
    if (engineReadyPromise) return engineReadyPromise;

    engineReadyPromise = (async () => {
        const jsUrl = chrome.runtime.getURL('stockfish-19-lite-single.js');
        const wasmUrl = chrome.runtime.getURL('stockfish-19-lite-single.wasm');

        const jsCode = await (await fetch(jsUrl)).text();

        // Confirmed from the real source: this build reads its wasm location from
        // self.location.hash on its OWN worker script URL, not from any Module override.
        // So we just need the Worker's URL to carry the real wasm URL after '#'.
        const blob = new Blob([jsCode], { type: 'application/javascript' });
        const blobUrl = URL.createObjectURL(blob);
        worker = new Worker(blobUrl + '#' + encodeURIComponent(wasmUrl));

        worker.onmessage = (e) => {
            const line = e.data;
            if (typeof line !== 'string') return;
            if (line === 'uciok' || line === 'readyok') {
                if (readyResolve) { readyResolve(); readyResolve = null; }
            }
            if (line.startsWith('bestmove')) {
                const move = line.split(' ')[1];
                if (bestMoveResolve) { bestMoveResolve(move); bestMoveResolve = null; }
            }
        };

        worker.postMessage('uci');
        await waitReady();
    })();

    return engineReadyPromise;
}

function waitReady() {
    return new Promise((resolve) => {
        readyResolve = resolve;
        worker.postMessage('isready');
    });
}

async function getBestMove(fen, depth = 15) {
    await initEngine();
    return new Promise((resolve) => {
        bestMoveResolve = resolve;
        worker.postMessage(`position fen ${fen}`);
        worker.postMessage(`go depth ${depth}`);
    });
}
