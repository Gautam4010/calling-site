const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

let waitingUser = null; // Socket ID of user waiting for a match
const pairs = new Map(); // socketId -> partnerSocketId

function broadcastOnlineCount() {
  io.emit('online-count', io.engine.clientsCount);
}

function unpairUser(socketId, notifyPartner = true) {
  if (waitingUser === socketId) {
    waitingUser = null;
  }

  const partnerId = pairs.get(socketId);
  if (partnerId) {
    pairs.delete(socketId);
    pairs.delete(partnerId);
    if (notifyPartner) {
      io.to(partnerId).emit('partner-disconnected');
    }
  }
}

io.on('connection', (socket) => {
  broadcastOnlineCount();

  socket.on('find-partner', () => {
    unpairUser(socket.id, true);

    if (waitingUser && waitingUser !== socket.id && io.sockets.sockets.has(waitingUser)) {
      const partnerId = waitingUser;
      waitingUser = null;

      pairs.set(socket.id, partnerId);
      pairs.set(partnerId, socket.id);

      // Partner who was waiting initiates the WebRTC offer
      io.to(partnerId).emit('matched', { initiator: true });
      io.to(socket.id).emit('matched', { initiator: false });
    } else {
      waitingUser = socket.id;
      socket.emit('waiting');
    }
  });

  socket.on('signal', (data) => {
    const partnerId = pairs.get(socket.id);
    if (partnerId) {
      io.to(partnerId).emit('signal', data);
    }
  });

  socket.on('chat-message', (message) => {
    const partnerId = pairs.get(socket.id);
    if (partnerId && typeof message === 'string' && message.trim()) {
      io.to(partnerId).emit('chat-message', message.trim().slice(0, 500));
    }
  });

  socket.on('stop-search', () => {
    unpairUser(socket.id, true);
  });

  socket.on('disconnect', () => {
    unpairUser(socket.id, true);
    broadcastOnlineCount();
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
