const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const QRCode = require('qrcode');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// In-memory room storage
const rooms = {};

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// Routes
app.get('/', (req, res) => {
    res.render('home');
});

app.get('/invite', (req, res) => {
    res.render('invite');
});

app.post('/create-room', (req, res) => {
    const roomId = Math.random().toString(36).substring(2, 10).toUpperCase();
    rooms[roomId] = {
        players: [],
        progress: {},
        food: null,
        status: 'waiting' // waiting, selecting, playing, finished
    };
    res.json({ roomId });
});

app.get('/join/:roomId', (req, res) => {
    const { roomId } = req.params;
    if (!rooms[roomId]) {
        return res.render('join', { error: 'Room Expired' });
    }
    if (rooms[roomId].players.length >= 2) {
        return res.render('join', { error: 'Room Full' });
    }
    res.render('join', { roomId });
});

// Socket.io logic
io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    socket.on('joinRoom', (roomId) => {
        if (rooms[roomId] && rooms[roomId].players.length < 2) {
            rooms[roomId].players.push(socket.id);
            rooms[roomId].progress[socket.id] = 100;
            socket.join(roomId);
            socket.roomId = roomId;

            console.log(`Player ${socket.id} joined room ${roomId}`);

            if (rooms[roomId].players.length === 2) {
                rooms[roomId].status = 'selecting';
                io.to(roomId).emit('startGame');
            }
        } else {
            socket.emit('error', 'Room full or expired');
        }
    });

    socket.on('foodSelected', (food) => {
        const roomId = socket.roomId;
        if (rooms[roomId]) {
            rooms[roomId].food = food; // In this version, we just take the first selection or both must match? 
            // Requirement: "When both players selected same food: Move to Eat Battle screen"
            // Let's store individual selections
            if (!rooms[roomId].selections) rooms[roomId].selections = {};
            rooms[roomId].selections[socket.id] = food;

            const players = rooms[roomId].players;
            if (players.length === 2 &&
                rooms[roomId].selections[players[0]] &&
                rooms[roomId].selections[players[1]] &&
                rooms[roomId].selections[players[0]] === rooms[roomId].selections[players[1]]) {

                rooms[roomId].status = 'playing';
                io.to(roomId).emit('startBattle', { food: rooms[roomId].selections[players[0]] });
            } else if (Object.keys(rooms[roomId].selections).length === 2) {
                // Not the same food? Requirement says "When both players selected same food". 
                // Maybe we should just sync them or tell them to agree.
                // For simplicity, let's just emit what the other player picked.
                socket.to(roomId).emit('opponentSelected', food);
            }
        }
    });

    socket.on('progressUpdate', (progress) => {
        const roomId = socket.roomId;
        if (rooms[roomId]) {
            rooms[roomId].progress[socket.id] = progress;
            socket.to(roomId).emit('opponentProgress', progress);
        }
    });

    socket.on('playerFinished', () => {
        const roomId = socket.roomId;
        if (rooms[roomId] && rooms[roomId].status !== 'finished') {
            rooms[roomId].status = 'finished';
            socket.emit('gameOver', { result: 'WIN', opponentProgress: rooms[roomId].progress[socket.id === rooms[roomId].players[0] ? rooms[roomId].players[1] : rooms[roomId].players[0]] });
            socket.to(roomId).emit('gameOver', { result: 'LOSE', winnerProgress: 0 });
        }
    });

    socket.on('disconnect', () => {
        console.log('User disconnected:', socket.id);
        const roomId = socket.roomId;
        if (roomId && rooms[roomId]) {
            // Remove player
            rooms[roomId].players = rooms[roomId].players.filter(id => id !== socket.id);
            if (rooms[roomId].players.length === 0) {
                delete rooms[roomId];
            } else {
                // Remaining player wins
                io.to(roomId).emit('opponentDisconnected');
            }
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
