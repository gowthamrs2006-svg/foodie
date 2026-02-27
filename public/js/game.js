let socket;
let videoElement;
let faceMesh;
let camera;
let currentFood = 100;
let opponentFood = 100;
let gameActive = false;
let mySelectedFood = null;

function initGame(roomId) {
    socket = io();
    socket.roomId = roomId;

    videoElement = document.getElementById('video');

    socket.emit('joinRoom', roomId);

    socket.on('startGame', () => {
        document.getElementById('statusTitle').innerText = "Select Your Food";
        document.getElementById('selectionScreen').classList.remove('hidden');
        document.getElementById('statusSub').innerText = "Both must pick the same food!";
    });

    socket.on('opponentSelected', (food) => {
        // Just a hint or status update
    });

    socket.on('startBattle', (data) => {
        mySelectedFood = data.food;
        const emojis = { pizza: '🍕', burger: '🍔', donut: '🍩' };
        document.getElementById('foodImage').innerText = emojis[data.food];

        document.getElementById('statusTitle').classList.add('hidden');
        document.getElementById('statusSub').classList.add('hidden');
        document.getElementById('selectionScreen').classList.add('hidden');
        document.getElementById('battleScreen').classList.remove('hidden');

        startGameEngine();
    });

    socket.on('opponentProgress', (value) => {
        opponentFood = value;
        document.getElementById('oppBar').style.width = value + '%';
        document.getElementById('oppPercent').innerText = value + '%';
    });

    socket.on('gameOver', (data) => {
        gameActive = false;
        showResult(data.result, data.opponentProgress || data.winnerProgress);
    });

    socket.on('opponentDisconnected', () => {
        if (gameActive) {
            gameActive = false;
            showResult('WIN', 'Opponent Disconnected');
        }
    });

    // Food Selection
    document.querySelectorAll('.food-item').forEach(item => {
        item.addEventListener('click', () => {
            document.querySelectorAll('.food-item').forEach(i => i.classList.remove('selected'));
            item.classList.add('selected');
            const food = item.getAttribute('data-food');
            socket.emit('foodSelected', food);
        });
    });
}

function startGameEngine() {
    gameActive = true;

    // Initialize MediaPipe FaceMesh
    faceMesh = new FaceMesh({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`,
    });

    faceMesh.setOptions({
        maxNumFaces: 1,
        refineLandmarks: true,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5
    });

    faceMesh.onResults(onResults);

    camera = new Camera(videoElement, {
        onFrame: async () => {
            await faceMesh.send({ image: videoElement });
        },
        width: 640,
        height: 480
    });
    camera.start();

    // Game loop (200ms tick)
    setInterval(() => {
        if (!gameActive) return;

        const ratio = window.mouthRatio || 0;
        let reduction = 0;

        if (ratio > 0.7) reduction = 4;
        else if (ratio > 0.4) reduction = 2;
        else if (ratio > 0.2) reduction = 1;

        if (reduction > 0) {
            currentFood -= reduction;
            if (currentFood < 0) currentFood = 0;

            updateUI();
            socket.emit('progressUpdate', currentFood);

            if (currentFood === 0) {
                socket.emit('playerFinished');
                gameActive = false;
            }
        }
    }, 200);
}

function onResults(results) {
    if (!results.multiFaceLandmarks || results.multiFaceLandmarks.length === 0) return;

    const landmarks = results.multiFaceLandmarks[0];

    // Landmarks for mouth:
    // Upper lip bottom: 13
    // Lower lip top: 14
    // Left edge: 61
    // Right edge: 291

    const upper = landmarks[13];
    const lower = landmarks[14];

    const dist = Math.abs(upper.y - lower.y);

    // Normalization (relative to face size)
    // Distance between eyes or face height
    const faceTop = landmarks[10];
    const faceBottom = landmarks[152];
    const faceHeight = Math.abs(faceTop.y - faceBottom.y);

    const ratio = (dist / faceHeight) * 10; // Scaled for better thresholding

    window.mouthRatio = ratio;

    // Hand and Mouth animation sync
    const hand = document.getElementById('hand');
    if (ratio > 0.2) {
        hand.style.transform = `translateY(${-ratio * 20}px) scale(${1 + ratio * 0.2})`;
    } else {
        hand.style.transform = `translateY(0) scale(1)`;
    }
}

function updateUI() {
    document.getElementById('myBar').style.width = currentFood + '%';
    document.getElementById('myPercent').innerText = currentFood + '%';

    const foodImg = document.getElementById('foodImage');
    foodImg.style.transform = `scale(${currentFood / 100})`;

    foodImg.classList.add('bite-anim');
    setTimeout(() => foodImg.classList.remove('bite-anim'), 200);
}

function showResult(result, info) {
    const screen = document.getElementById('resultScreen');
    const title = document.getElementById('resultTitle');
    const msg = document.getElementById('resultMsg');

    screen.classList.remove('hidden');

    if (result === 'WIN') {
        title.innerText = "🔥 YOU WIN!";
        title.className = "winner";
        msg.innerText = info === 'Opponent Disconnected' ? info : `Opponent finished at ${info}%`;
    } else {
        title.innerText = "😢 YOU LOST";
        title.className = "loser";
        msg.innerText = "Opponent finished first!";
    }
}
