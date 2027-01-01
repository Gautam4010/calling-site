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
const autoNextToggle = document.getElementById('autoNextToggle');

const chatMessages = document.getElementById('chatMessages');
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');
const sendBtn = document.getElementById('sendBtn');

let localStream = null;
let peerConnection = null;
let micEnabled = true;
let camEnabled = true;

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
  socket.emit('find-partner');
});

nextBtn.addEventListener('click', () => {
  closePeerConnection();
  setChatEnabled(false);
  chatMessages.innerHTML = '';
  remotePlaceholder.textContent = 'Finding a new stranger...';
  socket.emit('find-partner');
});

stopBtn.addEventListener('click', () => {
  closePeerConnection();
  setChatEnabled(false);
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

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = chatInput.value.trim();
  if (!text) return;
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

socket.on('matched', async ({ initiator }) => {
  statusText.textContent = 'Connected';
  remotePlaceholder.textContent = 'Connecting video...';
  setChatEnabled(true);
  addSystemMessage('Connected to a stranger! Say hi.');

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
  addMessage(message, 'msg-stranger');
});

socket.on('partner-disconnected', () => {
  closePeerConnection();
  setChatEnabled(false);

  if (autoNextToggle.checked) {
    statusText.textContent = 'Auto-Next...';
    remotePlaceholder.textContent = 'Stranger disconnected. Finding next...';
    addSystemMessage('Stranger disconnected. Finding someone new...');
    setTimeout(() => {
      if (!stopBtn.disabled && autoNextToggle.checked) {
        chatMessages.innerHTML = '';
        socket.emit('find-partner');
      }
    }, 1200);
  } else {
    statusText.textContent = 'Disconnected';
    remotePlaceholder.textContent = 'Stranger disconnected. Click "Next" to find someone else.';
    addSystemMessage('Stranger disconnected.');
  }
});
