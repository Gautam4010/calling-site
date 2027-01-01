const socket = io();

const localVideo = document.getElementById('localVideo');
const remoteVideo = document.getElementById('remoteVideo');
const remotePlaceholder = document.getElementById('remotePlaceholder');
const statusText = document.getElementById('statusText');
const onlineCount = document.getElementById('onlineCount');

const startBtn = document.getElementById('startBtn');
const nextBtn = document.getElementById('nextBtn');
const stopBtn = document.getElementById('stopBtn');
const micBtn = document.getElementById('micBtn');
const camBtn = document.getElementById('camBtn');
const flipCamBtn = document.getElementById('flipCamBtn');
const screenBtn = document.getElementById('screenBtn');
const addFriendBtn = document.getElementById('addFriendBtn');
const autoNextToggle = document.getElementById('autoNextToggle');
const nicknameInput = document.getElementById('nicknameInput');
const interestsInput = document.getElementById('interestsInput');
const callTimer = document.getElementById('callTimer');
const myIdBadge = document.getElementById('myIdBadge');
const typingIndicator = document.getElementById('typingIndicator');
const remoteLabel = document.getElementById('remoteLabel');
const reactionLayer = document.getElementById('reactionLayer');
const emojiBar = document.getElementById('emojiBar');
const friendsList = document.getElementById('friendsList');
const friendIdInput = document.getElementById('friendIdInput');
const friendNameInput = document.getElementById('friendNameInput');
const addByIdBtn = document.getElementById('addByIdBtn');
const callByIdBtn = document.getElementById('callByIdBtn');
const incomingCallModal = document.getElementById('incomingCallModal');
const incomingCallText = document.getElementById('incomingCallText');
const acceptCallBtn = document.getElementById('acceptCallBtn');
const declineCallBtn = document.getElementById('declineCallBtn');
const deleteFriendModal = document.getElementById('deleteFriendModal');
const deleteFriendText = document.getElementById('deleteFriendText');
const confirmDeleteBtn = document.getElementById('confirmDeleteBtn');
const cancelDeleteBtn = document.getElementById('cancelDeleteBtn');

const chatMessages = document.getElementById('chatMessages');
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');
const sendBtn = document.getElementById('sendBtn');

let localStream = null;
let peerConnection = null;
let micEnabled = true;
let camEnabled = true;
let timerInterval = null;
let callSeconds = 0;
let typingTimeout = null;
let facingMode = 'user';
let isScreenSharing = false;
let currentPartnerUserId = null;
let currentPartnerName = 'Stranger';
let pendingCallerId = null;
let pendingDeleteId = null;

function getMyUserId() {
  let id = localStorage.getItem('livecall_user_id');
  if (!id) {
    id = 'LC-' + Math.floor(1000 + Math.random() * 9000);
    localStorage.setItem('livecall_user_id', id);
  }
  return id;
}

const myUserId = getMyUserId();
myIdBadge.textContent = `ID: ${myUserId} (Copy)`;
myIdBadge.style.cursor = 'pointer';
myIdBadge.addEventListener('click', () => {
  navigator.clipboard?.writeText(myUserId);
  myIdBadge.textContent = `Copied: ${myUserId}`;
  setTimeout(() => (myIdBadge.textContent = `ID: ${myUserId} (Copy)`), 1500);
});

function getFriends() {
  try {
    return JSON.parse(localStorage.getItem('livecall_friends') || '[]');
  } catch (_) {
    return [];
  }
}

function saveFriends(list) {
  localStorage.setItem('livecall_friends', JSON.stringify(list));
}

const onlineFriends = new Set();

function renderFriends() {
  const friends = getFriends();
  friendsList.innerHTML = '';
  if (friends.length === 0) {
    friendsList.innerHTML = '<div style="color:#64748b;font-size:0.8rem;">No friends yet. Click "Add Friend" during a call!</div>';
    return;
  }
  friends.forEach((f) => {
    const isOnline = onlineFriends.has(f.userId);
    const item = document.createElement('div');
    item.className = 'friend-item';
    item.innerHTML = `
      <div class="friend-info">
        <span class="dot ${isOnline ? 'online' : ''}"></span>
        <span>${f.name} (${f.userId})</span>
      </div>
      <div style="display:flex;gap:6px;">
        <button class="btn btn-primary friend-call-btn" ${isOnline ? '' : 'disabled'}>Call</button>
        <button class="btn btn-danger friend-call-btn friend-del-btn">✕</button>
      </div>
    `;
    const btn = item.querySelector('.friend-call-btn');
    btn.addEventListener('click', async () => {
      await initMedia();
      socket.emit('call-friend', { targetUserId: f.userId });
      addSystemMessage(`Calling ${f.name}...`);
    });
    const delBtn = item.querySelector('.friend-del-btn');
    delBtn.addEventListener('click', () => {
      pendingDeleteId = f.userId;
      deleteFriendText.textContent = `Are you sure you want to remove ${f.name} (${f.userId})?`;
      deleteFriendModal.style.display = 'flex';
    });
    friendsList.appendChild(item);
  });
}

function registerMe() {
  socket.emit('register-user', {
    userId: myUserId,
    nickname: nicknameInput.value.trim() || 'User'
  });
  const ids = getFriends().map((f) => f.userId);
  if (ids.length > 0) socket.emit('check-friends', ids);
}

socket.on('connect', () => {
  registerMe();
  renderFriends();
});

nicknameInput.addEventListener('change', registerMe);

function getSearchPayload() {
  return {
    nickname: nicknameInput.value.trim(),
    interests: interestsInput.value
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  };
}

function showFloatingReaction(emoji) {
  const span = document.createElement('span');
  span.className = 'floating-emoji';
  span.textContent = emoji;
  span.style.left = `${20 + Math.random() * 60}%`;
  reactionLayer.appendChild(span);
  setTimeout(() => span.remove(), 1800);
}

function playMatchSound() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
  } catch (_) {}
}

function startTimer() {
  stopTimer();
  callSeconds = 0;
  callTimer.textContent = '00:00';
  callTimer.style.display = 'inline-block';
  timerInterval = setInterval(() => {
    callSeconds++;
    const mins = String(Math.floor(callSeconds / 60)).padStart(2, '0');
    const secs = String(callSeconds % 60).padStart(2, '0');
    callTimer.textContent = `${mins}:${secs}`;
  }, 1000);
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
  callTimer.style.display = 'none';
}

const rtcConfig = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ]
};

async function initMedia() {
  if (localStream) return localStream;
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    localVideo.srcObject = localStream;
    return localStream;
  } catch (_) {
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
      localVideo.srcObject = localStream;
      addSystemMessage('Camera unavailable — joined with audio & chat.');
      return localStream;
    } catch (__) {
      addSystemMessage('Camera/Mic unavailable — joined in text-chat only mode.');
      return null;
    }
  }
}

function createPeerConnection() {
  closePeerConnection();
  peerConnection = new RTCPeerConnection(rtcConfig);

  if (localStream) {
    localStream.getTracks().forEach((track) => {
      peerConnection.addTrack(track, localStream);
    });
  }

  peerConnection.ontrack = (event) => {
    remoteVideo.srcObject = event.streams[0];
    remotePlaceholder.style.display = 'none';
  };

  peerConnection.onicecandidate = (event) => {
    if (event.candidate) {
      socket.emit('signal', { type: 'candidate', candidate: event.candidate });
    }
  };
}

function closePeerConnection() {
  if (peerConnection) {
    peerConnection.close();
    peerConnection = null;
  }
  remoteVideo.srcObject = null;
  remotePlaceholder.style.display = 'block';
}

function setChatEnabled(enabled) {
  chatInput.disabled = !enabled;
  sendBtn.disabled = !enabled;
}

function addMessage(text, type) {
  const div = document.createElement('div');
  div.className = `msg ${type}`;
  div.textContent = text;
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function addSystemMessage(text) {
  addMessage(text, 'msg-system');
}

startBtn.addEventListener('click', async () => {
  chatMessages.innerHTML = '';
  await initMedia();
  startBtn.disabled = true;
  nextBtn.disabled = false;
  stopBtn.disabled = false;
  socket.emit('find-partner', getSearchPayload());
});

nextBtn.addEventListener('click', () => {
  closePeerConnection();
  stopTimer();
  setChatEnabled(false);
  typingIndicator.style.display = 'none';
  remoteLabel.textContent = 'Stranger';
  chatMessages.innerHTML = '';
  remotePlaceholder.textContent = 'Finding a new stranger...';
  socket.emit('find-partner', getSearchPayload());
});

stopBtn.addEventListener('click', () => {
  closePeerConnection();
  stopTimer();
  setChatEnabled(false);
  typingIndicator.style.display = 'none';
  socket.emit('stop-search');
  statusText.textContent = 'Stopped';
  remotePlaceholder.textContent = 'Click "Start" to meet someone live';
  startBtn.disabled = false;
  nextBtn.disabled = true;
  stopBtn.disabled = true;
  addSystemMessage('You disconnected.');
});

micBtn.addEventListener('click', () => {
  if (!localStream) return;
  micEnabled = !micEnabled;
  localStream.getAudioTracks().forEach((t) => (t.enabled = micEnabled));
  micBtn.textContent = micEnabled ? 'Mic On' : 'Mic Off';
});

camBtn.addEventListener('click', () => {
  if (!localStream) return;
  camEnabled = !camEnabled;
  localStream.getVideoTracks().forEach((t) => (t.enabled = camEnabled));
  camBtn.textContent = camEnabled ? 'Cam On' : 'Cam Off';
});

flipCamBtn.addEventListener('click', async () => {
  if (!localStream || isScreenSharing) return;
  facingMode = facingMode === 'user' ? 'environment' : 'user';
  try {
    const newStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode },
      audio: false
    });
    const newTrack = newStream.getVideoTracks()[0];
    const oldTrack = localStream.getVideoTracks()[0];
    if (oldTrack) {
      localStream.removeTrack(oldTrack);
      oldTrack.stop();
    }
    localStream.addTrack(newTrack);
    localVideo.srcObject = localStream;

    if (peerConnection) {
      const sender = peerConnection.getSenders().find((s) => s.track && s.track.kind === 'video');
      if (sender) await sender.replaceTrack(newTrack);
    }
  } catch (_) {
    addSystemMessage('Could not switch camera.');
  }
});

screenBtn.addEventListener('click', async () => {
  if (!isScreenSharing) {
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = screenStream.getVideoTracks()[0];
      isScreenSharing = true;
      screenBtn.textContent = 'Stop Share';
      localVideo.srcObject = screenStream;

      if (peerConnection) {
        const sender = peerConnection.getSenders().find((s) => s.track && s.track.kind === 'video');
        if (sender) await sender.replaceTrack(screenTrack);
      }

      screenTrack.onended = async () => {
        isScreenSharing = false;
        screenBtn.textContent = 'Share Screen';
        localVideo.srcObject = localStream;
        const camTrack = localStream?.getVideoTracks()[0];
        if (peerConnection && camTrack) {
          const sender = peerConnection.getSenders().find((s) => s.track && s.track.kind === 'video');
          if (sender) await sender.replaceTrack(camTrack);
        }
      };
    } catch (_) {
      addSystemMessage('Screen share cancelled or unavailable.');
    }
  } else {
    const activeStream = localVideo.srcObject;
    activeStream?.getVideoTracks().forEach((t) => t.stop());
    isScreenSharing = false;
    screenBtn.textContent = 'Share Screen';
    localVideo.srcObject = localStream;
    const camTrack = localStream?.getVideoTracks()[0];
    if (peerConnection && camTrack) {
      const sender = peerConnection.getSenders().find((s) => s.track && s.track.kind === 'video');
      if (sender) await sender.replaceTrack(camTrack);
    }
  }
});

addByIdBtn.addEventListener('click', () => {
  const targetId = friendIdInput.value.trim().toUpperCase();
  const name = friendNameInput.value.trim() || targetId;
  if (!targetId || targetId === myUserId) return;

  const friends = getFriends();
  if (!friends.some((f) => f.userId === targetId)) {
    friends.push({ userId: targetId, name });
    saveFriends(friends);
    socket.emit('check-friends', friends.map((f) => f.userId));
    renderFriends();
    addSystemMessage(`${name} (${targetId}) added to Friends!`);
  }
  friendIdInput.value = '';
  friendNameInput.value = '';
});

callByIdBtn.addEventListener('click', async () => {
  const targetId = friendIdInput.value.trim().toUpperCase();
  if (!targetId || targetId === myUserId) return;
  await initMedia();
  socket.emit('call-friend', { targetUserId: targetId });
  addSystemMessage(`Calling ${targetId}...`);
});

addFriendBtn.addEventListener('click', () => {
  if (!currentPartnerUserId) return;
  const friends = getFriends();
  if (!friends.some((f) => f.userId === currentPartnerUserId)) {
    friends.push({ userId: currentPartnerUserId, name: currentPartnerName });
    saveFriends(friends);
    socket.emit('check-friends', friends.map((f) => f.userId));
    renderFriends();
    addSystemMessage(`${currentPartnerName} added to your Friends list!`);
  }
  addFriendBtn.disabled = true;
});

acceptCallBtn.addEventListener('click', async () => {
  if (!pendingCallerId) return;
  incomingCallModal.style.display = 'none';
  await initMedia();
  startBtn.disabled = true;
  nextBtn.disabled = false;
  stopBtn.disabled = false;
  socket.emit('accept-call', { fromUserId: pendingCallerId });
  pendingCallerId = null;
});

declineCallBtn.addEventListener('click', () => {
  if (pendingCallerId) {
    socket.emit('decline-call', { fromUserId: pendingCallerId });
    pendingCallerId = null;
  }
  incomingCallModal.style.display = 'none';
});

confirmDeleteBtn.addEventListener('click', () => {
  if (pendingDeleteId) {
    const updated = getFriends().filter((f) => f.userId !== pendingDeleteId);
    saveFriends(updated);
    renderFriends();
    pendingDeleteId = null;
  }
  deleteFriendModal.style.display = 'none';
});

cancelDeleteBtn.addEventListener('click', () => {
  pendingDeleteId = null;
  deleteFriendModal.style.display = 'none';
});

emojiBar.addEventListener('click', (e) => {
  const btn = e.target.closest('.emoji-btn');
  if (!btn) return;
  const emoji = btn.dataset.emoji;
  if (!chatInput.disabled) {
    socket.emit('reaction', emoji);
    showFloatingReaction(emoji);
  }
});

chatInput.addEventListener('input', () => {
  socket.emit('typing', true);
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => {
    socket.emit('typing', false);
  }, 1000);
});

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
  socket.emit('typing', false);
  socket.emit('chat-message', text);
  addMessage(text, 'msg-me');
  chatInput.value = '';
});

socket.on('online-count', (count) => {
  onlineCount.textContent = `${count} online`;
});

socket.on('waiting', () => {
  statusText.textContent = 'Searching...';
  remotePlaceholder.textContent = 'Waiting for someone to join...';
  setChatEnabled(false);
});

socket.on('matched', async ({ initiator, commonInterests, partnerName, partnerUserId }) => {
  statusText.textContent = 'Connected';
  remotePlaceholder.textContent = 'Connecting video...';
  currentPartnerName = partnerName || 'Stranger';
  currentPartnerUserId = partnerUserId || null;
  remoteLabel.textContent = currentPartnerName;
  addFriendBtn.disabled = !currentPartnerUserId || getFriends().some((f) => f.userId === currentPartnerUserId);
  setChatEnabled(true);
  startTimer();
  playMatchSound();

  if (commonInterests && commonInterests.length > 0) {
    addSystemMessage(`Connected with ${remoteLabel.textContent}! Common interests: ${commonInterests.join(', ')}`);
  } else {
    addSystemMessage(`Connected with ${remoteLabel.textContent}! Say hi.`);
  }

  createPeerConnection();

  if (initiator) {
    const offer = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);
    socket.emit('signal', { type: 'offer', offer });
  }
});

socket.on('signal', async (data) => {
  if (!peerConnection) return;

  if (data.type === 'offer') {
    await peerConnection.setRemoteDescription(new RTCSessionDescription(data.offer));
    const answer = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(answer);
    socket.emit('signal', { type: 'answer', answer });
  } else if (data.type === 'answer') {
    await peerConnection.setRemoteDescription(new RTCSessionDescription(data.answer));
  } else if (data.type === 'candidate') {
    try {
      await peerConnection.addIceCandidate(new RTCIceCandidate(data.candidate));
    } catch (_) {}
  }
});

socket.on('chat-message', (message) => {
  typingIndicator.style.display = 'none';
  addMessage(message, 'msg-stranger');
});

socket.on('typing', (isTyping) => {
  typingIndicator.style.display = isTyping ? 'block' : 'none';
});

socket.on('reaction', (emoji) => {
  showFloatingReaction(emoji);
});

socket.on('friends-statuses', (statuses) => {
  onlineFriends.clear();
  Object.entries(statuses).forEach(([id, isOnline]) => {
    if (isOnline) onlineFriends.add(id);
  });
  renderFriends();
});

socket.on('friend-status', ({ userId, online }) => {
  if (online) onlineFriends.add(userId);
  else onlineFriends.delete(userId);
  renderFriends();
});

socket.on('incoming-call', ({ fromUserId, fromName }) => {
  pendingCallerId = fromUserId;
  incomingCallText.textContent = `${fromName} (${fromUserId}) is calling you!`;
  incomingCallModal.style.display = 'flex';
});

socket.on('call-declined', () => {
  addSystemMessage('Friend declined the call.');
});

socket.on('call-error', (msg) => {
  addSystemMessage(msg);
});

socket.on('partner-disconnected', () => {
  closePeerConnection();
  stopTimer();
  setChatEnabled(false);
  typingIndicator.style.display = 'none';

  if (autoNextToggle.checked) {
    statusText.textContent = 'Auto-Next...';
    remotePlaceholder.textContent = 'Stranger disconnected. Finding next...';
    addSystemMessage('Stranger disconnected. Finding someone new...');
    setTimeout(() => {
      if (!stopBtn.disabled && autoNextToggle.checked) {
        chatMessages.innerHTML = '';
        socket.emit('find-partner', getSearchPayload());
      }
    }, 1200);
  } else {
    statusText.textContent = 'Disconnected';
    remotePlaceholder.textContent = 'Stranger disconnected. Click "Next" to find someone else.';
    addSystemMessage('Stranger disconnected.');
  }
});
