const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

let waitingQueue = []; // Array of { id, interests: string[], nickname, userId }
const pairs = new Map(); // socketId -> partnerSocketId
const userToSocket = new Map(); // userId -> socketId
const socketToUser = new Map(); // socketId -> { userId, nickname }

function broadcastOnlineCount() {
  io.emit('online-count', io.engine.clientsCount);
}

function removeFromQueue(socketId) {
  waitingQueue = waitingQueue.filter((u) => u.id !== socketId);
}

function unpairUser(socketId, notifyPartner = true) {
  removeFromQueue(socketId);

  const partnerId = pairs.get(socketId);
  if (partnerId) {
    pairs.delete(socketId);
    pairs.delete(partnerId);
    if (notifyPartner) {
      io.to(partnerId).emit('partner-disconnected');
    }
  }
}

function findBestMatch(socketId, interests) {
  // Clean stale sockets
  waitingQueue = waitingQueue.filter((u) => u.id !== socketId && io.sockets.sockets.has(u.id));
  if (waitingQueue.length === 0) return null;

  if (interests.length > 0) {
    const idx = waitingQueue.findIndex((u) =>
      u.interests.some((tag) => interests.includes(tag))
    );
    if (idx !== -1) {
      return waitingQueue.splice(idx, 1)[0];
    }
  }

  return waitingQueue.shift();
}

io.on('connection', (socket) => {
  broadcastOnlineCount();

  socket.on('register-user', ({ userId, nickname }) => {
    if (!userId || typeof userId !== 'string') return;
    const cleanId = userId.trim().slice(0, 24);
    const cleanName = typeof nickname === 'string' && nickname.trim() ? nickname.trim().slice(0, 20) : 'User';
    userToSocket.set(cleanId, socket.id);
    socketToUser.set(socket.id, { userId: cleanId, nickname: cleanName });
    io.emit('friend-status', { userId: cleanId, online: true });
  });

  socket.on('check-friends', (friendIds) => {
    if (!Array.isArray(friendIds)) return;
    const statuses = {};
    friendIds.forEach((id) => {
      statuses[id] = userToSocket.has(id);
    });
    socket.emit('friends-statuses', statuses);
  });

  socket.on('call-friend', ({ targetUserId }) => {
    const targetSocketId = userToSocket.get(targetUserId);
    const caller = socketToUser.get(socket.id);
    if (!targetSocketId || !caller) {
      socket.emit('call-error', 'Friend is offline.');
      return;
    }
    if (pairs.has(targetSocketId)) {
      socket.emit('call-error', 'Friend is currently in another call.');
      return;
    }
    io.to(targetSocketId).emit('incoming-call', {
      fromUserId: caller.userId,
      fromName: caller.nickname
    });
  });

  socket.on('accept-call', ({ fromUserId }) => {
    const callerSocketId = userToSocket.get(fromUserId);
    const accepter = socketToUser.get(socket.id);
    const caller = callerSocketId ? socketToUser.get(callerSocketId) : null;
    if (!callerSocketId || !accepter || !caller) return;

    unpairUser(socket.id, true);
    unpairUser(callerSocketId, true);

    pairs.set(socket.id, callerSocketId);
    pairs.set(callerSocketId, socket.id);

    io.to(callerSocketId).emit('matched', {
      initiator: true,
      commonInterests: [],
      partnerName: accepter.nickname,
      partnerUserId: accepter.userId
    });
    io.to(socket.id).emit('matched', {
      initiator: false,
      commonInterests: [],
      partnerName: caller.nickname,
      partnerUserId: caller.userId
    });
  });

  socket.on('decline-call', ({ fromUserId }) => {
    const callerSocketId = userToSocket.get(fromUserId);
    if (callerSocketId) {
      io.to(callerSocketId).emit('call-declined');
    }
  });

  socket.on('find-partner', (payload) => {
    unpairUser(socket.id, true);

    const rawInterests = Array.isArray(payload) ? payload : payload?.interests;
    const nickname = typeof payload?.nickname === 'string' && payload.nickname.trim()
      ? payload.nickname.trim().slice(0, 20)
      : 'Stranger';

    const interests = Array.isArray(rawInterests)
      ? rawInterests.map((t) => String(t).trim().toLowerCase()).filter(Boolean).slice(0, 10)
      : [];

    const partner = findBestMatch(socket.id, interests);

    if (partner) {
      const common = interests.filter((t) => partner.interests.includes(t));
      pairs.set(socket.id, partner.id);
      pairs.set(partner.id, socket.id);

      io.to(partner.id).emit('matched', {
        initiator: true,
        commonInterests: common,
        partnerName: nickname,
        partnerUserId: socketToUser.get(socket.id)?.userId || null
      });
      io.to(socket.id).emit('matched', {
        initiator: false,
        commonInterests: common,
        partnerName: partner.nickname,
        partnerUserId: socketToUser.get(partner.id)?.userId || null
      });
    } else {
      waitingQueue.push({ id: socket.id, interests, nickname });
      socket.emit('waiting');
    }
  });

  socket.on('reaction', (emoji) => {
    const partnerId = pairs.get(socket.id);
    if (partnerId && typeof emoji === 'string' && emoji.length <= 8) {
      io.to(partnerId).emit('reaction', emoji);
    }
  });

  socket.on('typing', (isTyping) => {
    const partnerId = pairs.get(socket.id);
    if (partnerId) {
      io.to(partnerId).emit('typing', Boolean(isTyping));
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
    const user = socketToUser.get(socket.id);
    if (user) {
      userToSocket.delete(user.userId);
      socketToUser.delete(socket.id);
      io.emit('friend-status', { userId: user.userId, online: false });
    }
    unpairUser(socket.id, true);
    broadcastOnlineCount();
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
