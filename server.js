const express = require('express');
const http = require('http');
const { Server } = require("socket.io");
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

let waitingPlayer = null;
let activeRooms = {};

io.on('connection', (socket) => {
    socket.on('login', (data) => {
        socket.username = data.username;
    });

    socket.on('findRandom', () => {
        if (waitingPlayer && waitingPlayer.id !== socket.id) {
            const roomId = `room_${waitingPlayer.id}_${socket.id}`;
            activeRooms[roomId] = { p1: waitingPlayer.id, p2: socket.id };

            socket.join(roomId);
            waitingPlayer.join(roomId);

            io.to(waitingPlayer.id).emit('matchFound', { roomId, opponentName: socket.username, isP1: true });
            io.to(socket.id).emit('matchFound', { roomId, opponentName: waitingPlayer.username, isP1: false });

            waitingPlayer = null;
        } else {
            waitingPlayer = socket;
            socket.emit('waitingForMatch');
        }
    });

    socket.on('playNumber', (data) => {
        socket.to(data.roomId).emit('opponentPlayed', { number: data.number });
    });

    socket.on('disconnect', () => {
        if (waitingPlayer && waitingPlayer.id === socket.id) {
            waitingPlayer = null;
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});